import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { expect, test } from 'vitest';
import { removeLostFiles } from '../src/server/services/files.ts';
import type { Asset, AssetFile } from '../src/shared/schemas.ts';
import { type Client, TestServer } from './helpers.ts';

/** A photo taken with the camera on its side, with a position in it like a phone would add. */
const phonePhoto = (width = 1200, height = 900) =>
  sharp({ create: { width, height, channels: 3, background: '#c33' } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'Secret camera' },
      IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '33/1 51/1 0/1' },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();

async function withDrill(env: Record<string, string> = {}) {
  const server = await TestServer.start(env);
  const { admin, householdId } = await server.setUp();
  const base = `/households/${householdId}`;
  const { id } = (await admin.post(`${base}/assets`, { name: 'Drill' })).body;
  const path = `${base}/assets/${id}`;
  const upload = (body: Buffer, name: string, kind = 'photo', client: Client = admin) =>
    client.call('POST', `${path}/files?kind=${kind}&name=${encodeURIComponent(name)}`, {
      body,
      headers: { 'content-type': 'application/octet-stream' },
    });
  const add = async (...args: Parameters<typeof upload>): Promise<AssetFile> => {
    const { status, body } = await upload(...args);
    expect(status, JSON.stringify(body)).toBe(201);
    return body;
  };
  const files = async (): Promise<AssetFile[]> => (await admin.get(path)).body.files;
  return { server, admin, householdId, base, id, path, upload, add, files };
}

test('a photo is turned upright, made smaller and stripped of where it was taken', async () => {
  const { admin, base, add } = await withDrill();
  const original = await phonePhoto(5000, 2000);
  expect(original.includes('Secret camera')).toBe(true);
  const photo = await add(original, 'IMG_0001.jpeg');
  expect(photo).toMatchObject({ kind: 'photo', name: 'IMG_0001.jpg', isPicture: true });

  const sizes = { full: [1638, 4096], view: [640, 1600], thumb: [320, 320] };
  for (const [size, [width, height]] of Object.entries(sizes)) {
    const { status, headers, file } = await admin.get(`${base}/files/${photo.id}/${size}`);
    expect(status).toBe(200);
    expect(headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(headers['content-type']).toBe(size === 'full' ? 'image/jpeg' : 'image/webp');
    const details = await sharp(file).metadata();
    expect([details.width, details.height], size).toEqual([width, height]);
    expect(details.exif).toBeUndefined();
    expect(file.includes('Secret camera')).toBe(false);
  }
  const saved = await admin.get(`${base}/files/${photo.id}/full?download=true`);
  expect(saved.headers['content-disposition']).toBe("attachment; filename*=UTF-8''IMG_0001.jpg");
});

test('an iPhone photo becomes one that every browser can show', async () => {
  const { admin, base, add } = await withDrill();
  const photo = await add(readFileSync('test/fixtures/photo.heic'), 'IMG_0002.HEIC');
  expect(photo).toMatchObject({ name: 'IMG_0002.jpg', mediaType: 'image/jpeg' });
  const { file } = await admin.get(`${base}/files/${photo.id}/full`);
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([96, 64]);
  // Red on the left and green on the right, as it was drawn.
  const at = (x: number) => [...data.subarray((32 * 96 + x) * 3, (32 * 96 + x) * 3 + 3)];
  expect(at(10)[0]).toBeGreaterThan(at(10)[1] ?? 0);
  expect(at(85)[1]).toBeGreaterThan(at(85)[0] ?? 0);
});

test('what a file is comes from its content, never from its name', async () => {
  const { server, admin, base, upload, add } = await withDrill();
  const page = Buffer.from('<html><script>alert(1)</script></html>');
  expect((await upload(page, 'photo.jpg')).body.error.code).toBe('not_a_picture');
  const damaged = (await phonePhoto()).subarray(0, 600);
  expect((await upload(damaged, 'damaged.jpg')).body.error.code).toBe('not_a_picture');
  // Nothing is left behind.
  expect(readdirSync(server.config.paths.files)).toEqual([]);
  expect(readdirSync(server.dir).filter((name) => name.startsWith('.upload'))).toEqual([]);

  // As a document it is kept, but a browser only ever saves it.
  const manual = await add(page, 'Manual (1).html', 'manual');
  const { headers, file } = await admin.get(`${base}/files/${manual.id}/full`);
  expect(headers['content-type']).toBe('application/octet-stream');
  expect(headers['content-disposition']).toBe("attachment; filename*=UTF-8''Manual%20%281%29.html");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(file.equals(page)).toBe(true);
  expect((await admin.get(`${base}/files/${manual.id}/thumb`)).status).toBe(404);

  const pdf = await add(Buffer.from('%PDF-1.7 ...'), 'Receipt.pdf', 'receipt');
  const shown = await admin.get(`${base}/files/${pdf.id}/full`);
  expect(shown.headers['content-type']).toBe('application/pdf');
  expect(shown.headers['content-disposition']).toContain('inline');
});

test('photos have an order, and the first one stands for the asset', async () => {
  const { admin, base, path, add, files } = await withDrill();
  const receipt = await add(await phonePhoto(), 'receipt.jpg', 'receipt');
  const listed = async () => (await admin.get(`${base}/assets`)).body.assets[0].photoId;
  expect(await listed()).toBeNull();
  const front = await add(await phonePhoto(), 'front.jpg');
  const back = await add(await phonePhoto(), 'back.jpg');
  expect(await listed()).toBe(front.id);
  expect((await admin.post(`${path}/files/${back.id}/first`)).status).toBe(204);
  expect(await listed()).toBe(back.id);
  expect((await files()).map((f) => f.id)).toEqual([back.id, front.id, receipt.id]);

  const change = { kind: 'warranty', name: 'Warranty card.jpg' };
  expect((await admin.put(`${path}/files/${back.id}`, change)).body).toMatchObject(change);
  expect(await listed()).toBe(front.id);
  const history = (await admin.get(`${path}/history`)).body.entries;
  expect(history[0]).toMatchObject({
    action: 'asset.file_changed',
    detail: { from: 'back.jpg', file: 'Warranty card.jpg' },
  });
});

test('files that are too large are refused, however they are sent', async () => {
  const { server, upload } = await withDrill({ UPLOAD_MAX_MB: '1' });
  const { status, body } = await upload(Buffer.alloc(1024 * 1024 + 1), 'big.bin', 'other');
  expect(status).toBe(413);
  expect(body.error.code).toBe('file_too_large');
  expect(readdirSync(server.config.paths.files)).toEqual([]);
  expect((await upload(Buffer.alloc(1024 * 1024), 'fits.bin', 'other')).status).toBe(201);
});

test('nobody outside the household gets at a file', async () => {
  const { server, admin, householdId, base, path, add, upload } = await withDrill();
  const photo = await add(await phonePhoto(), 'front.jpg');
  const other = await server.addMember(admin, householdId, 'guest', 'Guest');
  const reader = await server.addMember(admin, householdId, 'read_only', 'Reader');
  const file = `${base}/files/${photo.id}/view`;
  expect((await server.client().get(file)).status).toBe(401);
  expect((await other.get(file)).status).toBe(403);
  expect((await reader.get(file)).status).toBe(200);
  expect((await upload(await phonePhoto(), 'mine.jpg', 'photo', reader)).status).toBe(403);
  expect((await reader.delete(`${path}/files/${photo.id}`)).status).toBe(403);

  // The same person in another household cannot reach it from there either.
  const second = { ...(await admin.get('/me')).body.memberships[0].household, name: 'Next Door' };
  const next = (await admin.post('/households', second)).body.id;
  expect((await admin.get(`/households/${next}/files/${photo.id}/view`)).status).toBe(404);
  const theirs = (await admin.post(`/households/${next}/assets`, { name: 'Theirs' })).body.id;
  const borrowed = `/households/${next}/assets/${theirs}/files/${photo.id}`;
  expect((await admin.delete(borrowed)).status).toBe(404);
  expect((await admin.post(`${borrowed}/first`)).status).toBe(404);
});

test('deleted files leave the disk in the night, and all others stay', async () => {
  const { server, admin, base, id, path, add } = await withDrill();
  const { config, db } = { config: server.config, db: server.running.db };
  const kept = await add(await phonePhoto(), 'kept.jpg');
  const gone = await add(await phonePhoto(), 'gone.jpg');
  const onDisk = () => readdirSync(config.paths.files).sort();
  expect((await admin.delete(`${path}/files/${gone.id}`)).status).toBe(204);
  expect((await admin.get(`${base}/files/${gone.id}/view`)).status).toBe(404);
  await removeLostFiles({ config, db }, new Date());
  expect(onDisk()).toEqual([kept.id, gone.id].sort());
  const tonight = new Date(Date.now() + 5 * 60 * 60 * 1000);
  await removeLostFiles({ config, db }, tonight);
  expect(onDisk()).toEqual([kept.id]);

  // In the trash the photo is still there. Deleted for good, it goes the same way.
  await admin.delete(path);
  await removeLostFiles({ config, db }, tonight);
  expect((await admin.get(`${base}/files/${kept.id}/view`)).status).toBe(200);
  await admin.delete(`${base}/trash/${id}`);
  await removeLostFiles({ config, db }, tonight);
  expect(onDisk()).toEqual([]);
});

test('a backup brings photos back', async () => {
  const { server, admin, base, path, add } = await withDrill();
  const photo = await add(await phonePhoto(), 'front.jpg');
  const before = (await admin.get(`${base}/files/${photo.id}/full`)).file;
  const backup = (await admin.post('/admin/backups')).body.name;
  await admin.delete(`${path}/files/${photo.id}`);
  await removeLostFiles(
    { config: server.config, db: server.running.db },
    new Date(Date.now() + 5 * 60 * 60 * 1000),
  );
  expect(existsSync(join(server.config.paths.files, photo.id))).toBe(false);

  await admin.post(`/admin/backups/${backup}/restore`);
  await server.reboot();
  await admin.signIn('alex@example.com');
  const asset: Asset = (await admin.get(path)).body;
  expect(asset.photoId).toBe(photo.id);
  expect((await admin.get(`${base}/files/${photo.id}/full`)).file.equals(before)).toBe(true);
});

test('the storage page adds up what each household keeps', async () => {
  const { admin, householdId, add } = await withDrill({ UPLOAD_MAX_MB: '5' });
  const files = [
    await add(await phonePhoto(), 'a.jpg'),
    await add(Buffer.alloc(5000), 'b', 'other'),
  ];
  await admin.post('/admin/backups');
  const { body } = await admin.get('/admin/storage');
  expect(body.households).toEqual([
    {
      id: householdId,
      name: expect.any(String),
      files: 2,
      sizeBytes: files.reduce((sum, file) => sum + file.sizeBytes, 0),
    },
  ]);
  expect(body.backups.count).toBe(1);
  expect(body.backups.sizeBytes).toBeGreaterThan(5000);
  expect(body.databaseBytes).toBeGreaterThan(5000);
  expect(body.freeBytes).toBeLessThanOrEqual(body.totalBytes);
  expect(body.uploadLimit).toBe(5 * 1024 * 1024);
});
