import { and, count, desc, eq, gt, lte, ne, sql } from 'drizzle-orm';
import type {
  AdminUser,
  Household,
  Me,
  NewAccount,
  SessionInfo,
  SetupInput,
  Theme,
} from '../../shared/schemas.ts';
import type { ActiveSession, Auth, SessionUser } from '../auth/auth.ts';
import type { Db, Tx } from '../db/client.ts';
import {
  account,
  household,
  membership,
  passwordReset,
  person,
  session,
  user,
  verification,
} from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { createToken, hashToken } from '../tokens.ts';
import { type Actor, recordAudit } from './audit.ts';
import { createHousehold, listMemberships } from './households.ts';
import { canCreateHouseholds } from './server-settings.ts';

const HOUR = 60 * 60 * 1000;
const RESET_LINK_HOURS = 24;

export function isSetupComplete(db: Tx): boolean {
  return db.select({ id: user.id }).from(user).limit(1).get() !== undefined;
}

/** Creates the user and their password together. The caller hashes first: hashing is slow. */
export function insertUser(
  tx: Tx,
  input: Omit<NewAccount, 'password'> & { passwordHash: string; isSystemAdmin?: boolean },
): SessionUser {
  const taken = tx.select({ id: user.id }).from(user).where(eq(user.email, input.email)).get();
  if (taken) {
    throw new AppError('email_taken', 'An account with this email address already exists.', {
      email: 'email_taken',
    });
  }
  const row = tx
    .insert(user)
    .values({
      name: input.name,
      email: input.email,
      isSystemAdmin: input.isSystemAdmin ?? false,
    })
    .returning()
    .get();
  tx.insert(account)
    .values({
      userId: row.id,
      accountId: row.id,
      providerId: 'credential',
      password: input.passwordHash,
    })
    .run();
  return row;
}

/** First start only: the first administrator and their household. */
export async function completeSetup(db: Db, auth: Auth, input: SetupInput): Promise<Household> {
  const alreadyDone = new AppError('setup_complete', 'ThiccASSets has already been set up.');
  if (isSetupComplete(db)) throw alreadyDone;
  const passwordHash = await auth.hashPassword(input.account.password);
  return db.transaction(
    (tx) => {
      // Checked again under the write lock, in case two people submitted at once.
      if (isSetupComplete(tx)) throw alreadyDone;
      const owner = insertUser(tx, { ...input.account, passwordHash, isSystemAdmin: true });
      recordAudit(tx, { householdId: null, actor: owner, action: 'system.set_up' });
      return createHousehold(tx, owner, input.household);
    },
    { behavior: 'immediate' },
  );
}

// The signed-in person -------------------------------------------------------

export function getMe(db: Db, current: SessionUser): Me {
  return {
    ...current,
    canCreateHouseholds: canCreateHouseholds(db, current),
    memberships: listMemberships(db, current.id),
  };
}

export function updateMe(
  db: Db,
  current: SessionUser,
  input: { name?: string | undefined; theme?: Theme | undefined },
): Me {
  const row = db.transaction((tx) => {
    const updated = tx
      .update(user)
      .set({ name: input.name ?? current.name, theme: input.theme ?? current.theme })
      .where(eq(user.id, current.id))
      .returning()
      .get();
    // A person who still has the old account name follows the change; a custom name stays.
    tx.update(person)
      .set({ name: updated.name, version: sql`${person.version} + 1` })
      .where(
        and(
          eq(person.userId, current.id),
          eq(person.name, current.name),
          ne(person.name, updated.name),
        ),
      )
      .run();
    return updated;
  });
  return getMe(db, {
    id: row.id,
    name: row.name,
    email: row.email,
    isSystemAdmin: row.isSystemAdmin,
    theme: row.theme,
  });
}

export async function requirePassword(
  auth: Auth,
  userId: string,
  password: string,
  field: string,
): Promise<void> {
  if (await auth.checkPassword(userId, password)) return;
  throw new AppError('wrong_password', 'That is not your current password.', {
    [field]: 'wrong_password',
  });
}

export async function changeEmail(
  db: Db,
  auth: Auth,
  current: SessionUser,
  input: { email: string; password: string },
): Promise<void> {
  await requirePassword(auth, current.id, input.password, 'password');
  db.transaction((tx) => {
    const taken = tx
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.email, input.email), ne(user.id, current.id)))
      .get();
    if (taken) {
      throw new AppError('email_taken', 'An account with this email address already exists.', {
        email: 'email_taken',
      });
    }
    tx.update(user).set({ email: input.email }).where(eq(user.id, current.id)).run();
    recordAudit(tx, { householdId: null, actor: current, action: 'user.email_changed' });
  });
}

function setPassword(tx: Tx, userId: string, passwordHash: string): void {
  tx.update(account)
    .set({ password: passwordHash })
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    .run();
  // A waiting reset link would let somebody undo this change.
  tx.delete(passwordReset).where(eq(passwordReset.userId, userId)).run();
}

export async function changePassword(
  db: Db,
  auth: Auth,
  active: ActiveSession,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  await requirePassword(auth, active.user.id, input.currentPassword, 'currentPassword');
  const hash = await auth.hashPassword(input.newPassword);
  db.transaction((tx) => {
    setPassword(tx, active.user.id, hash);
    tx.delete(session)
      .where(and(eq(session.userId, active.user.id), ne(session.id, active.sessionId)))
      .run();
    recordAudit(tx, { householdId: null, actor: active.user, action: 'user.password_changed' });
  });
}

export function listSessions(db: Db, active: ActiveSession): SessionInfo[] {
  return db
    .select()
    .from(session)
    .where(and(eq(session.userId, active.user.id), gt(session.expiresAt, new Date())))
    .orderBy(desc(session.updatedAt))
    .all()
    .map((row) => ({
      id: row.id,
      current: row.id === active.sessionId,
      userAgent: row.userAgent,
      createdAt: row.createdAt.toISOString(),
      lastSeenAt: row.updatedAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    }));
}

export function endSession(db: Db, active: ActiveSession, sessionId: string): void {
  const { changes } = db
    .delete(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, active.user.id)))
    .run();
  if (changes === 0) throw notFound('That session');
}

// Password reset links -------------------------------------------------------

export function createResetLink(
  db: Db,
  actor: Actor,
  target: { id: string } | { email: string },
): { token: string; expiresAt: string } {
  return db.transaction((tx) => {
    const row = tx
      .select()
      .from(user)
      .where('id' in target ? eq(user.id, target.id) : eq(user.email, target.email))
      .get();
    if (!row) throw notFound('That account');
    const { token, hash } = createToken();
    const expiresAt = new Date(Date.now() + RESET_LINK_HOURS * HOUR);
    tx.delete(passwordReset).where(eq(passwordReset.userId, row.id)).run();
    tx.insert(passwordReset).values({ userId: row.id, tokenHash: hash, expiresAt }).run();
    recordAudit(tx, {
      householdId: null,
      actor,
      action: 'user.reset_link_created',
      target: { type: 'user', id: row.id, name: row.name },
    });
    return { token, expiresAt: expiresAt.toISOString() };
  });
}

function findReset(tx: Tx, token: string) {
  const row = tx
    .select({ user })
    .from(passwordReset)
    .innerJoin(user, eq(user.id, passwordReset.userId))
    .where(
      and(eq(passwordReset.tokenHash, hashToken(token)), gt(passwordReset.expiresAt, new Date())),
    )
    .get();
  if (!row) throw new AppError('link_invalid', 'This link has expired or was already used.');
  return row.user;
}

export function previewReset(db: Db, token: string): { email: string } {
  return { email: findReset(db, token).email };
}

export async function useResetLink(
  db: Db,
  auth: Auth,
  token: string,
  password: string,
): Promise<void> {
  findReset(db, token);
  const hash = await auth.hashPassword(password);
  db.transaction(
    (tx) => {
      const target = findReset(tx, token);
      setPassword(tx, target.id, hash);
      tx.delete(session).where(eq(session.userId, target.id)).run();
      recordAudit(tx, { householdId: null, actor: target, action: 'user.password_reset' });
    },
    { behavior: 'immediate' },
  );
}

// System administration ------------------------------------------------------

export function listUsers(db: Tx): AdminUser[] {
  return db
    .select({ user, householdCount: count(membership.id) })
    .from(user)
    .leftJoin(membership, eq(membership.userId, user.id))
    .groupBy(user.id)
    .orderBy(user.name)
    .all()
    .map(({ user: row, householdCount }) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      isSystemAdmin: row.isSystemAdmin,
      disabled: row.disabledAt !== null,
      householdCount,
      createdAt: row.createdAt.toISOString(),
    }));
}

/** Whether nobody could look after the server without this account. */
export function isLastSystemAdmin(db: Tx, userId: string): boolean {
  const active = listUsers(db).filter((account) => account.isSystemAdmin && !account.disabled);
  return active.length === 1 && active[0]?.id === userId;
}

export const lastSystemAdmin = () =>
  new AppError('last_system_admin', 'ThiccASSets needs at least one active system administrator.');

export function updateUser(
  db: Db,
  actor: Actor,
  userId: string,
  input: { isSystemAdmin?: boolean | undefined; disabled?: boolean | undefined },
): AdminUser {
  return db.transaction((tx) => {
    const before = listUsers(tx).find((u) => u.id === userId);
    if (!before) throw notFound('That account');
    const isSystemAdmin = input.isSystemAdmin ?? before.isSystemAdmin;
    const disabled = input.disabled ?? before.disabled;
    if ((!isSystemAdmin || disabled) && isLastSystemAdmin(tx, userId)) throw lastSystemAdmin();
    const target = { type: 'user', id: userId, name: before.name };
    if (isSystemAdmin !== before.isSystemAdmin) {
      tx.update(user).set({ isSystemAdmin }).where(eq(user.id, userId)).run();
      const action = isSystemAdmin ? 'user.admin_granted' : 'user.admin_revoked';
      recordAudit(tx, { householdId: null, actor, action, target });
    }
    if (disabled !== before.disabled) {
      tx.update(user)
        .set({ disabledAt: disabled ? new Date() : null })
        .where(eq(user.id, userId))
        .run();
      if (disabled) tx.delete(session).where(eq(session.userId, userId)).run();
      const action = disabled ? 'user.disabled' : 'user.enabled';
      recordAudit(tx, { householdId: null, actor, action, target });
    }
    return { ...before, isSystemAdmin, disabled };
  });
}

/** Names and sizes only. Running the server does not open other households' records. */
export function listHouseholdsForAdmin(db: Db) {
  return db
    .select({
      id: household.id,
      name: household.name,
      createdAt: household.createdAt,
      memberCount: count(membership.id),
    })
    .from(household)
    .leftJoin(membership, eq(membership.householdId, household.id))
    .groupBy(household.id)
    .orderBy(household.name)
    .all()
    .map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export function deleteExpiredAccess(db: Db, now: Date): void {
  db.delete(session).where(lte(session.expiresAt, now)).run();
  db.delete(passwordReset).where(lte(passwordReset.expiresAt, now)).run();
  db.delete(verification).where(lte(verification.expiresAt, now)).run();
}
