import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import type { AuditEntry } from '../../shared/schemas.ts';
import type { SessionUser } from '../auth/auth.ts';
import type { Db, Tx } from '../db/client.ts';
import { auditLog } from '../db/schema.ts';

export type Actor = Pick<SessionUser, 'id' | 'name'> | { id: null; name: string };
export const SYSTEM_ACTOR: Actor = { id: null, name: 'ThiccASSets' };

interface AuditInput {
  /** Null for system-wide events. */
  householdId: string | null;
  actor: Actor;
  action: string;
  target?: { type: string; id: string; name: string };
  detail?: Record<string, unknown>;
}

/** Call inside the same transaction as the change, so neither can exist without the other. */
export function recordAudit(tx: Tx, input: AuditInput): void {
  tx.insert(auditLog)
    .values({
      householdId: input.householdId,
      actorUserId: input.actor.id,
      actorName: input.actor.name,
      action: input.action,
      targetType: input.target?.type ?? null,
      targetId: input.target?.id ?? null,
      targetName: input.target?.name ?? null,
      detail: input.detail ?? {},
    })
    .run();
}

export function listAudit(
  db: Db,
  householdId: string | null,
  page: { before?: string | undefined; limit: number },
  /** Only what happened to this one record. */
  targetId?: string,
): { entries: AuditEntry[]; nextBefore: string | null } {
  const rows = db
    .select()
    .from(auditLog)
    .where(
      and(
        householdId === null ? isNull(auditLog.householdId) : eq(auditLog.householdId, householdId),
        targetId ? eq(auditLog.targetId, targetId) : undefined,
        page.before ? lt(auditLog.id, page.before) : undefined,
        // One line says that somebody imported 800 assets. Each asset's own history has the rest.
        targetId ? undefined : sql`json_extract(${auditLog.detail}, '$.imported') is null`,
      ),
    )
    .orderBy(desc(auditLog.id))
    .limit(page.limit + 1)
    .all();
  const entries = rows.slice(0, page.limit).map((row) => ({
    id: row.id,
    action: row.action,
    actorName: row.actorName,
    targetType: row.targetType,
    targetName: row.targetName,
    detail: row.detail,
    createdAt: row.createdAt.toISOString(),
  }));
  return { entries, nextBefore: rows.length > page.limit ? (entries.at(-1)?.id ?? null) : null };
}
