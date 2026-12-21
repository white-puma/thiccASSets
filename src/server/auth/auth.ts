import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { eq } from 'drizzle-orm';
import { PASSWORD_MAX, PASSWORD_MIN } from '../../shared/schemas.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import * as schema from '../db/schema.ts';
import { AppError } from '../errors.ts';

const DAY = 60 * 60 * 24;
const CLIENT_IP_HEADER = 'x-thiccassets-client-ip';

function createBetterAuth(db: Db, config: Config, secure: boolean) {
  return betterAuth({
    appName: 'ThiccASSets',
    // Requests never reach Better Auth over HTTP: our own routes call it. This address is only
    // a label it needs, and it lets the app work on whatever address people open it at.
    baseURL: secure ? 'https://thiccassets.invalid' : 'http://thiccassets.invalid',
    secret: config.secret,
    database: drizzleAdapter(db, { provider: 'sqlite', schema }),
    telemetry: { enabled: false },
    // Our routes apply the limits, so there is one place to change them.
    rateLimit: { enabled: false },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    user: {
      additionalFields: {
        isSystemAdmin: { type: 'boolean', input: false, defaultValue: false },
        disabledAt: { type: 'date', input: false, required: false },
        theme: { type: 'string', input: false, defaultValue: 'system' },
      },
    },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    advanced: {
      cookiePrefix: 'thiccassets',
      useSecureCookies: secure,
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      database: { generateId: 'uuid' },
    },
    logger: { disabled: true },
  });
}

export interface RequestInfo {
  headers: Record<string, string | string[] | undefined>;
  ip: string;
  secure: boolean;
}

export type SessionUser = Pick<
  typeof schema.user.$inferSelect,
  'id' | 'name' | 'email' | 'isSystemAdmin' | 'theme'
>;
export interface ActiveSession {
  sessionId: string;
  user: SessionUser;
}

/**
 * Everything the app needs from Better Auth. A home server is often opened over plain HTTP at
 * home and over HTTPS from outside, so cookies are marked secure for each request, not globally.
 */
export function createAuth(db: Db, config: Config) {
  const plain = createBetterAuth(db, config, false);
  const secure = createBetterAuth(db, config, true);
  const pick = (req: RequestInfo) => (req.secure ? secure : plain);

  function toHeaders(req: RequestInfo): Headers {
    const headers = new Headers();
    for (const key of ['cookie', 'user-agent'] as const) {
      const value = req.headers[key];
      if (typeof value === 'string') headers.set(key, value);
    }
    headers.set(CLIENT_IP_HEADER, req.ip);
    return headers;
  }

  return {
    async hashPassword(password: string): Promise<string> {
      return (await plain.$context).password.hash(password);
    },

    async checkPassword(userId: string, password: string): Promise<boolean> {
      const row = db
        .select({ hash: schema.account.password })
        .from(schema.account)
        .where(eq(schema.account.userId, userId))
        .get();
      if (!row?.hash) return false;
      return (await plain.$context).password.verify({ hash: row.hash, password });
    },

    /** Returns the cookies to set. Every failure looks the same, so nobody can probe emails. */
    async signIn(req: RequestInfo, email: string, password: string): Promise<string[]> {
      const response = await pick(req)
        .api.signInEmail({
          body: { email, password },
          headers: toHeaders(req),
          asResponse: true,
        })
        .catch(() => null);
      const failed = new AppError('invalid_credentials', 'That email and password do not match.');
      if (!response?.ok) throw failed;
      const { user: signedIn } = (await response.json()) as { user: { id: string } };
      const row = db
        .select({ disabledAt: schema.user.disabledAt })
        .from(schema.user)
        .where(eq(schema.user.id, signedIn.id))
        .get();
      if (!row || row.disabledAt) {
        db.delete(schema.session).where(eq(schema.session.userId, signedIn.id)).run();
        throw failed;
      }
      return response.headers.getSetCookie();
    },

    async signOut(req: RequestInfo): Promise<string[]> {
      const response = await pick(req).api.signOut({ headers: toHeaders(req), asResponse: true });
      return response.headers.getSetCookie();
    },

    async getSession(
      req: RequestInfo,
    ): Promise<{ active: ActiveSession | null; cookies: string[] }> {
      const { headers, response } = await pick(req).api.getSession({
        headers: toHeaders(req),
        returnHeaders: true,
      });
      if (!response || response.user.disabledAt) return { active: null, cookies: [] };
      const { user, session } = response;
      return {
        active: {
          sessionId: session.id,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            isSystemAdmin: user.isSystemAdmin === true,
            theme: user.theme as SessionUser['theme'],
          },
        },
        cookies: headers.getSetCookie(),
      };
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
