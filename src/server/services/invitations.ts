import { and, eq, gt, lte } from 'drizzle-orm';
import type { Role } from '../../shared/access.ts';
import type { Invitation, NewAccount } from '../../shared/schemas.ts';
import type { Auth, SessionUser } from '../auth/auth.ts';
import type { Db, Tx } from '../db/client.ts';
import { household, invitation } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { createToken, hashToken } from '../tokens.ts';
import { insertUser } from './accounts.ts';
import { type Actor, recordAudit } from './audit.ts';
import { addMember, getRole } from './households.ts';
import { getPerson } from './people.ts';

const DAY = 24 * 60 * 60 * 1000;

function toInvitation(row: typeof invitation.$inferSelect): Invitation {
  return {
    id: row.id,
    role: row.role,
    note: row.note,
    personId: row.personId,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

export function listInvitations(db: Db, householdId: string): Invitation[] {
  return db
    .select()
    .from(invitation)
    .where(and(eq(invitation.householdId, householdId), gt(invitation.expiresAt, new Date())))
    .orderBy(invitation.id)
    .all()
    .map(toInvitation);
}

/** The token is returned once. Only its hash is stored. */
export function createInvitation(
  db: Db,
  actor: Actor,
  householdId: string,
  input: { role: Role; note: string; personId: string | null; expiresInDays: number },
): Invitation & { token: string } {
  return db.transaction((tx) => {
    if (input.personId && getPerson(tx, householdId, input.personId).hasAccount) {
      throw new AppError('has_account', 'This person can already sign in to the household.');
    }
    const { token, hash } = createToken();
    const row = tx
      .insert(invitation)
      .values({
        householdId,
        tokenHash: hash,
        role: input.role,
        note: input.note,
        personId: input.personId,
        createdByName: actor.name,
        expiresAt: new Date(Date.now() + input.expiresInDays * DAY),
      })
      .returning()
      .get();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'invitation.created',
      detail: { role: input.role, note: input.note },
    });
    return { ...toInvitation(row), token };
  });
}

export function revokeInvitation(
  db: Db,
  actor: Actor,
  householdId: string,
  invitationId: string,
): void {
  db.transaction((tx) => {
    const row = tx
      .delete(invitation)
      .where(and(eq(invitation.id, invitationId), eq(invitation.householdId, householdId)))
      .returning()
      .get();
    if (!row) throw notFound('That invitation');
    recordAudit(tx, {
      householdId,
      actor,
      action: 'invitation.revoked',
      detail: { role: row.role, note: row.note },
    });
  });
}

function findInvitation(tx: Tx, token: string) {
  const row = tx
    .select({ invitation, householdName: household.name })
    .from(invitation)
    .innerJoin(household, eq(household.id, invitation.householdId))
    .where(and(eq(invitation.tokenHash, hashToken(token)), gt(invitation.expiresAt, new Date())))
    .get();
  if (!row) throw new AppError('link_invalid', 'This link has expired or was already used.');
  return row;
}

export function previewInvitation(db: Db, token: string) {
  const row = findInvitation(db, token);
  return {
    householdName: row.householdName,
    role: row.invitation.role,
    invitedBy: row.invitation.createdByName,
    expiresAt: row.invitation.expiresAt.toISOString(),
  };
}

function join(tx: Tx, token: string, member: Pick<SessionUser, 'id' | 'name'>): string {
  const { invitation: invite } = findInvitation(tx, token);
  const { householdId, role } = invite;
  if (getRole(tx, householdId, member.id) !== null) {
    throw new AppError('already_member', 'You already belong to this household.');
  }
  addMember(tx, { householdId, member, role, personId: invite.personId });
  tx.delete(invitation).where(eq(invitation.id, invite.id)).run();
  recordAudit(tx, { householdId, actor: member, action: 'member.joined', detail: { role } });
  return householdId;
}

export function acceptAsUser(db: Db, token: string, member: SessionUser): string {
  return db.transaction((tx) => join(tx, token, member), { behavior: 'immediate' });
}

export async function acceptWithNewAccount(
  db: Db,
  auth: Auth,
  token: string,
  input: NewAccount,
): Promise<string> {
  findInvitation(db, token);
  const passwordHash = await auth.hashPassword(input.password);
  return db.transaction((tx) => join(tx, token, insertUser(tx, { ...input, passwordHash })), {
    behavior: 'immediate',
  });
}

export function deleteExpiredInvitations(db: Db, now: Date): void {
  db.delete(invitation).where(lte(invitation.expiresAt, now)).run();
}
