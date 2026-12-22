import type { FastifyBaseLogger } from 'fastify';
import { type DestinationStream, type LoggerOptions, pino } from 'pino';

export type Logger = FastifyBaseLogger;

export function createLogger(level: string, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
    // One-time links carry a secret in their path, so it must not reach the log.
    serializers: {
      req: (req: { method: string; url: string }) => ({
        method: req.method,
        url: req.url.replace(
          /(\/(?:invitations|password-resets|backup-downloads)\/)[^/?]+/,
          '$1[secret]',
        ),
      }),
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
