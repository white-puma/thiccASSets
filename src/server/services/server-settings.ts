import type { ServerSettings } from '../../shared/schemas.ts';
import type { SessionUser } from '../auth/auth.ts';
import type { Db, Tx } from '../db/client.ts';
import { serverSetting } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';

const DEFAULTS: ServerSettings = { openHouseholds: false };

/** What server administrators choose in the interface. The rest comes from the environment. */
export function getServerSettings(db: Tx): ServerSettings {
  const rows = db.select().from(serverSetting).all();
  return { ...DEFAULTS, ...Object.fromEntries(rows.map(({ key, value }) => [key, value])) };
}

export function updateServerSettings(
  db: Db,
  actor: Actor,
  input: Partial<ServerSettings>,
): ServerSettings {
  return db.transaction((tx) => {
    const before = getServerSettings(tx);
    const after = { ...before, ...input };
    for (const key of Object.keys(DEFAULTS) as (keyof ServerSettings)[]) {
      const value = after[key];
      if (value === before[key]) continue;
      tx.insert(serverSetting)
        .values({ key, value })
        .onConflictDoUpdate({ target: serverSetting.key, set: { value } })
        .run();
      const detail = { key, value };
      recordAudit(tx, { householdId: null, actor, action: 'server.setting_changed', detail });
    }
    return after;
  });
}

export const canCreateHouseholds = (db: Tx, user: Pick<SessionUser, 'isSystemAdmin'>): boolean =>
  user.isSystemAdmin || getServerSettings(db).openHouseholds;

export function assertCanCreateHouseholds(db: Tx, user: Pick<SessionUser, 'isSystemAdmin'>): void {
  if (canCreateHouseholds(db, user)) return;
  throw new AppError('forbidden', 'Only a server administrator can create households here.');
}
