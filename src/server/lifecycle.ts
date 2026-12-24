import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { createAuth } from './auth/auth.ts';
import { applyRestore, createBackup, readRestoreRequest } from './backup/archive.ts';
import type { Config } from './config.ts';
import { createDb, type Db, openSqlite } from './db/client.ts';
import { applyMigrations, hasData, loadMigrations, pendingMigrations } from './db/migrate.ts';
import { findNetworkShare } from './db/network-share.ts';
import { session } from './db/schema.ts';
import { buildApp } from './http/app.ts';
import { createLogger, type Logger } from './logger.ts';
import {
  BACKUP_JOB,
  createScheduler,
  nextDailyRun,
  type Scheduler,
} from './scheduler/scheduler.ts';
import { deleteExpiredAccess } from './services/accounts.ts';
import { emptyOldTrash } from './services/assets.ts';
import { recordAudit } from './services/audit.ts';
import { removeLostFiles } from './services/files.ts';
import { deleteExpiredInvitations } from './services/invitations.ts';
import { addMissingLists } from './services/lists.ts';

export interface Running {
  app: FastifyInstance;
  db: Db;
  scheduler: Scheduler;
  stop: () => Promise<void>;
}

/** Carries out a waiting restore. A failure is reported and the current data stays in use. */
async function restoreIfRequested(config: Config, log: Logger): Promise<((db: Db) => void) | null> {
  const request = await readRestoreRequest(config);
  if (!request) return null;
  const actor = { id: null, name: request.requestedBy };
  const target = { type: 'backup', id: request.name, name: request.name };
  try {
    // Nothing is lost if the wrong backup was picked: today's data becomes a backup too.
    const current = openSqlite(config.paths.database);
    try {
      if (hasData(current)) await createBackup(config, current, 'pre-restore', request.name);
    } finally {
      current.close();
    }
    const manifest = await applyRestore(config, request);
    log.info({ backup: request.name, version: manifest.version }, 'Backup restored');
    return (db) => {
      // Sessions in the backup may have been ended since. Everybody signs in again.
      db.delete(session).run();
      recordAudit(db, { householdId: null, actor, action: 'backup.restored', target });
    };
  } catch (error) {
    log.error({ backup: request.name, err: error }, 'Restore failed, so nothing was changed');
    const detail = { error: (error as Error).message };
    return (db) =>
      recordAudit(db, {
        householdId: null,
        actor,
        action: 'backup.restore_failed',
        target,
        detail,
      });
  }
}

/** Brings the database up to date, after making a copy of it. */
async function openDatabase(config: Config, log: Logger): Promise<Db> {
  const share = findNetworkShare(config.paths.data);
  if (share) {
    log.warn(
      `The data folder is on a network share (${share}). The database can be damaged there. ` +
        'Move the data folder to a local disk. Backups may stay on the share.',
    );
  }
  const sqlite = openSqlite(config.paths.database);
  try {
    const pending = pendingMigrations(sqlite, loadMigrations(config.paths.migrations));
    if (pending.length > 0) {
      if (hasData(sqlite)) {
        const backup = await createBackup(config, sqlite, 'pre-upgrade');
        log.info({ backup: backup.name }, 'Backed up before upgrading the database');
      }
      applyMigrations(sqlite, pending);
      log.info({ applied: pending.map((m) => m.tag) }, 'Database is up to date');
    }
    return createDb(sqlite);
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

export interface StartOptions {
  /** Called when an administrator asks for a restore. The caller stops and starts the app. */
  onRestart: () => void;
}

export async function start(
  loadConfig: () => Config,
  { onRestart }: StartOptions,
): Promise<Running> {
  const log = createLogger(loadConfig().logLevel);
  const afterRestore = await restoreIfRequested(loadConfig(), log);
  // Read again, because a restore also brings back the key that signs sessions.
  const config = loadConfig();
  const db = await openDatabase(config, log);
  afterRestore?.(db);
  addMissingLists(db);

  const scheduler = createScheduler(
    db,
    [
      ...(config.backup.enabled
        ? [
            {
              key: BACKUP_JOB,
              next: (now: Date) => nextDailyRun(config.backup.time, config.timeZone, now),
              run: async () => {
                await createBackup(config, db.$client, 'scheduled');
              },
            },
          ]
        : []),
      {
        key: 'cleanup',
        next: (now) => nextDailyRun('04:30', config.timeZone, now),
        run: async () => {
          deleteExpiredAccess(db, new Date());
          deleteExpiredInvitations(db, new Date());
          emptyOldTrash(db, new Date());
          await removeLostFiles({ config, db }, new Date());
        },
      },
    ],
    log,
  );

  const app = await buildApp({
    config,
    db,
    auth: createAuth(db, config),
    log,
    instanceId: randomUUID(),
    restart: onRestart,
  });

  return {
    app,
    db,
    scheduler,
    async stop() {
      await app.close();
      await scheduler.stop();
      db.$client.close();
    },
  };
}
