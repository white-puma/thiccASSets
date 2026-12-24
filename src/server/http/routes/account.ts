import { z } from 'zod';
import {
  accountDeletionSchema,
  changeEmailSchema,
  changePasswordSchema,
  deleteAccountSchema,
  householdSchema,
  householdSettingsSchema,
  meSchema,
  sessionSchema,
  updateMeSchema,
} from '../../../shared/schemas.ts';
import {
  changeEmail,
  changePassword,
  endSession,
  getMe,
  listSessions,
  requirePassword,
  updateMe,
} from '../../services/accounts.ts';
import { deleteAccount, planDeletion } from '../../services/deletion.ts';
import { createHousehold } from '../../services/households.ts';
import { assertCanCreateHouseholds } from '../../services/server-settings.ts';
import { currentSession, requestInfo, setCookies } from '../access.ts';
import type { AppDeps } from '../app.ts';
import { type Api, idParam, noContent, STRICT_LIMIT } from './types.ts';

/** The signed-in person's own account. */
export function accountRoutes(api: Api, { db, auth }: AppDeps): void {
  const access = { access: 'user' } as const;
  const strict = { access: 'user', rateLimit: STRICT_LIMIT } as const;
  const tags = ['Account'];

  api.get('/me', { config: access, schema: { tags, response: { 200: meSchema } } }, (request) =>
    getMe(db, currentSession(request).user),
  );

  api.patch(
    '/me',
    { config: access, schema: { tags, body: updateMeSchema, response: { 200: meSchema } } },
    (request) => updateMe(db, currentSession(request).user, request.body),
  );

  api.put(
    '/me/email',
    { config: strict, schema: { tags, body: changeEmailSchema, response: { 204: noContent } } },
    async (request, reply) => {
      await changeEmail(db, auth, currentSession(request).user, request.body);
      return reply.status(204).send(null);
    },
  );

  api.put(
    '/me/password',
    {
      config: strict,
      schema: {
        tags,
        summary: 'Change your password and sign out everywhere else',
        body: changePasswordSchema,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      await changePassword(db, auth, currentSession(request), request.body);
      return reply.status(204).send(null);
    },
  );

  api.get(
    '/me/deletion',
    {
      config: access,
      schema: {
        tags,
        summary: 'What deleting your account takes along, and what stops it',
        response: { 200: accountDeletionSchema },
      },
    },
    (request) => planDeletion(db, currentSession(request).user.id),
  );

  api.post(
    '/me/deletion',
    {
      config: strict,
      schema: {
        tags,
        summary: 'Delete your account for good',
        body: deleteAccountSchema,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { user } = currentSession(request);
      const { password, householdIds } = request.body;
      await requirePassword(auth, user.id, password, 'password');
      deleteAccount(db, user, user.id, householdIds);
      setCookies(reply, await auth.signOut(requestInfo(request)));
      return reply.status(204).send(null);
    },
  );

  api.get(
    '/me/sessions',
    { config: access, schema: { tags, response: { 200: z.array(sessionSchema) } } },
    (request) => listSessions(db, currentSession(request)),
  );

  api.delete(
    '/me/sessions/:sessionId',
    {
      config: access,
      schema: { tags, params: z.object({ sessionId: idParam }), response: { 204: noContent } },
    },
    async (request, reply) => {
      endSession(db, currentSession(request), request.params.sessionId);
      return reply.status(204).send(null);
    },
  );

  api.delete(
    '/session',
    { config: access, schema: { tags, summary: 'Sign out', response: { 204: noContent } } },
    async (request, reply) => {
      setCookies(reply, await auth.signOut(requestInfo(request)));
      return reply.status(204).send(null);
    },
  );

  api.post(
    '/households',
    {
      config: { access: 'user', rateLimit: STRICT_LIMIT },
      schema: {
        tags: ['Households'],
        summary: 'Create another household, with you as its administrator',
        description:
          'For server administrators, and for everybody if they turned that on. See `canCreateHouseholds` in `GET /me`.',
        body: householdSettingsSchema,
        response: { 201: householdSchema },
      },
    },
    async (request, reply) => {
      const { user } = currentSession(request);
      const created = db.transaction((tx) => {
        assertCanCreateHouseholds(tx, user);
        return createHousehold(tx, user, request.body);
      });
      return reply.status(201).send(created);
    },
  );
}
