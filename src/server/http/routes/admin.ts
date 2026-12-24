import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  accountDeletionSchema,
  adminHouseholdSchema,
  adminUserSchema,
  auditPageSchema,
  backupDownloadSchema,
  backupSchema,
  backupStatusSchema,
  confirmPasswordSchema,
  deleteAccountSchema,
  pageQuerySchema,
  resetLinkSchema,
  serverSettingsSchema,
  storageSchema,
  updateAdminUserSchema,
  updateServerSettingsSchema,
} from '../../../shared/schemas.ts';
import {
  createBackup,
  deleteBackup,
  findBackup,
  listBackups,
  openBackup,
  receiveBackup,
  requestRestore,
} from '../../backup/archive.ts';
import { createDownloadLinks } from '../../backup/downloads.ts';
import { job } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { diskSpace, freeSpace } from '../../files/disk.ts';
import { BACKUP_JOB } from '../../scheduler/scheduler.ts';
import {
  createResetLink,
  listHouseholdsForAdmin,
  listUsers,
  requirePassword,
  updateUser,
} from '../../services/accounts.ts';
import { listAudit, recordAudit } from '../../services/audit.ts';
import { deleteAccount, planDeletion } from '../../services/deletion.ts';
import { filesByHousehold } from '../../services/files.ts';
import { getServerSettings, updateServerSettings } from '../../services/server-settings.ts';
import { currentSession } from '../access.ts';
import type { AppDeps } from '../app.ts';
import { type Api, idParam, noContent, STRICT_LIMIT, tokenParams } from './types.ts';

/** Looking after the installation. None of these routes open a household's records. */
export function adminRoutes(api: Api, { auth, config, db, restart }: AppDeps): void {
  const access = { access: 'system-admin' } as const;
  const tags = ['Administration'];
  const backupParams = z.object({ name: z.string().max(120) });
  const downloads = createDownloadLinks();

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

  api.get(
    '/admin/users/:userId/deletion',
    {
      config: access,
      schema: {
        tags,
        summary: 'What deleting an account takes along, and what stops it',
        params: z.object({ userId: idParam }),
        response: { 200: accountDeletionSchema },
      },
    },
    (request) => planDeletion(db, request.params.userId),
  );

  api.post(
    '/admin/users/:userId/deletion',
    {
      config: { ...access, rateLimit: STRICT_LIMIT },
      schema: {
        tags,
        summary: 'Delete an account for good, after entering your own password',
        params: z.object({ userId: idParam }),
        body: deleteAccountSchema,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { user } = currentSession(request);
      const { password, householdIds } = request.body;
      await requirePassword(auth, user.id, password, 'password');
      deleteAccount(db, user, request.params.userId, householdIds);
      return reply.status(204).send(null);
    },
  );

  api.get(
    '/admin/settings',
    { config: access, schema: { tags, response: { 200: serverSettingsSchema } } },
    () => getServerSettings(db),
  );

  api.patch(
    '/admin/settings',
    {
      config: access,
      schema: { tags, body: updateServerSettingsSchema, response: { 200: serverSettingsSchema } },
    },
    (request) => updateServerSettings(db, currentSession(request).user, request.body),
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
    (request) => listAudit(db, { householdId: null, userId: null }, request.query),
  );

  api.get(
    '/admin/storage',
    {
      config: access,
      schema: {
        tags,
        summary: 'How much room everything takes, and how much is left',
        response: { 200: storageSchema },
      },
    },
    async () => {
      const { data, database } = config.paths;
      const [disk, backups] = await Promise.all([diskSpace(data), listBackups(config)]);
      // Next to the database is what SQLite has not merged into it yet.
      const sizes = await Promise.all(
        [database, `${database}-wal`].map((path) =>
          stat(path).then(
            ({ size }) => size,
            () => 0,
          ),
        ),
      );
      return {
        freeBytes: disk.free,
        totalBytes: disk.total,
        databaseBytes: sizes.reduce((sum, size) => sum + size, 0),
        households: filesByHousehold(db),
        backups: {
          count: backups.length,
          sizeBytes: backups.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0),
          freeBytes: await freeSpace(config.paths.backups),
        },
        uploadLimit: config.uploadLimit,
      };
    },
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

  // The file is written to disk as it arrives, so its size is limited only by the free space.
  api.register(async (uploads) => {
    uploads.addContentTypeParser('application/gzip', (_request, payload, done) =>
      done(null, payload),
    );
    uploads.withTypeProvider<ZodTypeProvider>().post(
      '/admin/backups/upload',
      {
        config: { ...access, rateLimit: { max: 10, timeWindow: '10 minutes' } },
        schema: {
          tags,
          summary: 'Add a backup file from another device. The body is the file itself.',
          consumes: ['application/gzip'],
          response: { 201: backupSchema },
        },
      },
      async (request, reply) => {
        const { body } = request;
        if (!(body instanceof Readable)) {
          throw new AppError('validation', 'Send the backup file as application/gzip.');
        }
        const size = Number(request.headers['content-length'] ?? 0);
        const backup = await receiveBackup(config, body, size);
        recordAudit(db, {
          householdId: null,
          actor: currentSession(request).user,
          action: 'backup.uploaded',
          target: { type: 'backup', id: backup.name, name: backup.name },
        });
        return reply.status(201).send(backup);
      },
    );
  });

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

  // A backup holds everybody's records and password hashes. Asking for the password again means that
  // a browser left signed in is not enough to walk away with a copy.
  api.post(
    '/admin/backups/:name/download',
    {
      config: { ...access, rateLimit: STRICT_LIMIT },
      schema: {
        tags,
        summary: 'Confirm your password and get a link to a backup file that works for 5 minutes',
        params: backupParams,
        body: confirmPasswordSchema,
        response: { 201: backupDownloadSchema },
      },
    },
    async (request, reply) => {
      const { user } = currentSession(request);
      await requirePassword(auth, user.id, request.body.password, 'password');
      const { name } = await findBackup(config, request.params.name);
      recordAudit(db, {
        householdId: null,
        actor: user,
        action: 'backup.downloaded',
        target: { type: 'backup', id: name, name },
      });
      return reply.status(201).send(downloads.create(name, user.id));
    },
  );

  api.get(
    '/admin/backup-downloads/:token',
    {
      config: access,
      schema: {
        tags,
        summary: 'Download a backup file',
        produces: ['application/gzip'],
        params: tokenParams,
        response: {
          200: z
            .unknown()
            .meta({ type: 'string', format: 'binary', description: 'The backup file' }),
        },
      },
    },
    async (request, reply) => {
      const name = downloads.find(request.params.token, currentSession(request).user.id);
      if (!name) throw new AppError('not_found', 'This download link no longer works.');
      const { sizeBytes, stream } = await openBackup(config, name);
      return reply
        .type('application/gzip')
        .header('content-length', sizeBytes)
        .header('content-disposition', `attachment; filename="${name}"`)
        .send(stream);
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
