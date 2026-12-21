import { z } from 'zod';
import {
  householdSchema,
  invitationPreviewSchema,
  newAccountSchema,
  passwordSchema,
  setupSchema,
  signInSchema,
  statusSchema,
} from '../../../shared/schemas.ts';
import {
  completeSetup,
  isSetupComplete,
  previewReset,
  useResetLink,
} from '../../services/accounts.ts';
import {
  acceptAsUser,
  acceptWithNewAccount,
  previewInvitation,
} from '../../services/invitations.ts';
import { currentSession, requestInfo, setCookies } from '../access.ts';
import type { AppDeps } from '../app.ts';
import { type Api, noContent, STRICT_LIMIT, tokenParams } from './types.ts';

/** Everything somebody can reach before signing in. */
export function publicRoutes(api: Api, { config, db, auth, instanceId }: AppDeps): void {
  const strict = { access: 'public', rateLimit: STRICT_LIMIT } as const;

  api.get(
    '/status',
    {
      config: { access: 'public' },
      schema: { tags: ['System'], response: { 200: statusSchema } },
    },
    () => ({ setupComplete: isSetupComplete(db), version: config.version, instanceId }),
  );

  api.post(
    '/setup',
    {
      config: strict,
      schema: {
        tags: ['System'],
        summary: 'Create the first administrator and household. Works once.',
        body: setupSchema,
        response: { 201: householdSchema },
      },
    },
    async (request, reply) => {
      const created = await completeSetup(db, auth, request.body);
      const { email, password } = request.body.account;
      setCookies(reply, await auth.signIn(requestInfo(request), email, password));
      return reply.status(201).send(created);
    },
  );

  api.post(
    '/session',
    {
      config: strict,
      schema: {
        tags: ['Account'],
        summary: 'Sign in',
        body: signInSchema,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { email, password } = request.body;
      setCookies(reply, await auth.signIn(requestInfo(request), email, password));
      return reply.status(204).send(null);
    },
  );

  api.get(
    '/invitations/:token',
    {
      config: { access: 'public', rateLimit: { max: 30, timeWindow: '5 minutes' } },
      schema: {
        tags: ['Invitations'],
        params: tokenParams,
        response: { 200: invitationPreviewSchema },
      },
    },
    (request) => previewInvitation(db, request.params.token),
  );

  api.post(
    '/invitations/:token/register',
    {
      config: strict,
      schema: {
        tags: ['Invitations'],
        summary: 'Accept an invitation by creating an account',
        params: tokenParams,
        body: newAccountSchema,
        response: { 201: z.object({ householdId: z.string() }) },
      },
    },
    async (request, reply) => {
      const { email, password } = request.body;
      const householdId = await acceptWithNewAccount(db, auth, request.params.token, request.body);
      setCookies(reply, await auth.signIn(requestInfo(request), email, password));
      return reply.status(201).send({ householdId });
    },
  );

  api.post(
    '/invitations/:token/accept',
    {
      config: { access: 'user', rateLimit: STRICT_LIMIT },
      schema: {
        tags: ['Invitations'],
        summary: 'Accept an invitation with the account you are signed in to',
        params: tokenParams,
        response: { 200: z.object({ householdId: z.string() }) },
      },
    },
    (request) => ({
      householdId: acceptAsUser(db, request.params.token, currentSession(request).user),
    }),
  );

  api.get(
    '/password-resets/:token',
    {
      config: { access: 'public', rateLimit: { max: 30, timeWindow: '5 minutes' } },
      schema: {
        tags: ['Account'],
        params: tokenParams,
        response: { 200: z.object({ email: z.string() }) },
      },
    },
    (request) => previewReset(db, request.params.token),
  );

  api.post(
    '/password-resets/:token',
    {
      config: strict,
      schema: {
        tags: ['Account'],
        summary: 'Choose a new password with a one-time link',
        params: tokenParams,
        body: z.object({ password: passwordSchema }),
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      await useResetLink(db, auth, request.params.token, request.body.password);
      return reply.status(204).send(null);
    },
  );
}
