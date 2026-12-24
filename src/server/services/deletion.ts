import { and, eq, sql } from 'drizzle-orm';
import type { AccountDeletion } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { asset, household, membership, savedView, user } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { isLastSystemAdmin, lastSystemAdmin, listUsers } from './accounts.ts';
import { type Actor, recordAudit } from './audit.ts';
import { endMembership, getHousehold, listMembers, listMemberships } from './households.ts';
import { removeUnusedTags } from './lists.ts';

/**
 * What deleting an account takes along, and what stops it. A household where nobody else is goes
 * with it, because nobody could ever open it again.
 */
export function planDeletion(db: Tx, userId: string): AccountDeletion {
  if (!listUsers(db).some((account) => account.id === userId)) throw notFound('That account');
  const plan: AccountDeletion = {
    households: [],
    onlyAdminOf: [],
    lastSystemAdmin: isLastSystemAdmin(db, userId),
  };
  for (const { household: where, role } of listMemberships(db, userId)) {
    const others = listMembers(db, where.id).filter((member) => member.userId !== userId);
    if (others.length === 0) plan.households.push({ id: where.id, name: where.name });
    else if (
      role === 'household_admin' &&
      !others.some((member) => member.role === 'household_admin')
    ) {
      plan.onlyAdminOf.push(where.name);
    }
  }
  return plan;
}

/**
 * Deletes an account for good. Households keep what its owner added, their name in the list of
 * people and in the history, and the views they shared. Private assets go with the account.
 */
export function deleteAccount(
  db: Db,
  actor: Actor,
  userId: string,
  /** The households that whoever confirmed this knows will go. Never any others. */
  expected: readonly string[],
): void {
  db.transaction(
    (tx) => {
      const target = listUsers(tx).find((account) => account.id === userId);
      if (!target) throw notFound('That account');
      const plan = planDeletion(tx, userId);
      if (plan.lastSystemAdmin) throw lastSystemAdmin();
      if (plan.onlyAdminOf.length > 0) {
        throw new AppError(
          'last_household_admin',
          `Somebody else has to become an administrator first: ${plan.onlyAdminOf.join(', ')}.`,
        );
      }
      const going = new Set(plan.households.map(({ id }) => id));
      if (going.size !== expected.length || !expected.every((id) => going.has(id))) {
        throw new AppError('conflict', 'Which households go with this account has changed.');
      }

      for (const id of going) removeHousehold(tx, actor, id);
      for (const { household: where } of listMemberships(tx, userId)) {
        endMembership(tx, actor, where.id, userId);
      }
      keepSharedViews(tx, userId);
      const withPrivate = tx
        .select({ householdId: asset.householdId })
        .from(asset)
        .where(eq(asset.privateTo, userId))
        .groupBy(asset.householdId)
        .all();
      recordAudit(tx, {
        householdId: null,
        actor,
        action: 'user.deleted',
        target: { type: 'user', id: userId, name: target.name },
      });
      // Passwords, sessions, links and private assets go along. See the references in the schema.
      tx.delete(user).where(eq(user.id, userId)).run();
      for (const { householdId } of withPrivate) removeUnusedTags(tx, householdId);
    },
    { behavior: 'immediate' },
  );
}

/** Views for everybody stay, and belong to whoever has been an administrator the longest. */
function keepSharedViews(tx: Tx, userId: string): void {
  const heir = sql`(
    select ${membership.userId} from ${membership}
    where ${membership.householdId} = ${savedView.householdId}
      and ${membership.role} = 'household_admin' and ${membership.userId} <> ${userId}
    order by ${membership.createdAt} limit 1
  )`;
  tx.update(savedView)
    .set({ userId: sql`coalesce(${heir}, ${savedView.userId})` })
    .where(and(eq(savedView.userId, userId), eq(savedView.shared, true)))
    .run();
}

/** Only for whoever is alone in it, so that nobody loses anything because of somebody else. */
export function deleteHousehold(db: Db, actor: Actor, householdId: string): void {
  db.transaction(
    (tx) => {
      if (listMembers(tx, householdId).some((member) => member.userId !== actor.id)) {
        throw new AppError('still_member', 'Remove everybody else from the household first.');
      }
      removeHousehold(tx, actor, householdId);
    },
    { behavior: 'immediate' },
  );
}

function removeHousehold(tx: Tx, actor: Actor, householdId: string): void {
  const { name } = getHousehold(tx, householdId);
  recordAudit(tx, {
    householdId: null,
    actor,
    action: 'household.deleted',
    target: { type: 'household', id: householdId, name },
  });
  // Everything in a household refers to it. The nightly clean-up removes its files from the disk.
  tx.delete(household).where(eq(household.id, householdId)).run();
}
