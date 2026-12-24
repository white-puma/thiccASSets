import { and, eq, isNull } from 'drizzle-orm';
import type { AssetSummary, COPY_REASONS, Copies, SimilarQuery } from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
import type { Db, Tx } from '../db/client.ts';
import { asset, notCopy } from '../db/schema.ts';
import { getRow, summariesOf } from './assets.ts';

interface Marks {
  name: string;
  brand: string;
  model: string;
  serialNumber: string;
}

/** What two of the same thing have in common. */
export const makeOf = ({ name, brand, model }: Omit<Marks, 'serialNumber'>) =>
  fold([name, brand, model].join('\n'));

/** Two of the same thing, each with its own serial number, are two things. */
export const differ = (a: Pick<Marks, 'serialNumber'>, b: Pick<Marks, 'serialNumber'>): boolean =>
  a.serialNumber !== '' && b.serialNumber !== '' && fold(a.serialNumber) !== fold(b.serialNumber);

const marks = {
  id: asset.id,
  name: asset.name,
  brand: asset.brand,
  model: asset.model,
  serialNumber: asset.serialNumber,
  barcode: asset.barcode,
};
const readMarks = (db: Tx, householdId: string) =>
  db
    .select(marks)
    .from(asset)
    .where(and(eq(asset.householdId, householdId), isNull(asset.deletedAt)))
    .orderBy(asset.number)
    .all();
type Marked = ReturnType<typeof readMarks>[number];

/** More than this would make a page that nobody reads to the end. */
const MAX_GROUPS = 100;
const MAX_IN_GROUP = 50;

/** Groups of assets that may be the same thing, added more than once. */
export function findCopies(db: Tx, householdId: string): Copies {
  const all = readMarks(db, householdId);
  const settled = new Set(
    db
      .select({ a: notCopy.assetId, b: notCopy.otherId })
      .from(notCopy)
      .innerJoin(asset, eq(asset.id, notCopy.assetId))
      .where(eq(asset.householdId, householdId))
      .all()
      .map(({ a, b }) => `${a} ${b}`),
  );
  const suspicious = (a: Marked, b: Marked) =>
    a.id !== b.id && !differ(a, b) && !settled.has([a.id, b.id].toSorted().join(' '));

  const seen = new Set<string>();
  const groups: { reason: (typeof COPY_REASONS)[number]; ids: string[] }[] = [];
  const keys: Record<(typeof COPY_REASONS)[number], (row: Marked) => string> = {
    serialNumber: (row) => fold(row.serialNumber),
    name: makeOf,
    barcode: (row) => fold(row.barcode),
  };
  for (const reason of ['serialNumber', 'name', 'barcode'] as const) {
    for (const [key, rows] of Map.groupBy(all, keys[reason])) {
      if (!key || rows.length < 2 || groups.length === MAX_GROUPS) continue;
      const ids = rows
        .slice(0, MAX_IN_GROUP)
        .filter((row, _, some) => some.some((other) => suspicious(row, other)))
        .map((row) => row.id);
      // The same assets can have the same name as well as the same serial number.
      const signature = ids.join(' ');
      if (ids.length < 2 || seen.has(signature)) continue;
      seen.add(signature);
      groups.push({ reason, ids });
    }
  }
  const summaries = new Map(
    summariesOf(
      db,
      householdId,
      groups.flatMap((group) => group.ids),
    ).map((summary) => [summary.id, summary]),
  );
  return groups.map(({ reason, ids }) => ({
    reason,
    assets: ids.flatMap((id) => summaries.get(id) ?? []),
  }));
}

/** Remembers that these are different things, so that nobody is asked about them again. */
export function keepApart(db: Db, householdId: string, ids: string[]): void {
  db.transaction((tx) => {
    const sorted = [...new Set(ids)].toSorted();
    for (const id of sorted) getRow(tx, householdId, id);
    const pairs = sorted.flatMap((assetId, i) =>
      sorted.slice(i + 1).map((otherId) => ({ assetId, otherId })),
    );
    for (const pair of pairs) tx.insert(notCopy).values(pair).onConflictDoNothing().run();
  });
}

/** What is there already and looks like something that somebody is about to add. */
export function findSimilar(db: Tx, householdId: string, query: SimilarQuery): AssetSummary[] {
  if (!query.name && !query.serialNumber) return [];
  const serial = fold(query.serialNumber);
  const make = makeOf(query);
  const found = readMarks(db, householdId).filter(
    (row) =>
      (serial && fold(row.serialNumber) === serial) ||
      (query.name && makeOf(row) === make && !differ(row, query)),
  );
  return summariesOf(
    db,
    householdId,
    found.slice(0, 3).map((row) => row.id),
  );
}
