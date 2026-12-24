import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  and,
  asc,
  count,
  eq,
  getTableColumns,
  inArray,
  isNull,
  max,
  min,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { AssetFile, FileKind, FileSize } from '../../shared/schemas.ts';
import type { Config } from '../config.ts';
import type { Db, Tx } from '../db/client.ts';
import { newId } from '../db/id.ts';
import { asset, assetFile, household } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { freeSpace, holdingFiles, isDiskFull, noSpace } from '../files/disk.ts';
import { detectType, isPictureType, makePictures } from '../files/pictures.ts';
import { type Actor, recordAudit } from './audit.ts';
import { type Viewer, viewing, visibleTo } from './visibility.ts';

type Row = typeof assetFile.$inferSelect;

const toFile = (row: Row): AssetFile => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  mediaType: row.mediaType,
  sizeBytes: row.sizeBytes,
  isPicture: row.isPicture,
  createdAt: row.createdAt.toISOString(),
});

// Photos before papers, and photos in the order somebody chose.
const inOrder = [
  sql`${assetFile.kind} <> 'photo'`,
  asc(assetFile.position),
  asc(assetFile.id),
] as const;

export function filesOf(db: Tx, assetId: string): AssetFile[] {
  return db
    .select()
    .from(assetFile)
    .where(eq(assetFile.assetId, assetId))
    .orderBy(...inOrder)
    .all()
    .map(toFile);
}

/** The photo that stands for each of these assets. */
export function photosOf(db: Tx, assetIds: string[]): Map<string, string> {
  const rows = db
    .select({ id: assetFile.id, assetId: assetFile.assetId })
    .from(assetFile)
    .where(and(inArray(assetFile.assetId, assetIds), eq(assetFile.kind, 'photo')))
    .orderBy(...inOrder)
    .all();
  const first = new Map<string, string>();
  for (const row of rows) if (!first.has(row.assetId)) first.set(row.assetId, row.id);
  return first;
}

/** The asset has to be there, and not in the trash. */
function parentOf(tx: Tx, viewer: Viewer, assetId: string) {
  const row = tx
    .select({ id: asset.id, name: asset.name, privateTo: asset.privateTo })
    .from(asset)
    .where(and(visibleTo(viewer), eq(asset.id, assetId), isNull(asset.deletedAt)))
    .get();
  if (!row) throw notFound('That asset');
  return { type: 'asset', ...row };
}

function getFile(tx: Tx, assetId: string, fileId: string): Row {
  const row = tx
    .select()
    .from(assetFile)
    .where(and(eq(assetFile.assetId, assetId), eq(assetFile.id, fileId)))
    .get();
  if (!row) throw notFound('That file');
  return row;
}

const notAPicture = () => new AppError('not_a_picture', 'This file is not a picture.');

const folderOf = (config: Config, fileId: string) => join(config.paths.files, fileId);
/** Written out, so that no part of a path is ever what somebody sent. */
const PART: Record<FileSize, string> = { thumb: 'thumb', view: 'view', full: 'full' };
const UPLOAD = '.upload-';

/** Writes what arrives to the disk, and stops as soon as it is more than allowed. */
async function receive(body: Readable, path: string, limit: number): Promise<void> {
  let size = 0;
  const counted = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      done(size > limit ? tooLarge(limit) : null, chunk);
    },
  });
  await pipeline(body, counted, createWriteStream(path, { mode: 0o600 }));
}
const tooLarge = (limit: number) =>
  new AppError('file_too_large', `A file can be up to ${Math.round(limit / 1024 / 1024)} MB.`);

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png' };
/** A photo that arrives as HEIC is kept as JPEG, so its name has to say that. */
const named = (name: string, mediaType: string) =>
  `${name.replace(/\.[a-z0-9]{2,5}$/i, '')}.${EXTENSION[mediaType]}`;

export async function addFile(
  { config, db }: { config: Config; db: Db },
  actor: Actor,
  householdId: string,
  assetId: string,
  { kind, name }: { kind: FileKind; name: string },
  body: Readable,
  expectedBytes: number,
): Promise<AssetFile> {
  const viewer = viewing(householdId, actor);
  parentOf(db, viewer, assetId);
  if (expectedBytes > config.uploadLimit) throw tooLarge(config.uploadLimit);
  if (expectedBytes * 2 > (await freeSpace(config.paths.files))) throw noSpace();

  const id = newId();
  const folder = folderOf(config, id);
  const work = await mkdtemp(join(config.paths.data, UPLOAD));
  try {
    const source = join(work, 'file');
    await receive(body, source, config.uploadLimit);
    const type = await detectType(source);
    const isPicture = isPictureType(type);
    if (kind === 'photo' && !isPicture) throw notAPicture();
    const made = join(work, 'made');
    await mkdir(made);
    const mediaType = isPicture ? await makePictures(source, type, made) : type;
    if (!isPicture) await rename(source, join(made, 'full'));

    let sizeBytes = 0;
    for (const file of await readdir(made)) sizeBytes += (await stat(join(made, file))).size;
    // Only finished files get here, and only the night's clean-up takes any away again.
    await rename(made, folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EXDEV') throw error;
      // Somebody keeps the files on a disk of their own.
      return cp(made, folder, { recursive: true });
    });
    return db.transaction((tx) => {
      // Asked again, because the asset may have gone to the trash while the file arrived.
      const target = parentOf(tx, viewer, assetId);
      const last = tx
        .select({ position: max(assetFile.position) })
        .from(assetFile)
        .where(eq(assetFile.assetId, assetId))
        .get();
      const row = tx
        .insert(assetFile)
        .values({
          id,
          householdId,
          assetId,
          kind,
          name: isPicture ? named(name, mediaType) : name,
          mediaType,
          sizeBytes,
          isPicture,
          position: (last?.position ?? 0) + 1,
        })
        .returning()
        .get();
      recordAudit(tx, {
        householdId,
        actor,
        action: 'asset.file_added',
        target,
        detail: { file: row.name, kind },
      });
      return toFile(row);
    });
  } catch (error) {
    if (isDiskFull(error)) throw noSpace(error);
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export function updateFile(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  fileId: string,
  input: { kind: FileKind; name: string },
): AssetFile {
  return db.transaction((tx) => {
    const target = parentOf(tx, viewing(householdId, actor), assetId);
    const old = getFile(tx, assetId, fileId);
    if (input.kind === 'photo' && !old.isPicture) throw notAPicture();
    const row = tx.update(assetFile).set(input).where(eq(assetFile.id, fileId)).returning().get();
    if (old.name !== row.name || old.kind !== row.kind) {
      recordAudit(tx, {
        householdId,
        actor,
        action: 'asset.file_changed',
        target,
        detail: { from: old.name, file: row.name, kind: row.kind },
      });
    }
    return toFile(row);
  });
}

/** Makes a photo the one that stands for its asset. */
export function putFirst(db: Db, viewer: Viewer, assetId: string, fileId: string): void {
  db.transaction((tx) => {
    parentOf(tx, viewer, assetId);
    if (getFile(tx, assetId, fileId).kind !== 'photo') throw notAPicture();
    const first = tx
      .select({ position: min(assetFile.position) })
      .from(assetFile)
      .where(eq(assetFile.assetId, assetId))
      .get();
    tx.update(assetFile)
      .set({ position: (first?.position ?? 0) - 1 })
      .where(eq(assetFile.id, fileId))
      .run();
  });
}

/** Nobody can open it from now on. The night's clean-up takes it off the disk. */
export function deleteFile(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  fileId: string,
): void {
  db.transaction((tx) => {
    const target = parentOf(tx, viewing(householdId, actor), assetId);
    const row = getFile(tx, assetId, fileId);
    tx.delete(assetFile).where(eq(assetFile.id, row.id)).run();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'asset.file_deleted',
      target,
      detail: { file: row.name, kind: row.kind },
    });
  });
}

/** `allowed` says which files of which assets, by a condition on both tables. */
export async function openFile(
  { config, db }: { config: Config; db: Db },
  allowed: SQL | undefined,
  fileId: string,
  size: FileSize,
) {
  const row = db
    .select({ ...getTableColumns(assetFile) })
    .from(assetFile)
    .innerJoin(asset, eq(asset.id, assetFile.assetId))
    .where(and(allowed, eq(assetFile.id, fileId)))
    .get();
  if (!row || (size !== 'full' && !row.isPicture)) throw notFound('That file');
  const path = join(folderOf(config, row.id), PART[size]);
  const found = await stat(path).catch(() => null);
  if (!found) throw notFound('That file');
  return {
    name: row.name,
    mediaType: size === 'full' ? row.mediaType : 'image/webp',
    sizeBytes: found.size,
    stream: createReadStream(path),
  };
}

/** How much the photos and documents of each household take, without saying what they are. */
export function filesByHousehold(db: Db) {
  return db
    .select({
      id: household.id,
      name: household.name,
      files: count(assetFile.id),
      sizeBytes: sql<number>`coalesce(sum(${assetFile.sizeBytes}), 0)`,
    })
    .from(household)
    .leftJoin(assetFile, eq(assetFile.householdId, household.id))
    .groupBy(household.id)
    .orderBy(household.name)
    .all();
}

const HOUR = 60 * 60 * 1000;

/**
 * Takes files off the disk that no asset has any more, and what is left of an upload when the
 * server stopped in the middle of it. This is the only place that does.
 */
export function removeLostFiles(from: { config: Config; db: Db }, now: Date): Promise<void> {
  return holdingFiles(() => removeFrom(from, now));
}

async function removeFrom({ config, db }: { config: Config; db: Db }, now: Date): Promise<void> {
  const known = new Set(
    db
      .select({ id: assetFile.id })
      .from(assetFile)
      .all()
      .map((f) => f.id),
  );
  const { data, files } = config.paths;
  const lost = [
    ...(await readdir(files)).filter((name) => !known.has(name)).map((name) => join(files, name)),
    ...(await readdir(data)).filter((name) => name.startsWith(UPLOAD)).map((n) => join(data, n)),
  ];
  for (const path of lost) {
    // Something this new can be an upload that is still going on.
    const { mtimeMs } = await stat(path);
    if (now.getTime() - mtimeMs > HOUR) await rm(path, { recursive: true, force: true });
  }
}
