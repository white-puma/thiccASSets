import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import Database from 'better-sqlite3';
import * as tar from 'tar';
import { z } from 'zod';
import { BACKUP_KINDS, type Backup, type BackupKind } from '../../shared/schemas.ts';
import type { Config } from '../config.ts';
import { loadMigrations, pendingMigrations } from '../db/migrate.ts';
import { AppError } from '../errors.ts';

/*
 * A backup is one .tar.gz file holding:
 *   manifest.json      what made it, when, and the database's checksum
 *   database.sqlite    a consistent copy, taken while the app keeps running
 *   secret.key         the key that signs sessions
 *   files/             everything people uploaded
 *
 * It holds every household's data and password hashes, so it is a system file. Downloading one
 * takes a server administrator and their password.
 */
const FORMAT = 1;
const NAME = /^thiccassets-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3})Z-([a-z-]+)\.tar\.gz$/;
const ALLOWED_ENTRY = /^(manifest\.json|database\.sqlite|secret\.key|files(\/.*)?)$/;

const manifestSchema = z.object({
  format: z.literal(FORMAT),
  application: z.literal('ThiccASSets'),
  version: z.string(),
  kind: z.enum(BACKUP_KINDS),
  createdAt: z.string(),
  databaseSha256: z.string(),
});
export type Manifest = z.infer<typeof manifestSchema>;

/** How many of each automatic kind to keep. What people make or upload is never removed. */
function keepCount(kind: BackupKind, config: Config): number {
  if (kind === 'scheduled') return config.backup.keep;
  return kind === 'manual' || kind === 'uploaded' ? Number.POSITIVE_INFINITY : 3;
}

const fileName = (createdAt: string, kind: BackupKind) =>
  `thiccassets-${createdAt.slice(0, -1).replaceAll(/[:.]/g, '-')}Z-${kind}.tar.gz`;

function parseName(name: string): { kind: BackupKind; createdAt: string } | null {
  const match = NAME.exec(name);
  const [, stamp, kind] = match ?? [];
  if (!stamp || !BACKUP_KINDS.includes(kind as BackupKind)) return null;
  const [date, time = ''] = stamp.split('T');
  const [h, m, s, ms] = time.split('-');
  return { kind: kind as BackupKind, createdAt: `${date}T${h}:${m}:${s}.${ms}Z` };
}

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

function assertHealthy(file: string): void {
  const copy = new Database(file, { readonly: true });
  try {
    const result = copy.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new Error(`The database copy is damaged: ${String(result)}`);
  } finally {
    copy.close();
  }
}

export async function listBackups(config: Config): Promise<Backup[]> {
  const names = await readdir(config.paths.backups);
  const backups: Backup[] = [];
  for (const name of names) {
    const parsed = parseName(name);
    if (!parsed) continue;
    const { size } = await stat(join(config.paths.backups, name));
    backups.push({ name, ...parsed, sizeBytes: size });
  }
  return backups.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Only names that are really in the backup folder are accepted, so a path cannot get through. */
export async function findBackup(config: Config, name: string): Promise<Backup> {
  const backup = (await listBackups(config)).find((b) => b.name === name);
  if (!backup) throw new AppError('not_found', 'That backup was not found.');
  return backup;
}

export async function createBackup(
  config: Config,
  sqlite: Database.Database,
  kind: BackupKind,
  /** A backup that is about to be restored, and so must not be cleaned up now. */
  keep?: string,
): Promise<Backup> {
  const { backups, files, secret } = config.paths;
  const createdAt = new Date().toISOString();
  const name = fileName(createdAt, kind);
  const work = await mkdtemp(join(backups, '.tmp-'));
  try {
    const database = join(work, 'database.sqlite');
    await sqlite.backup(database);
    assertHealthy(database);
    await copyFile(secret, join(work, 'secret.key'));
    // A link avoids copying every photo twice: tar reads through it (see `follow`).
    await symlink(files, join(work, 'files'));
    const manifest: Manifest = {
      format: FORMAT,
      application: 'ThiccASSets',
      version: config.version,
      kind,
      createdAt,
      databaseSha256: await sha256(database),
    };
    await writeFile(join(work, 'manifest.json'), JSON.stringify(manifest, null, 2));
    const archive = join(work, name);
    await tar.create({ gzip: true, cwd: work, file: archive, portable: true, follow: true }, [
      'manifest.json',
      'database.sqlite',
      'secret.key',
      'files',
    ]);
    await chmod(archive, 0o600);
    // Renaming last means a half-written backup never looks like a finished one.
    await rename(archive, join(backups, name));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  await pruneBackups(config, keep);
  return findBackup(config, name);
}

async function pruneBackups(config: Config, keep?: string): Promise<void> {
  const all = await listBackups(config);
  for (const kind of BACKUP_KINDS) {
    const old = all.filter((b) => b.kind === kind).slice(keepCount(kind, config));
    for (const { name } of old) {
      if (name !== keep) await rm(join(config.paths.backups, name), { force: true });
    }
  }
}

export async function deleteBackup(config: Config, name: string): Promise<void> {
  const backup = await findBackup(config, name);
  await rm(join(config.paths.backups, backup.name));
}

export async function openBackup(config: Config, name: string) {
  const { sizeBytes } = await findBackup(config, name);
  return { sizeBytes, stream: createReadStream(join(config.paths.backups, name)) };
}

const invalid = (message: string, cause?: unknown) =>
  Object.assign(new AppError('backup_invalid', message), { cause });
const noSpace = (cause?: unknown) =>
  Object.assign(new AppError('no_space', 'The server has too little free space.'), { cause });
const isDiskFull = (error: unknown) =>
  ['ENOSPC', 'EDQUOT'].includes((error as NodeJS.ErrnoException).code ?? '');

/** Unpacks a backup into `into` and proves it can be used, without touching live data. */
async function unpack(config: Config, file: string, into: string): Promise<Manifest> {
  await mkdir(into, { recursive: true });
  try {
    await tar.extract({
      file,
      cwd: into,
      strict: true,
      filter: (path, entry) => {
        const clean = path.replace(/\/$/, '');
        const type = 'type' in entry ? entry.type : 'File';
        const plain = type === 'File' || type === 'OldFile' || type === 'Directory';
        return plain && ALLOWED_ENTRY.test(clean) && !clean.split('/').includes('..');
      },
    });
  } catch (cause) {
    if (isDiskFull(cause)) throw noSpace(cause);
    throw invalid('This backup file is damaged and cannot be opened.', cause);
  }

  const database = join(into, 'database.sqlite');
  let manifest: Manifest;
  try {
    manifest = manifestSchema.parse(
      JSON.parse(await readFile(join(into, 'manifest.json'), 'utf8')),
    );
    if ((await sha256(database)) !== manifest.databaseSha256) throw new Error('Checksum differs');
    assertHealthy(database);
    await stat(join(into, 'secret.key'));
  } catch (cause) {
    throw invalid('This backup is incomplete or was changed after it was made.', cause);
  }

  const copy = new Database(database, { readonly: true });
  try {
    pendingMigrations(copy, loadMigrations(config.paths.migrations));
  } catch (cause) {
    throw invalid(
      `This backup was made by version ${manifest.version}, which is newer than this one. Update ThiccASSets first.`,
      cause,
    );
  } finally {
    copy.close();
  }
  return manifest;
}

/** Room for new backups, in bytes. */
export async function freeSpace(config: Config): Promise<number> {
  const { bavail, bsize } = await statfs(config.paths.backups);
  return bavail * bsize;
}

/**
 * Takes in a backup file from another device. It joins the list only once it has proved to be
 * complete. What it is called does not matter: its own manifest says when it was made.
 */
export async function receiveBackup(
  config: Config,
  body: Readable,
  expectedBytes: number,
): Promise<Backup> {
  const { backups, data } = config.paths;
  if (expectedBytes > (await freeSpace(config))) throw noSpace();
  const work = await mkdtemp(join(backups, '.tmp-'));
  const check = await mkdtemp(join(data, '.check-'));
  try {
    const file = join(work, 'upload.tar.gz');
    try {
      await pipeline(body, createWriteStream(file, { mode: 0o600 }));
    } catch (error) {
      if (isDiskFull(error)) throw noSpace(error);
      throw error;
    }
    const manifest = await unpack(config, file, check);
    const made = new Date(manifest.createdAt);
    if (Number.isNaN(made.getTime())) throw invalid('This backup does not say when it was made.');
    const name = fileName(made.toISOString(), 'uploaded');
    await rename(file, join(backups, name));
    return findBackup(config, name);
  } finally {
    await rm(work, { recursive: true, force: true });
    await rm(check, { recursive: true, force: true });
  }
}

const restoreRequestSchema = z.object({
  name: z.string().regex(NAME),
  requestedBy: z.string(),
});
export type RestoreRequest = z.infer<typeof restoreRequestSchema>;

/**
 * Checks a backup and leaves a note asking for it to be restored. The restore itself happens at
 * the next start, before anything opens the database.
 */
export async function requestRestore(config: Config, request: RestoreRequest): Promise<Manifest> {
  const { name } = await findBackup(config, request.name);
  const work = await mkdtemp(join(config.paths.data, '.check-'));
  try {
    const manifest = await unpack(config, join(config.paths.backups, name), work);
    const note: RestoreRequest = { name, requestedBy: request.requestedBy };
    await writeFile(config.paths.restoreRequest, JSON.stringify(note), { mode: 0o600 });
    return manifest;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function readRestoreRequest(config: Config): Promise<RestoreRequest | null> {
  try {
    const note = JSON.parse(await readFile(config.paths.restoreRequest, 'utf8'));
    return restoreRequestSchema.parse(note);
  } catch {
    return null;
  }
}

/**
 * Replaces the live data with a backup. The database must be closed. The data being replaced is
 * moved aside first and put back if anything goes wrong.
 */
export async function applyRestore(config: Config, request: RestoreRequest): Promise<Manifest> {
  const { data, database, files, secret, restoreRequest } = config.paths;
  // One attempt only: a backup that fails must not stop every later start.
  await rm(restoreRequest, { force: true });
  await findBackup(config, request.name);

  const work = await mkdtemp(join(data, '.restore-'));
  const incoming = join(work, 'new');
  const outgoing = join(work, 'old');
  await mkdir(outgoing);
  const swaps = [
    { live: database, from: join(incoming, 'database.sqlite'), aside: join(outgoing, 'db') },
    { live: files, from: join(incoming, 'files'), aside: join(outgoing, 'files') },
    { live: secret, from: join(incoming, 'secret.key'), aside: join(outgoing, 'secret') },
  ];
  const done: typeof swaps = [];
  try {
    const file = join(config.paths.backups, request.name);
    const manifest = await unpack(config, file, incoming);
    await mkdir(join(incoming, 'files'), { recursive: true });
    // Left behind, these would be replayed into the restored database and corrupt it.
    for (const suffix of ['-wal', '-shm']) await rm(database + suffix, { force: true });
    for (const swap of swaps) {
      await rename(swap.live, swap.aside);
      done.push(swap);
      await rename(swap.from, swap.live);
    }
    return manifest;
  } catch (error) {
    for (const { live, aside } of done.toReversed()) {
      await rm(live, { recursive: true, force: true });
      await rename(aside, live);
    }
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
