import { and, asc, eq, inArray, isNull, not, or, type SQL, sql } from 'drizzle-orm';
import {
  GUEST_FILE_KINDS,
  type Share,
  type SharedAsset,
  type SharedPage,
  type SharedQuery,
  type SharedSummary,
  type ShareInput,
} from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
import type { Db, Tx } from '../db/client.ts';
import { asset, assetFile, category, location, membership, share, stock } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { getEditableRow } from './assets.ts';
import { type Actor, recordAudit } from './audit.ts';
import { filesOf, photosOf } from './files.ts';
import { listMembers } from './households.ts';
import { byName, getLocation, insideOf } from './locations.ts';
import { inList, isGone } from './search.ts';
import { type Viewer, viewing } from './visibility.ts';

// Deciding what guests see ---------------------------------------------------

/** What every guest of a household may see, by name. Leaves out what is in the trash. */
export function listShares(db: Tx, householdId: string): Share[] {
  return db
    .select({
      id: share.id,
      memberId: share.membershipId,
      assetId: share.assetId,
      locationId: share.locationId,
      name: sql<string>`coalesce(${asset.name}, ${location.name})`,
    })
    .from(share)
    .innerJoin(membership, eq(membership.id, share.membershipId))
    .leftJoin(asset, eq(asset.id, share.assetId))
    .leftJoin(location, eq(location.id, share.locationId))
    .where(
      and(
        eq(membership.householdId, householdId),
        isNull(asset.deletedAt),
        // Making something private ends its sharing. This only makes doubly sure.
        isNull(asset.privateTo),
      ),
    )
    .all()
    .toSorted(byName);
}

export function addShare(db: Db, actor: Actor, householdId: string, input: ShareInput): Share {
  return db.transaction((tx) => {
    const { memberId, assetId, locationId } = input;
    const guest = listMembers(tx, householdId).find((member) => member.id === memberId);
    if (guest?.role !== 'guest') {
      throw new AppError('validation', 'Choose a guest. Everybody else sees all of it already.', {
        memberId: 'Not a guest',
      });
    }
    const shared = assetId ? getEditableRow(tx, viewing(householdId, actor), assetId) : null;
    if (shared?.privateTo) {
      throw new AppError('validation', 'Something private cannot be shared with a guest.', {
        assetId: 'Private',
      });
    }
    const { id, name } = shared ?? getLocation(tx, householdId, locationId ?? '');
    const target = { type: shared ? 'asset' : 'location', id, name };
    const row = tx
      .insert(share)
      .values({ membershipId: memberId, assetId, locationId })
      .onConflictDoNothing()
      .returning()
      .get();
    if (row) log(tx, householdId, actor, 'shared', target, guest.name);
    const added = listShares(tx, householdId).find(
      (s) => s.memberId === memberId && s.assetId === assetId && s.locationId === locationId,
    );
    if (!added) throw new Error('The share is not there');
    return added;
  });
}

export function deleteShare(db: Db, actor: Actor, householdId: string, shareId: string): void {
  db.transaction((tx) => {
    const found = listShares(tx, householdId).find((s) => s.id === shareId);
    if (!found) throw notFound('That share');
    tx.delete(share).where(eq(share.id, shareId)).run();
    const guest = listMembers(tx, householdId).find((member) => member.id === found.memberId);
    const { assetId, locationId, name } = found;
    const target = { type: assetId ? 'asset' : 'location', id: assetId ?? locationId ?? '', name };
    log(tx, householdId, actor, 'unshared', target, guest?.name ?? '');
  });
}

function log(
  tx: Tx,
  householdId: string,
  actor: Actor,
  what: 'shared' | 'unshared',
  { type, id, name }: { type: string; id: string; name: string },
  guest: string,
): void {
  recordAudit(tx, {
    householdId,
    actor,
    action: `${type}.${what}`,
    target: { type, id, name },
    detail: { guest },
  });
}

// What a guest sees ----------------------------------------------------------

/**
 * Everything below is written for guests alone. It reads only the columns that a guest may see, so
 * nothing new about assets reaches them until somebody adds it here.
 */
function sharedWith(db: Tx, { householdId, userId }: Viewer) {
  const rows = db
    .select({ assetId: share.assetId, locationId: share.locationId })
    .from(share)
    .innerJoin(membership, eq(membership.id, share.membershipId))
    .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId ?? '')))
    .all();
  const assetIds = rows.flatMap((row) => row.assetId ?? []);
  const inside = insideOf(rows.flatMap((row) => row.locationId ?? []));
  const condition = and(
    eq(asset.householdId, householdId),
    // What is private stays private wherever it is kept.
    isNull(asset.privateTo),
    isNull(asset.deletedAt),
    isNull(asset.archivedAt),
    not(isGone),
    or(inList(sql`${asset.id}`, assetIds), isIn(inside)),
  ) as SQL;
  return { assetIds: new Set(assetIds), inside, condition };
}

const isIn = (locations: SQL) =>
  sql`${asset.id} in (select ${stock.assetId} from ${stock} where ${stock.locationId} in ${locations})`;

const COLUMNS = {
  id: asset.id,
  name: asset.name,
  brand: asset.brand,
  model: asset.model,
  category: category.name,
  tracking: asset.tracking,
  unit: asset.unit,
  description: asset.description,
  condition: asset.condition,
};

const findRows = (db: Tx, condition: SQL | undefined) =>
  db
    .select(COLUMNS)
    .from(asset)
    .leftJoin(category, eq(category.id, asset.categoryId))
    .where(condition)
    .orderBy(asc(sql`lower(${asset.name})`), asc(asset.id))
    .all();

/** The shared locations with everything inside them, and their names from the shared one inwards. */
function openLocations(db: Tx, inside: SQL) {
  const rows = db
    .select({ id: location.id, parentId: location.parentId, name: location.name })
    .from(location)
    .where(sql`${location.id} in ${inside}`)
    .all();
  const byId = new Map(rows.map((row) => [row.id, row]));
  const path = (id: string | null): string | null => {
    const row = byId.get(id ?? '');
    if (!row) return null;
    const above = path(row.parentId);
    return above ? `${above} › ${row.name}` : row.name;
  };
  const locations = rows
    .map((row) => ({ ...row, parentId: byId.has(row.parentId ?? '') ? row.parentId : null }))
    .toSorted(byName);
  return { locations, path };
}

function toSummaries(
  db: Tx,
  rows: ReturnType<typeof findRows>,
  own: ReadonlySet<string>,
  path: (id: string | null) => string | null,
): SharedSummary[] {
  const ids = rows.map((row) => row.id);
  const photos = photosOf(db, ids);
  const places = Map.groupBy(
    db.select().from(stock).where(inArray(stock.assetId, ids)).orderBy(asc(stock.id)).all(),
    (place) => place.assetId,
  );
  return rows.map(({ description: _, condition: __, ...row }) => ({
    ...row,
    photoId: photos.get(row.id) ?? null,
    // Of something shared by itself, a guest sees that there is some elsewhere, but not where.
    places: (places.get(row.id) ?? [])
      .map(({ locationId, quantity, spot }) => {
        const where = path(locationId);
        return { location: where, quantity, spot: where === null ? '' : spot };
      })
      .filter((place) => place.location !== null || own.has(row.id)),
  }));
}

export function listShared(db: Tx, viewer: Viewer, query: SharedQuery): SharedPage {
  const { assetIds, inside, condition } = sharedWith(db, viewer);
  const { locations, path } = openLocations(db, inside);
  const { locationId } = query;
  // Looking in a location that is not shared finds nothing, whatever is in it.
  const known = locationId === undefined || locations.some((l) => l.id === locationId);
  const found = known
    ? findRows(db, and(condition, locationId ? isIn(insideOf([locationId])) : undefined))
    : [];
  // Only in what a guest can read, or a search would tell them about the rest.
  const words = fold(query.q).split(/\s+/).filter(Boolean);
  const matching = found.filter(({ name, brand, model, category, description }) => {
    const text = fold([name, brand, model, category, description].join('\n'));
    return words.every((word) => text.includes(word));
  });
  const page = matching.slice(query.offset, query.offset + query.limit);
  return {
    assets: toSummaries(db, page, assetIds, path),
    total: matching.length,
    locations,
  };
}

export function getShared(db: Tx, viewer: Viewer, assetId: string): SharedAsset {
  const { assetIds, inside, condition } = sharedWith(db, viewer);
  const [row] = findRows(db, and(condition, eq(asset.id, assetId)));
  if (!row) throw notFound('That asset');
  const [summary] = toSummaries(db, [row], assetIds, openLocations(db, inside).path);
  if (!summary) throw notFound('That asset');
  const kinds: readonly string[] = GUEST_FILE_KINDS;
  return {
    ...summary,
    description: row.description,
    condition: row.condition,
    files: filesOf(db, assetId).filter((file) => kinds.includes(file.kind)),
  };
}

/** For `openFile`: which files a guest can open. */
export const sharedFiles = (db: Tx, viewer: Viewer): SQL =>
  and(sharedWith(db, viewer).condition, inArray(assetFile.kind, [...GUEST_FILE_KINDS])) as SQL;
