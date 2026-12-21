import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  adminHouseholdSchema,
  adminUserSchema,
  auditPageSchema,
  backupSchema,
  backupStatusSchema,
  pageQuerySchema,
  resetLinkSchema,
  updateAdminUserSchema,
} from '../../../shared/schemas.ts';
import { createBackup, deleteBackup, listBackups, requestRestore } from '../../backup/archive.ts';
import { job } from '../../db/schema.ts';
import { BACKUP_JOB } from '../../scheduler/scheduler.ts';
import {
  createResetLink,
  listHouseholdsForAdmin,
  listUsers,
  updateUser,
} from '../../services/accounts.ts';
import { listAudit, recordAudit } from '../../services/audit.ts';
import { currentSession } from '../access.ts';
import type { AppDeps } from '../app.ts';
import { type Api, idParam, noContent } from './types.ts';

/** Looking after the installation. None of these routes open a household's records. */
export function adminRoutes(api: Api, { config, db, restart }: AppDeps): void {
  const access = { access: 'system-admin' } as const;
  const tags = ['Administration'];
  const backupParams = z.object({ name: z.string().max(120) });

  api.get(
    '/admin/users',
    { config: access, schema: { tags, response: { 200: z.array(adminUserSchema) } } },
    () => listUsers(db),
  );

  api.patch(
    '/admin/users/:userId',
    {
      config: access,
      schema: {
        tags,
        params: z.object({ userId: idParam }),
        body: updateAdminUserSchema,
        response: { 200: adminUserSchema },
      },
    },
    (request) => updateUser(db, currentSession(request).user, request.params.userId, request.body),
  );

  api.post(
    '/admin/users/:userId/reset-link',
    {
      config: access,
      schema: {
        tags,
        summary: 'Create a one-time link for choosing a new password',
        params: z.object({ userId: idParam }),
        response: { 201: resetLinkSchema },
      },
    },
    async (request, reply) => {
      const actor = currentSession(request).user;
      const link = createResetLink(db, actor, { id: request.params.userId });
      return reply.status(201).send(link);
    },
  );

  api.get(
    '/admin/households',
    { config: access, schema: { tags, response: { 200: z.array(adminHouseholdSchema) } } },
    () => listHouseholdsForAdmin(db),
  );

  api.get(
    '/admin/activity',
    {
      config: access,
      schema: { tags, querystring: pageQuerySchema, response: { 200: auditPageSchema } },
    },
    (request) => listAudit(db, null, request.query),
  );

  // Backups

  api.get(
    '/admin/backups',
    { config: access, schema: { tags, response: { 200: backupStatusSchema } } },
    async () => {
      const state = db.select().from(job).where(eq(job.key, BACKUP_JOB)).get();
      const { enabled, time, keep } = config.backup;
      return {
        backups: await listBackups(config),
        schedule: {
          enabled,
          time,
          keep,
          timeZone: config.timeZone,
          nextRunAt: enabled ? (state?.nextRunAt.toISOString() ?? null) : null,
          lastRunAt: state?.lastRunAt?.toISOString() ?? null,
          lastError: state?.lastError ?? null,
        },
      };
    },
  );

  api.post(
    '/admin/backups',
    {
      config: { ...access, rateLimit: { max: 10, timeWindow: '10 minutes' } },
      schema: { tags, summary: 'Back up now', response: { 201: backupSchema } },
    },
    async (request, reply) => {
      const backup = await createBackup(config, db.$client, 'manual');
      recordAudit(db, {
        householdId: null,
        actor: currentSession(request).user,
        action: 'backup.created',
        target: { type: 'backup', id: backup.name, name: backup.name },
      });
      return reply.status(201).send(backup);
    },
  );

  api.delete(
    '/admin/backups/:name',
    { config: access, schema: { tags, params: backupParams, response: { 204: noContent } } },
    async (request, reply) => {
      const { name } = request.params;
      await deleteBackup(config, name);
      recordAudit(db, {
        householdId: null,
        actor: currentSession(request).user,
        action: 'backup.deleted',
        target: { type: 'backup', id: name, name },
      });
      return reply.status(204).send(null);
    },
  );

  api.post(
    '/admin/backups/:name/restore',
    {
      config: access,
      schema: {
        tags,
        summary: 'Replace all data with a backup. The app restarts and everybody signs in again.',
        params: backupParams,
        response: { 202: z.object({ version: z.string(), createdAt: z.string() }) },
      },
    },
    async (request, reply) => {
      const { user } = currentSession(request);
      const { version, createdAt } = await requestRestore(config, {
        name: request.params.name,
        requestedBy: user.name,
      });
      // Restart only after the answer has left, so the browser knows to wait.
      reply.raw.once('finish', restart);
      return reply.status(202).send({ version, createdAt });
    },
  );
}
