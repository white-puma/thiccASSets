import { and, count, eq } from 'drizzle-orm';
import type { Role } from '../../shared/access.ts';
import type { Household, HouseholdSettings, Me, Member } from '../../shared/schemas.ts';
import type { SessionUser } from '../auth/auth.ts';
import type { Db, Tx } from '../db/client.ts';
import { household, membership, person, savedView, share, user } from '../db/schema.ts';
import { AppError, notFound, staleVersion } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';
import { addDefaultLists } from './lists.ts';

export function toHousehold(row: typeof household.$inferSelect): Household {
  const { updatedAt: _, nextAssetNumber: __, createdAt, ...rest } = row;
  return { ...rest, createdAt: createdAt.toISOString() };
}

export function getHousehold(db: Tx, householdId: string): Household {
  const row = db.select().from(household).where(eq(household.id, householdId)).get();
  if (!row) throw notFound('That household');
  return toHousehold(row);
}

export function getRole(db: Tx, householdId: string, userId: string): Role | null {
  const row = db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId)))
    .get();
  return row?.role ?? null;
}

export function listMemberships(db: Tx, userId: string): Me['memberships'] {
  return db
    .select({ household, role: membership.role })
    .from(membership)
    .innerJoin(household, eq(household.id, membership.householdId))
    .where(eq(membership.userId, userId))
    .orderBy(household.name)
    .all()
    .map((row) => ({ household: toHousehold(row.household), role: row.role }));
}

/** Adds somebody to a household and makes sure they appear in its list of people. */
export function addMember(
  tx: Tx,
  input: {
    householdId: string;
    member: Pick<SessionUser, 'id' | 'name'>;
    role: Role;
    personId?: string | null;
  },
): void {
  const { householdId, member, role } = input;
  tx.insert(membership).values({ householdId, userId: member.id, role }).run();

  // Somebody who left and came back, or was already listed as a person, keeps that record.
  const previous = tx
    .select({ id: person.id })
    .from(person)
    .where(and(eq(person.householdId, householdId), eq(person.userId, member.id)))
    .get();
  if (previous) return;
  if (input.personId) {
    const linked = tx.select().from(person).where(eq(person.id, input.personId)).get();
    if (linked && linked.householdId === householdId && linked.userId === null) {
      tx.update(person)
        .set({ userId: member.id, version: linked.version + 1 })
        .where(eq(person.id, linked.id))
        .run();
      return;
    }
  }
  tx.insert(person).values({ householdId, userId: member.id, name: member.name }).run();
}

export function createHousehold(
  tx: Tx,
  owner: Pick<SessionUser, 'id' | 'name'>,
  settings: HouseholdSettings,
): Household {
  const row = tx.insert(household).values(settings).returning().get();
  addMember(tx, { householdId: row.id, member: owner, role: 'household_admin' });
  addDefaultLists(tx, row.id);
  recordAudit(tx, {
    householdId: row.id,
    actor: owner,
    action: 'household.created',
    target: { type: 'household', id: row.id, name: row.name },
  });
  return toHousehold(row);
}

export function updateHousehold(
  db: Db,
  actor: Actor,
  householdId: string,
  input: HouseholdSettings & { version: number },
): Household {
  return db.transaction((tx) => {
    const before = getHousehold(tx, householdId);
    const { version, ...settings } = input;
    if (before.version !== version) throw staleVersion();
    const changed = (Object.keys(settings) as (keyof HouseholdSettings)[]).filter(
      (key) => settings[key] !== before[key],
    );
    if (changed.length === 0) return before;
    const row = tx
      .update(household)
      .set({ ...settings, version: version + 1 })
      .where(eq(household.id, householdId))
      .returning()
      .get();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'household.updated',
      target: { type: 'household', id: householdId, name: row.name },
      detail: { fields: changed },
    });
    return toHousehold(row);
  });
}

// Members --------------------------------------------------------------------

export function listMembers(db: Tx, householdId: string): Member[] {
  return db
    .select({
      id: membership.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      role: membership.role,
      joinedAt: membership.createdAt,
    })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.householdId, householdId))
    .orderBy(user.name)
    .all()
    .map((row) => ({ ...row, joinedAt: row.joinedAt.toISOString() }));
}

function getMember(tx: Tx, householdId: string, memberId: string): Member {
  const member = listMembers(tx, householdId).find((m) => m.id === memberId);
  if (!member) throw notFound('That member');
  return member;
}

function assertAnotherAdmin(tx: Tx, householdId: string): void {
  const admins = tx
    .select({ n: count() })
    .from(membership)
    .where(and(eq(membership.householdId, householdId), eq(membership.role, 'household_admin')))
    .get();
  if ((admins?.n ?? 0) <= 1) {
    throw new AppError(
      'last_household_admin',
      'A household needs at least one administrator. Make somebody else an administrator first.',
    );
  }
}

export function changeRole(
  db: Db,
  actor: Actor,
  householdId: string,
  memberId: string,
  role: Role,
): Member {
  return db.transaction((tx) => {
    const member = getMember(tx, householdId, memberId);
    if (member.role === role) return member;
    if (member.role === 'household_admin') assertAnotherAdmin(tx, householdId);
    tx.update(membership).set({ role }).where(eq(membership.id, memberId)).run();
    // Being a guest again later starts with nothing.
    tx.delete(share).where(eq(share.membershipId, memberId)).run();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'member.role_changed',
      target: { type: 'user', id: member.userId, name: member.name },
      detail: { from: member.role, to: role },
    });
    return { ...member, role };
  });
}

/**
 * Removes access. The person record stays, so past ownership and loans still make sense. So do
 * their private assets, which nobody sees until they come back or an administrator deletes them.
 */
export function removeMember(db: Db, actor: Actor, householdId: string, memberId: string): void {
  db.transaction((tx) => {
    const member = getMember(tx, householdId, memberId);
    endMembership(tx, actor, householdId, member.userId);
  });
}

/** The same, as a part of deleting an account. */
export function endMembership(tx: Tx, actor: Actor, householdId: string, userId: string): void {
  const member = listMembers(tx, householdId).find((m) => m.userId === userId);
  if (!member) throw notFound('That member');
  if (member.role === 'household_admin') assertAnotherAdmin(tx, householdId);
  tx.delete(membership).where(eq(membership.id, member.id)).run();
  tx.update(person)
    .set({ userId: null })
    .where(and(eq(person.householdId, householdId), eq(person.userId, userId)))
    .run();
  tx.delete(savedView)
    .where(
      and(
        eq(savedView.householdId, householdId),
        eq(savedView.userId, userId),
        eq(savedView.shared, false),
      ),
    )
    .run();
  recordAudit(tx, {
    householdId,
    actor,
    action: actor.id === userId ? 'member.left' : 'member.removed',
    target: { type: 'user', id: userId, name: member.name },
  });
}

export function leaveHousehold(db: Db, member: SessionUser, householdId: string): void {
  db.transaction((tx) => endMembership(tx, member, householdId, member.id));
}
