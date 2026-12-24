import { existsSync } from 'node:fs';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { ErrorCode } from '../../shared/schemas.ts';
import type { Auth } from '../auth/auth.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { AppError } from '../errors.ts';
import type { Logger } from '../logger.ts';
import { currentSession, registerAccessControl, requestInfo } from './access.ts';
import { isNearestProxy } from './proxy.ts';
import { accountRoutes } from './routes/account.ts';
import { adminRoutes } from './routes/admin.ts';
import { assetRoutes } from './routes/assets.ts';
import { fieldRoutes } from './routes/fields.ts';
import { fileRoutes } from './routes/files.ts';
import { householdRoutes } from './routes/households.ts';
import { insuranceRoutes } from './routes/insurance.ts';
import { locationRoutes } from './routes/locations.ts';
import { publicRoutes } from './routes/public.ts';
import { sharingRoutes } from './routes/sharing.ts';
import { viewRoutes } from './routes/views.ts';

export interface AppDeps {
  config: Config;
  db: Db;
  auth: Auth;
  log: Logger;
  instanceId: string;
  restart: () => void;
}

export type App = ReturnType<typeof createServer>;

function createServer({ config, log }: AppDeps) {
  return Fastify({
    loggerInstance: log,
    trustProxy: config.trustProxy === true ? isNearestProxy : config.trustProxy,
    bodyLimit: 1024 * 1024,
    routerOptions: { ignoreTrailingSlash: true },
  })
    .setValidatorCompiler(validatorCompiler)
    .setSerializerCompiler(serializerCompiler)
    .withTypeProvider<ZodTypeProvider>();
}

function errorBody(code: ErrorCode, message: string, fields?: Record<string, string>) {
  return { error: { code, message, ...(fields && { fields }) } };
}

function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send(errorBody(error.code, error.message, error.fields));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields = Object.fromEntries(
        error.validation.map((v) => [
          v.instancePath.slice(1).replaceAll('/', '.'),
          v.message ?? 'Not valid',
        ]),
      );
      return reply
        .status(400)
        .send(errorBody('validation', 'Some of the details are not valid.', fields));
    }
    const status = error.statusCode ?? 500;
    if (status === 429) {
      const message = 'Too many attempts. Wait a few minutes and try again.';
      return reply.status(429).send(errorBody('rate_limited', message));
    }
    if (status < 500) return reply.status(status).send(errorBody('validation', error.message));
    request.log.error({ err: error }, 'A request failed unexpectedly');
    return reply
      .status(500)
      .send(errorBody('internal', 'Something went wrong on the server. The log has the details.'));
  });
}

export async function buildApp(deps: AppDeps): Promise<App> {
  const { config, db, auth } = deps;
  const app = createServer(deps);
  registerErrorHandling(app);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // Menus and dialogs position themselves with inline styles.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        // Would break every page for people who use the app over plain HTTP at home.
        upgradeInsecureRequests: null,
      },
    },
    // The reverse proxy owns HTTPS, so it decides whether browsers must insist on it.
    strictTransportSecurity: false,
    // Browsers ignore these over plain HTTP and warn about it on every page.
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
    referrerPolicy: { policy: 'same-origin' },
  });
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'ThiccASSets API',
        description: 'The same API the ThiccASSets interface uses.',
        version: config.version,
        license: { name: 'AGPL-3.0-or-later', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
      },
    },
    transform: (input) => {
      const { schema, url } = jsonSchemaTransform(input);
      const access = input.route.config?.access;
      return { url, schema: access ? { ...schema, 'x-access': access } : schema };
    },
  });
  await app.register(swaggerUi, {
    routePrefix: '/api/docs',
    uiHooks: {
      onRequest: async (request) => {
        const { active } = await auth.getSession(requestInfo(request));
        request.active = active;
        currentSession(request);
      },
    },
  });

  registerAccessControl(app, { db, auth, publicUrl: config.publicUrl });

  app.get('/healthz', { logLevel: 'silent', schema: { hide: true } }, () => {
    db.$client.prepare('select 1').get();
    return { status: 'ok' };
  });

  await app.register(
    async (api) => {
      api.addHook('onSend', async (_request, reply) => {
        if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
      });
      const typed = api.withTypeProvider<ZodTypeProvider>();
      publicRoutes(typed, deps);
      accountRoutes(typed, deps);
      householdRoutes(typed, deps);
      locationRoutes(typed, deps);
      assetRoutes(typed, deps);
      fileRoutes(typed, deps);
      insuranceRoutes(typed, deps);
      sharingRoutes(typed, deps);
      viewRoutes(typed, deps);
      fieldRoutes(typed, deps);
      adminRoutes(typed, deps);
    },
    { prefix: '/api/v1' },
  );

  const hasWeb = existsSync(config.paths.web);
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: config.paths.web,
      wildcard: false,
      setHeaders(reply, path) {
        const hashed = path.includes('/assets/');
        reply.header(
          'cache-control',
          hashed ? 'public, max-age=31536000, immutable' : 'public, no-cache',
        );
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !request.url.startsWith('/api/');
    // Page addresses such as /people belong to the interface, which works out what to show.
    if (hasWeb && isPage && !/\.\w+$/.test(request.url.split('?')[0] ?? '')) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    }
    return reply.status(404).send(errorBody('not_found', 'There is nothing at this address.'));
  });

  await app.ready();
  return app;
}
