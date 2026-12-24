import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type Capability, type Role, roleCan } from '../../shared/access.ts';
import type { ActiveSession, Auth, RequestInfo } from '../auth/auth.ts';
import type { Db } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { getRole } from '../services/households.ts';
import type { Viewer } from '../services/visibility.ts';

/**
 * Who may use a route. Every API route must declare one, or the app refuses to start:
 *   'public'                 anybody
 *   'user'                   anybody signed in
 *   'system-admin'           whoever looks after the installation
 *   { household: '…' }       a member of the household in the path, whose role allows this
 */
export type Access = 'public' | 'user' | 'system-admin' | { household: Capability };

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
  }
  interface FastifyRequest {
    active: ActiveSession | null;
    /** Set once a household route has been allowed. */
    membership: { householdId: string; role: Role } | null;
  }
}

export function requestInfo(request: FastifyRequest): RequestInfo {
  return { headers: request.headers, ip: request.ip, secure: request.protocol === 'https' };
}

export function setCookies(reply: FastifyReply, cookies: string[]): void {
  for (const cookie of cookies) reply.header('set-cookie', cookie);
}

/** For routes that need a signed-in user, where the check below has already run. */
export function currentSession(request: FastifyRequest): ActiveSession {
  if (!request.active) throw new AppError('unauthenticated', 'Please sign in.');
  return request.active;
}

export function currentHousehold(request: FastifyRequest): { householdId: string; role: Role } {
  if (!request.membership) throw notFound('That household');
  return request.membership;
}

/** For everything that reads or counts assets, because some are private. */
export const currentViewer = (request: FastifyRequest): Viewer => ({
  householdId: currentHousehold(request).householdId,
  userId: currentSession(request).user.id,
});

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses changes sent by another website using the visitor's cookies. The page's origin must
 * match the address the app was opened at, or the configured public address.
 */
function assertSameOrigin(request: FastifyRequest, publicUrl: string | null): void {
  if (SAFE_METHODS.has(request.method)) return;
  const { origin } = request.headers;
  if (origin === undefined) {
    // Browsers always send one of these with a change. Without either, it is not a browser.
    const site = request.headers['sec-fetch-site'];
    if (site === undefined || site === 'same-origin') return;
  } else if (URL.canParse(origin)) {
    const url = new URL(origin);
    if (url.host === request.host || url.origin === publicUrl) return;
  }
  throw new AppError('bad_origin', 'This request came from another website.');
}

export function registerAccessControl(
  app: FastifyInstance,
  deps: { db: Db; auth: Auth; publicUrl: string | null },
): void {
  app.decorateRequest('active', null);
  app.decorateRequest('membership', null);

  app.addHook('onRoute', (route) => {
    if (route.url.startsWith('/api/v1/') && !route.config?.access) {
      throw new Error(`${String(route.method)} ${route.url} does not say who may use it`);
    }
    if (typeof route.config?.access === 'object' && !route.url.includes('/:householdId')) {
      throw new Error(`${route.url} checks a household role but has no household in its path`);
    }
  });

  // Runs before the body is read, so nobody can probe validation without access.
  app.addHook('onRequest', async (request, reply) => {
    const { access } = request.routeOptions.config;
    if (!access) return;
    assertSameOrigin(request, deps.publicUrl);

    const { active, cookies } = await deps.auth.getSession(requestInfo(request));
    request.active = active;
    setCookies(reply, cookies);
    if (access === 'public') return;
    const { user } = currentSession(request);
    if (access === 'user') return;

    if (access === 'system-admin') {
      if (!user.isSystemAdmin) {
        throw new AppError('forbidden', 'Only a system administrator can do this.');
      }
      return;
    }

    const { householdId } = request.params as { householdId: string };
    const role = getRole(deps.db, householdId, user.id);
    // The same answer as a household that does not exist, so nobody learns which ones do.
    if (!role) throw notFound('That household');
    if (!roleCan(role, access.household)) {
      throw new AppError('forbidden', 'Your role in this household does not allow that.');
    }
    request.membership = { householdId, role };
  });
}
