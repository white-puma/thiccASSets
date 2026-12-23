import type {
  FastifyBaseLogger,
  FastifyInstance,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

export type Api = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  FastifyBaseLogger,
  ZodTypeProvider
>;

export const idParam = z.string().min(1).max(64);
export const tokenParams = z.object({ token: z.string().min(20).max(100) });
export const noContent = z.null().describe('Done');

/** For routes that check a password or a secret link: slows down guessing. */
export const STRICT_LIMIT = { max: 10, timeWindow: '5 minutes' } as const;

/** Where everything of one household lives. */
export const HOUSEHOLD = '/households/:householdId';
export const householdParams = z.object({ householdId: idParam });
