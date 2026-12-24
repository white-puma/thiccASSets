import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import type { AssetLink, LinkInput } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { asset, assetLink } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { getEditableRow, getRow, summariesOf, targetOf } from './assets.ts';
import { type Actor, recordAudit } from './audit.ts';

/** What goes with an asset, and what the asset itself goes with. Nothing from the trash. */
export function listLinks(db: Tx, householdId: string, assetId: string): AssetLink[] {
  getRow(db, householdId, assetId);
  const rows = db
    .select()
    .from(assetLink)
    .where(or(eq(assetLink.assetId, assetId), eq(assetLink.otherId, assetId)))
    .orderBy(asc(assetLink.id))
    .all()
    .map(({ id, kind, assetId: main, otherId }) => {
      const reverse = otherId === assetId;
      return { id, kind, reverse, other: reverse ? main : otherId };
    });
  const others = new Map(
    summariesOf(
      db,
      householdId,
      rows.map((row) => row.other),
    ).map((summary) => [summary.id, summary]),
  );
  return rows.flatMap(({ other, ...link }) => {
    const found = others.get(other);
    return found && !found.deletedAt ? [{ ...link, asset: found }] : [];
  });
}

export function addLink(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  { assetId: otherId, kind, reverse }: LinkInput,
): void {
  db.transaction((tx) => {
    const own = getEditableRow(tx, householdId, assetId);
    const other = getEditableRow(tx, householdId, otherId);
    const [main, part] = reverse ? [other, own] : [own, other];
    const between = (a: string, b: string) =>
      and(eq(assetLink.assetId, a), eq(assetLink.otherId, b));
    const existing = tx
      .select()
      .from(assetLink)
      .where(or(between(assetId, otherId), between(otherId, assetId)))
      .get();
    if (existing || assetId === otherId) {
      throw new AppError('already_linked', 'These assets are linked already.', {
        assetId: 'already_linked',
      });
    }
    tx.insert(assetLink).values({ assetId: main.id, otherId: part.id, kind }).run();
    // In the history of both, because either of them can be looked at later.
    const action = 'asset.linked';
    const log = (target: typeof own, name: string, reverse: boolean) =>
      recordAudit(tx, {
        householdId,
        actor,
        action,
        target: targetOf(target),
        detail: { kind, reverse, name },
      });
    log(main, part.name, false);
    log(part, main.name, true);
  });
}

export function deleteLink(db: Db, actor: Actor, householdId: string, linkId: string): void {
  db.transaction((tx) => {
    const link = tx.select().from(assetLink).where(eq(assetLink.id, linkId)).get();
    if (!link) throw notFound('That link');
    const main = getRow(tx, householdId, link.assetId);
    const part = getRow(tx, householdId, link.otherId);
    tx.delete(assetLink).where(eq(assetLink.id, linkId)).run();
    for (const [row, other, reverse] of [
      [main, part, false],
      [part, main, true],
    ] as const) {
      recordAudit(tx, {
        householdId,
        actor,
        action: 'asset.unlinked',
        target: targetOf(row),
        detail: { kind: link.kind, reverse, name: other.name },
      });
    }
  });
}

/** Its parts, its accessories and what is in its kit, with everything that belongs to those. */
export function belongingTo(tx: Tx, assetId: string): string[] {
  const found = new Set([assetId]);
  for (let next = [assetId]; next.length > 0; ) {
    next = tx
      .select({ id: assetLink.otherId })
      .from(assetLink)
      .innerJoin(asset, eq(asset.id, assetLink.otherId))
      .where(
        and(
          inArray(assetLink.assetId, next),
          inArray(assetLink.kind, ['part', 'accessory', 'kit']),
          isNull(asset.deletedAt),
        ),
      )
      .all()
      .map(({ id }) => id)
      .filter((id) => !found.has(id));
    for (const id of next) found.add(id);
  }
  found.delete(assetId);
  return [...found];
}
