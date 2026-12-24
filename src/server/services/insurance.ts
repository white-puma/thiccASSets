import { and, count, eq, isNull, not, type SQL, sql } from 'drizzle-orm';
import type { Policy, PolicyInput } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { asset, household, insuredAsset, policy, stock } from '../db/schema.ts';
import { AppError, notFound, staleVersion } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';
import { assertLocation, byName, insideOf } from './locations.ts';
import { isGone } from './search.ts';
import { type Viewer, viewing, visibleTo } from './visibility.ts';

type Row = typeof policy.$inferSelect;

/** Nobody insures what they sold, archived or threw away. */
const isInsurable = and(isNull(asset.deletedAt), isNull(asset.archivedAt), not(isGone));

/** Which assets a policy covers. */
function covers({ id, covers, locationId }: Row): SQL | undefined {
  if (covers === 'everything') return undefined;
  if (covers === 'chosen') {
    return sql`${asset.id} in (select ${insuredAsset.assetId} from ${insuredAsset} where ${insuredAsset.policyId} = ${id})`;
  }
  // The location is gone, and nobody has said yet what the policy covers instead.
  if (!locationId) return sql`0`;
  const inside = insideOf([locationId]);
  // By where something belongs, because a drill that is lent out is still insured at home.
  return sql`(${asset.homeLocationId} in ${inside} or (${asset.homeLocationId} is null and ${asset.id} in (select ${stock.assetId} from ${stock} where ${stock.locationId} in ${inside})))`;
}

function getRow(tx: Tx, householdId: string, policyId: string): Row {
  const row = tx
    .select()
    .from(policy)
    .where(and(eq(policy.householdId, householdId), eq(policy.id, policyId)))
    .get();
  if (!row) throw notFound('That policy');
  return row;
}

/** For searching: only what this policy covers. */
export const coveredBy = (db: Tx, householdId: string, policyId: string): SQL | undefined =>
  covers(getRow(db, householdId, policyId));

/** Adds up what whoever is asking can see, so a total never hints at what is private. */
function toPolicy(db: Tx, viewer: Viewer, row: Row): Policy {
  const value = sql`coalesce(${asset.replacementValue}, ${asset.purchasePrice}, ${asset.currentValue})`;
  const known = sql`${asset.currency} = ${row.currency} and ${value} is not null`;
  const covered = db
    .select({
      assets: count(),
      value: sql<number>`coalesce(sum(case when ${known} then ${value} end), 0)`,
      unvalued: sql<number>`coalesce(sum(case when ${known} then 0 else 1 end), 0)`,
    })
    .from(asset)
    .where(and(visibleTo(viewer), isInsurable, covers(row)))
    .get();
  const { householdId: _, createdAt: __, updatedAt: ___, ...rest } = row;
  return { ...rest, covered: covered ?? { assets: 0, value: 0, unvalued: 0 } };
}

export function listPolicies(db: Tx, viewer: Viewer, assetId?: string): Policy[] {
  const rows = db.select().from(policy).where(eq(policy.householdId, viewer.householdId)).all();
  const isCovered = (row: Row) =>
    db
      .select({ id: asset.id })
      .from(asset)
      .where(and(visibleTo(viewer), eq(asset.id, assetId ?? ''), isInsurable, covers(row)))
      .get() !== undefined;
  return rows
    .filter((row) => !assetId || isCovered(row))
    .map((row) => toPolicy(db, viewer, row))
    .toSorted(byName);
}

export const getPolicy = (db: Tx, viewer: Viewer, policyId: string): Policy =>
  toPolicy(db, viewer, getRow(db, viewer.householdId, policyId));

function prepare(tx: Tx, householdId: string, input: PolicyInput) {
  const locationId = input.covers === 'location' ? input.locationId : null;
  if (input.covers === 'location' && !locationId) {
    throw new AppError('validation', 'Choose the location that is covered.', {
      locationId: 'Missing',
    });
  }
  assertLocation(tx, householdId, locationId, 'locationId');
  const own = tx.select().from(household).where(eq(household.id, householdId)).get();
  return { ...input, locationId, currency: input.currency ?? own?.currency ?? 'USD' };
}

const targetOf = ({ id, name }: Pick<Row, 'id' | 'name'>) => ({ type: 'policy', id, name });

export function createPolicy(
  db: Db,
  actor: Actor,
  householdId: string,
  input: PolicyInput,
): Policy {
  return db.transaction((tx) => {
    const row = tx
      .insert(policy)
      .values({ ...prepare(tx, householdId, input), householdId })
      .returning()
      .get();
    recordAudit(tx, { householdId, actor, action: 'policy.created', target: targetOf(row) });
    return toPolicy(tx, viewing(householdId, actor), row);
  });
}

export function updatePolicy(
  db: Db,
  actor: Actor,
  householdId: string,
  policyId: string,
  { version, ...input }: PolicyInput & { version: number },
): Policy {
  return db.transaction((tx) => {
    if (getRow(tx, householdId, policyId).version !== version) throw staleVersion();
    const row = tx
      .update(policy)
      .set({ ...prepare(tx, householdId, input), version: version + 1 })
      .where(eq(policy.id, policyId))
      .returning()
      .get();
    recordAudit(tx, { householdId, actor, action: 'policy.updated', target: targetOf(row) });
    return toPolicy(tx, viewing(householdId, actor), row);
  });
}

/** Only the policy goes. What it covered stays as it is. */
export function deletePolicy(db: Db, actor: Actor, householdId: string, policyId: string): void {
  db.transaction((tx) => {
    const row = getRow(tx, householdId, policyId);
    tx.delete(policy).where(eq(policy.id, policyId)).run();
    recordAudit(tx, { householdId, actor, action: 'policy.deleted', target: targetOf(row) });
  });
}

/** Adds an asset to a policy, or takes it off. Gives the name of the policy if that changed. */
export function insure(
  tx: Tx,
  householdId: string,
  assetId: string,
  { policyId, insured }: { policyId: string; insured: boolean },
): string | null {
  const row = getRow(tx, householdId, policyId);
  if (row.covers !== 'chosen') {
    throw new AppError('validation', 'This policy does not cover chosen assets.', {
      policyId: 'Covers a location or everything',
    });
  }
  const { changes } = insured
    ? tx.insert(insuredAsset).values({ policyId, assetId }).onConflictDoNothing().run()
    : tx
        .delete(insuredAsset)
        .where(and(eq(insuredAsset.policyId, policyId), eq(insuredAsset.assetId, assetId)))
        .run();
  return changes > 0 ? row.name : null;
}
