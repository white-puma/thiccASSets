import { and, count, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import type { Location, LocationInput } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { asset, location, policy, stock } from '../db/schema.ts';
import { AppError, notFound, staleVersion, unknownReference } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';
import { type Viewer, viewing, visibleTo } from './visibility.ts';

/** "Shelf 2" comes before "Shelf 10". */
export const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { numeric: true });

function toLocation(row: typeof location.$inferSelect, assetCount: number): Location {
  const { id, parentId, type, name, description, version } = row;
  return { id, parentId, type, name, description, version, assetCount };
}

/** All of them at once. Even a big household has few enough to draw the whole tree from. */
export function listLocations(db: Tx, viewer: Viewer): Location[] {
  const counts = new Map(
    db
      .select({ id: stock.locationId, n: count() })
      .from(stock)
      .innerJoin(asset, eq(asset.id, stock.assetId))
      .where(and(visibleTo(viewer), isNull(asset.deletedAt), isNull(asset.archivedAt)))
      .groupBy(stock.locationId)
      .all()
      .map(({ id, n }) => [id, n]),
  );
  return db
    .select()
    .from(location)
    .where(eq(location.householdId, viewer.householdId))
    .all()
    .map((row) => toLocation(row, counts.get(row.id) ?? 0))
    .toSorted(byName);
}

function getRow(tx: Tx, householdId: string, locationId: string) {
  return tx
    .select()
    .from(location)
    .where(and(eq(location.householdId, householdId), eq(location.id, locationId)))
    .get();
}

export function getLocation(tx: Tx, householdId: string, locationId: string) {
  const row = getRow(tx, householdId, locationId);
  if (!row) throw notFound('That location');
  return row;
}

function countIn(tx: Tx, viewer: Viewer, locationId: string): number {
  const row = tx
    .select({ n: count() })
    .from(stock)
    .innerJoin(asset, eq(asset.id, stock.assetId))
    .where(
      and(
        visibleTo(viewer),
        eq(stock.locationId, locationId),
        isNull(asset.deletedAt),
        isNull(asset.archivedAt),
      ),
    )
    .get();
  return row?.n ?? 0;
}

/** The IDs of these locations and of everything inside them, for use in a condition. */
export function insideOf(locationIds: string[]): SQL {
  return sql`(
    with recursive inside(id) as (
      select value from json_each(${JSON.stringify(locationIds)})
      union
      select ${location.id} from ${location} join inside on ${location.parentId} = inside.id
    )
    select id from inside
  )`;
}

/** "Garage › Workbench › Drawer 4", for the history. Null when there is no location. */
export function locationPath(tx: Tx, locationId: string | null): string | null {
  const names: string[] = [];
  let next = locationId;
  while (next) {
    const row = tx
      .select({ name: location.name, parentId: location.parentId })
      .from(location)
      .where(eq(location.id, next))
      .get();
    if (!row) break;
    names.unshift(row.name);
    next = row.parentId;
  }
  return names.join(' › ') || null;
}

/** Refuses a location of another household, or one that does not exist. */
export function assertLocation(
  tx: Tx,
  householdId: string,
  locationId: string | null,
  field: string,
): void {
  if (locationId !== null && !getRow(tx, householdId, locationId)) throw unknownReference(field);
}

export function createLocation(
  db: Db,
  actor: Actor,
  householdId: string,
  input: LocationInput,
): Location {
  return db.transaction((tx) => addLocation(tx, actor, householdId, input));
}

/** The same, as a part of something bigger that may already have chosen the ID. */
export function addLocation(
  tx: Tx,
  actor: Actor,
  householdId: string,
  input: LocationInput & { id?: string },
): Location {
  assertLocation(tx, householdId, input.parentId, 'parentId');
  const row = tx
    .insert(location)
    .values({ ...input, householdId })
    .returning()
    .get();
  recordAudit(tx, {
    householdId,
    actor,
    action: 'location.created',
    target: { type: 'location', id: row.id, name: row.name },
    detail: { path: locationPath(tx, row.id) },
  });
  return toLocation(row, 0);
}

export function updateLocation(
  db: Db,
  actor: Actor,
  householdId: string,
  locationId: string,
  input: LocationInput & { version: number },
): Location {
  return db.transaction((tx) => {
    const before = getLocation(tx, householdId, locationId);
    if (before.version !== input.version) throw staleVersion();
    const from = locationPath(tx, before.parentId);
    const moved = input.parentId !== before.parentId;
    if (moved && input.parentId !== null) {
      assertLocation(tx, householdId, input.parentId, 'parentId');
      const loop = tx
        .select({ id: location.id })
        .from(location)
        .where(
          and(eq(location.id, input.parentId), sql`${location.id} in ${insideOf([locationId])}`),
        )
        .get();
      if (loop) {
        throw new AppError('inside_itself', 'A location cannot be moved into itself.', {
          parentId: 'inside_itself',
        });
      }
    }
    const row = tx
      .update(location)
      .set({ ...input, version: input.version + 1 })
      .where(eq(location.id, locationId))
      .returning()
      .get();
    const target = { type: 'location', id: row.id, name: row.name };
    if (moved) {
      const detail = { from, to: locationPath(tx, row.parentId) };
      recordAudit(tx, { householdId, actor, action: 'location.moved', target, detail });
    }
    if ((['name', 'type', 'description'] as const).some((key) => row[key] !== before[key])) {
      recordAudit(tx, { householdId, actor, action: 'location.updated', target });
    }
    return toLocation(row, countIn(tx, viewing(householdId, actor), row.id));
  });
}

/** Nothing inside is lost: it all moves up one level, or to "no location" from the top. */
export function deleteLocation(
  db: Db,
  actor: Actor,
  householdId: string,
  locationId: string,
): void {
  db.transaction((tx) => {
    const row = getLocation(tx, householdId, locationId);
    const up = row.parentId;
    const from = locationPath(tx, locationId);
    const to = locationPath(tx, up);

    const leaving = tx.select().from(stock).where(eq(stock.locationId, locationId)).all();
    const already = new Map(
      tx
        .select()
        .from(stock)
        .where(
          and(
            sql`${stock.assetId} in (select value from json_each(${JSON.stringify(leaving.map((s) => s.assetId))}))`,
            up === null ? isNull(stock.locationId) : eq(stock.locationId, up),
          ),
        )
        .all()
        .map((s) => [s.assetId, s]),
    );
    // Also what is private to somebody else, and what the history says about that stays private.
    const moved = new Map(
      tx
        .select({ id: asset.id, name: asset.name, privateTo: asset.privateTo })
        .from(asset)
        .innerJoin(stock, eq(stock.assetId, asset.id))
        .where(eq(stock.locationId, locationId))
        .all()
        .map((row) => [row.id, { type: 'asset', ...row }]),
    );
    for (const { id, assetId, quantity } of leaving) {
      const other = already.get(assetId);
      if (other) {
        tx.update(stock)
          .set({ quantity: other.quantity + quantity })
          .where(eq(stock.id, other.id))
          .run();
        tx.delete(stock).where(eq(stock.id, id)).run();
      } else tx.update(stock).set({ locationId: up, spot: '' }).where(eq(stock.id, id)).run();
      const target = moved.get(assetId);
      const detail = { from, to, quantity };
      recordAudit(tx, {
        householdId,
        actor,
        action: 'asset.moved',
        ...(target && { target }),
        detail,
      });
    }
    const affected = leaving.map((s) => s.assetId);
    if (affected.length > 0) {
      tx.update(asset)
        .set({ version: sql`${asset.version} + 1` })
        .where(inArray(asset.id, affected))
        .run();
    }
    tx.update(asset).set({ homeLocationId: up }).where(eq(asset.homeLocationId, locationId)).run();
    // A policy then covers the level above, where everything has gone. At the top, there is none.
    tx.update(policy).set({ locationId: up }).where(eq(policy.locationId, locationId)).run();
    tx.update(location)
      .set({ parentId: up, version: sql`${location.version} + 1` })
      .where(eq(location.parentId, locationId))
      .run();
    tx.delete(location).where(eq(location.id, locationId)).run();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'location.deleted',
      target: { type: 'location', id: row.id, name: row.name },
      detail: { from, to },
    });
  });
}
