import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const root = resolve(import.meta.dirname, '../..');

const flag = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const envSchema = z.object({
  DATA_DIR: z.string().min(1).default(join(root, 'data')),
  BACKUP_DIR: z.string().min(1).optional(),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65535).default(8080),
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  TRUST_PROXY: z.string().default('false'),
  TZ: z.string().default('UTC'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  BACKUP_ENABLED: flag.default(true),
  BACKUP_TIME: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a 24-hour time such as 03:00')
    .default('03:00'),
  UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(10_000).default(100),
  BACKUP_KEEP: z.coerce.number().int().min(1).max(365).default(7),
});

export interface Config {
  version: string;
  host: string;
  port: number;
  publicUrl: string | null;
  /** False, true for one proxy on the home network, or a list of proxy addresses. */
  trustProxy: boolean | string;
  timeZone: string;
  logLevel: string;
  secret: string;
  /** The largest photo or document, in bytes. */
  uploadLimit: number;
  backup: { enabled: boolean; time: string; keep: number };
  paths: {
    data: string;
    database: string;
    files: string;
    secret: string;
    backups: string;
    restoreRequest: string;
    migrations: string;
    web: string;
  };
}

/** A blank value in a Compose file or template means "not set". */
function withoutBlanks(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ''));
}

function parseTrustProxy(value: string): boolean | string {
  if (/^(true|1|yes)$/i.test(value)) return true;
  if (/^(false|0|no)$/i.test(value)) return false;
  return value;
}

/** Signs session cookies. Created on first start and kept with the data. */
function loadSecret(file: string): string {
  try {
    // "wx" creates the file or fails, so a second program starting now cannot replace the key.
    writeFileSync(file, randomBytes(48).toString('base64url'), { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const secret = readFileSync(file, 'utf8').trim();
  // A power cut can leave the file empty, and cookies signed with an empty key could be forged.
  if (secret.length < 32) {
    throw new Error(`${file} is damaged. Delete it and start again. Everybody signs in again.`);
  }
  return secret;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(withoutBlanks(env));
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Some settings are not valid:\n${problems.join('\n')}`);
  }
  const e = parsed.data;
  const data = resolve(e.DATA_DIR);
  const paths = {
    data,
    database: join(data, 'thiccassets.sqlite'),
    files: join(data, 'files'),
    secret: join(data, 'secret.key'),
    backups: resolve(e.BACKUP_DIR ?? join(data, 'backups')),
    restoreRequest: join(data, 'restore-request.json'),
    migrations: join(root, 'migrations'),
    web: join(root, 'dist/web'),
  };
  for (const dir of [paths.data, paths.files, paths.backups]) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch (cause) {
      throw new Error(`Cannot create ${dir}. Check who owns the folder.`, { cause });
    }
  }
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  return {
    version: pkg.version,
    host: e.HOST,
    port: e.PORT,
    publicUrl: e.PUBLIC_URL ? new URL(e.PUBLIC_URL).origin : null,
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    timeZone: e.TZ,
    logLevel: e.LOG_LEVEL,
    secret: loadSecret(paths.secret),
    uploadLimit: e.UPLOAD_MAX_MB * 1024 * 1024,
    backup: { enabled: e.BACKUP_ENABLED, time: e.BACKUP_TIME, keep: e.BACKUP_KEEP },
    paths,
  };
}
