import { and, count, eq, isNotNull } from 'drizzle-orm';
import type { PrivateCount } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { asset, membership, user } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';
import { removeUnusedTags } from './lists.ts';

/** Who has private assets here, and how many. The only place that tells anybody else. */
export function countPrivate(db: Tx, householdId: string): PrivateCount[] {
  return db
    .select({
      userId: user.id,
      name: user.name,
      memberId: membership.id,
      assets: count(),
    })
    .from(asset)
    .innerJoin(user, eq(user.id, asset.privateTo))
    .leftJoin(
      membership,
      and(eq(membership.userId, user.id), eq(membership.householdId, asset.householdId)),
    )
    .where(and(eq(asset.householdId, householdId), isNotNull(asset.privateTo)))
    .groupBy(user.id)
    .orderBy(user.name)
    .all()
    .map(({ memberId, ...row }) => ({ ...row, isMember: memberId !== null }));
}

/**
 * Deletes for good what somebody kept to themselves before they left. Until then it waits for them,
 * because nobody else can look at it to decide.
 */
export function deletePrivate(db: Db, actor: Actor, householdId: string, userId: string): void {
  db.transaction((tx) => {
    const found = countPrivate(tx, householdId).find((row) => row.userId === userId);
    if (!found) throw notFound('That');
    if (found.isMember) {
      throw new AppError('still_member', 'They still belong to the household.');
    }
    tx.delete(asset)
      .where(and(eq(asset.householdId, householdId), eq(asset.privateTo, userId)))
      .run();
    removeUnusedTags(tx, householdId);
    recordAudit(tx, {
      householdId,
      actor,
      action: 'private.deleted',
      target: { type: 'user', id: userId, name: found.name },
      detail: { count: found.assets },
    });
  });
}
