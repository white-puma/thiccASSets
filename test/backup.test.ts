import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as tar from 'tar';
import { expect, onTestFinished, test, vi } from 'vitest';
import { applyRestore, createBackup, listBackups } from '../src/server/backup/archive.ts';
import { openSqlite } from '../src/server/db/client.ts';
import { type Client, PASSWORD, SETTINGS, TestServer, tempDir } from './helpers.ts';

const names = async (client: Client, householdId: string) =>
  (await client.get(`/households/${householdId}/people`)).body.map((p: { name: string }) => p.name);

test('a backup restores people, passwords and files exactly as they were', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const people = `/households/${householdId}/people`;
  await admin.post(people, { name: 'Grandpa' });
  const photo = join(server.config.paths.files, 'ab', 'photo.jpg');
  mkdirSync(join(server.config.paths.files, 'ab'));
  writeFileSync(photo, 'original photo');

  const backup = (await admin.post('/admin/backups')).body;
  expect(backup.kind).toBe('manual');

  await admin.post(people, { name: 'Added later' });
  await admin.put('/me/password', { currentPassword: PASSWORD, newPassword: 'changed since then' });
  writeFileSync(photo, 'changed photo');
  writeFileSync(join(server.config.paths.files, 'new.jpg'), 'new');

  const restore = await admin.post(`/admin/backups/${backup.name}/restore`);
  expect(restore.status).toBe(202);
  expect(server.restarts).toBe(1);
  await server.reboot();

  expect((await admin.get('/me')).status).toBe(401);
  const again = server.client();
  expect((await again.signIn('alex@example.com', PASSWORD)).status).toBe(204);
  expect(await names(again, householdId)).toEqual(['Alex', 'Grandpa']);
  expect(readFileSync(photo, 'utf8')).toBe('original photo');
  expect(existsSync(join(server.config.paths.files, 'new.jpg'))).toBe(false);

  // Whatever was replaced is itself a backup, so choosing the wrong one can be undone.
  const { backups } = (await again.get('/admin/backups')).body;
  expect(backups.map((b: { kind: string }) => b.kind)).toEqual(['pre-restore', 'manual']);
  expect((await again.get('/admin/activity')).body.entries[0]).toMatchObject({
    action: 'backup.restored',
    actorName: 'Alex',
  });
  expect(readdirSync(server.dir).filter((f) => f.startsWith('.'))).toEqual([]);
  expect(readdirSync(server.config.paths.backups).filter((f) => f.startsWith('.'))).toEqual([]);
});

test('a backup moves to a new, empty installation', async () => {
  const old = await TestServer.start();
  const { admin, householdId } = await old.setUp();
  await admin.post(`/households/${householdId}/people`, { name: 'Grandpa' });
  const { name } = (await admin.post('/admin/backups')).body;

  const fresh = await TestServer.start();
  writeFileSync(
    join(fresh.config.paths.backups, name),
    readFileSync(join(old.config.paths.backups, name)),
  );
  const { admin: temporary } = await fresh.setUp({ name: 'Temporary' });
  expect((await temporary.post(`/admin/backups/${name}/restore`)).status).toBe(202);
  await fresh.reboot();
  const client = fresh.client();
  await client.signIn('alex@example.com');
  expect(await names(client, householdId)).toEqual(['Alex', 'Grandpa']);
});

test('a damaged, altered or invented backup is refused and nothing changes', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const { name } = (await admin.post('/admin/backups')).body;
  const file = join(server.config.paths.backups, name);
  const good = readFileSync(file);

  const refused = async (code: string, path = name) => {
    const { body } = await admin.post(`/admin/backups/${encodeURIComponent(path)}/restore`);
    expect(body.error.code).toBe(code);
  };
  writeFileSync(file, good.subarray(0, good.length / 2));
  await refused('backup_invalid');

  // A valid archive whose database is not the one the manifest describes.
  const work = tempDir();
  await tar.extract({ file: await rewrite(file, good), cwd: work });
  const other = openSqlite(join(work, 'database.sqlite'));
  other.prepare("update household set name = 'Altered'").run();
  other.pragma('journal_mode = DELETE');
  other.close();
  await tar.create({ gzip: true, cwd: work, file }, readdirSync(work));
  await refused('backup_invalid');

  await refused('not_found', '../../../etc/passwd');
  await refused('not_found', 'secret.key');
  expect(server.restarts).toBe(0);
  await server.reboot();
  expect((await admin.get(`/households/${householdId}`)).body.name).toBe('Peach Street');
});

async function rewrite(file: string, content: Buffer): Promise<string> {
  writeFileSync(file, content);
  return file;
}

test('a restore that fails half way puts the current data back', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const { name } = (await admin.post('/admin/backups')).body;
  await admin.post(`/households/${householdId}/people`, { name: 'Added later' });
  await server.running.stop();

  // The key cannot be moved aside, which happens after the database was already swapped.
  const { secret } = server.config.paths;
  const kept = readFileSync(secret);
  rmSync(secret);
  await expect(applyRestore(server.config, { name, requestedBy: 'Test' })).rejects.toThrow();
  writeFileSync(secret, kept);

  await server.boot();
  expect(await names(admin, householdId)).toEqual(['Added later', 'Alex']);
});

test('old automatic backups are removed, and ones made by hand are kept', async () => {
  const server = await TestServer.start({ BACKUP_KEEP: '2' });
  await server.setUp();
  const { config } = server;
  const sqlite = server.running.db.$client;
  for (let i = 0; i < 4; i++) await createBackup(config, sqlite, 'manual');
  const made = [];
  for (let i = 0; i < 4; i++) made.push((await createBackup(config, sqlite, 'scheduled')).name);
  const left = await listBackups(config);
  expect(left.filter((b) => b.kind === 'manual')).toHaveLength(4);
  expect(left.filter((b) => b.kind === 'scheduled').map((b) => b.name)).toEqual(
    made.slice(-2).toReversed(),
  );
});

test('downloading a backup takes an administrator, their password and a short-lived link', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const { name } = (await admin.post('/admin/backups')).body;
  const ask = (client: Client, password: string) =>
    client.post(`/admin/backups/${name}/download`, { password });

  const wrong = await ask(admin, 'not my password');
  expect(wrong.status).toBe(400);
  expect(wrong.body.error).toMatchObject({
    code: 'wrong_password',
    fields: { password: 'wrong_password' },
  });
  expect((await admin.get(`/admin/backups/${name}`)).status).toBe(404);
  expect((await admin.get(`/admin/backup-downloads/${'x'.repeat(43)}`)).status).toBe(404);
  const missing = await admin.post('/admin/backups/missing/download', { password: PASSWORD });
  expect(missing.status).toBe(404);

  const allowed = await ask(admin, PASSWORD);
  expect(allowed.status).toBe(201);
  const link = `/admin/backup-downloads/${allowed.body.token}`;
  const download = await admin.get(link);
  expect(download.status).toBe(200);
  expect(download.headers).toMatchObject({
    'content-type': 'application/gzip',
    'content-disposition': `attachment; filename="${name}"`,
    'cache-control': 'no-store',
  });
  const original = readFileSync(join(server.config.paths.backups, name));
  expect(download.file.equals(original)).toBe(true);
  expect((await admin.get('/admin/activity')).body.entries[0]).toMatchObject({
    action: 'backup.downloaded',
    actorName: 'Alex',
  });

  // The link is worth nothing to anybody else, signed in or not, or once it is old.
  const sam = await server.addMember(admin, householdId, 'household_admin', 'Sam');
  expect((await sam.get(link)).status).toBe(403);
  expect((await ask(sam, PASSWORD)).status).toBe(403);
  const { id } = (await sam.get('/me')).body;
  await admin.patch(`/admin/users/${id}`, { isSystemAdmin: true });
  expect((await sam.get(link)).status).toBe(404);
  expect((await server.client().get(link)).status).toBe(401);
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 6 * 60 * 1000 });
  onTestFinished(() => void vi.useRealTimers());
  expect((await admin.get(link)).status).toBe(404);
});

const upload = (client: Client, body: Buffer, type = 'application/gzip') =>
  client.call('POST', '/admin/backups/upload', { body, headers: { 'content-type': type } });

test('a downloaded backup is uploaded to a new server and restored there', async () => {
  const old = await TestServer.start();
  const { admin, householdId } = await old.setUp();
  await admin.post(`/households/${householdId}/people`, { name: 'Grandpa' });
  const made = (await admin.post('/admin/backups')).body;
  const file = readFileSync(join(old.config.paths.backups, made.name));

  const fresh = await TestServer.start({ BACKUP_KEEP: '1' });
  const { admin: temporary } = await fresh.setUp({ name: 'Temporary' });
  const { status, body } = await upload(temporary, file);
  expect(status).toBe(201);
  expect(body).toMatchObject({ kind: 'uploaded', createdAt: made.createdAt });
  expect((await temporary.get('/admin/activity')).body.entries[0]).toMatchObject({
    action: 'backup.uploaded',
    targetName: body.name,
  });
  // Uploading it again changes nothing, and cleaning up never removes it.
  expect((await upload(temporary, file)).body.name).toBe(body.name);
  await createBackup(fresh.config, fresh.running.db.$client, 'scheduled');
  await createBackup(fresh.config, fresh.running.db.$client, 'scheduled');
  expect((await listBackups(fresh.config)).map((b) => b.kind)).toEqual(['scheduled', 'uploaded']);

  expect((await temporary.post(`/admin/backups/${body.name}/restore`)).status).toBe(202);
  await fresh.reboot();
  const client = fresh.client();
  await client.signIn('alex@example.com');
  expect(await names(client, householdId)).toEqual(['Alex', 'Grandpa']);
});

test('an upload that is not a good backup leaves nothing behind', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const { name } = (await admin.post('/admin/backups')).body;
  const good = readFileSync(join(server.config.paths.backups, name));

  for (const bad of [Buffer.from('not a backup'), Buffer.alloc(0), good.subarray(0, -2000)]) {
    expect((await upload(admin, bad)).body.error.code).toBe('backup_invalid');
  }
  // An archive that tries to write outside its folder, or that holds something else.
  const work = tempDir();
  writeFileSync(join(work, 'evil.txt'), 'x');
  const evil = join(work, 'evil.tar.gz');
  await tar.create({ gzip: true, cwd: work, file: evil, prefix: '../..', preservePaths: true }, [
    'evil.txt',
  ]);
  expect((await upload(admin, readFileSync(evil))).body.error.code).toBe('backup_invalid');
  expect((await upload(admin, good, 'text/plain')).status).toBe(400);
  expect((await upload(admin, good, 'image/png')).status).toBe(415);
  const huge = { 'content-type': 'application/gzip', 'content-length': '999999999999999' };
  const tooBig = await admin.call('POST', '/admin/backups/upload', { body: good, headers: huge });
  expect(tooBig.body.error.code).toBe('no_space');

  const sam = await server.addMember(admin, householdId, 'household_admin', 'Sam');
  expect((await upload(sam, good)).status).toBe(403);
  expect(readdirSync(server.config.paths.backups)).toEqual([name]);
  expect(readdirSync(server.dir).filter((f) => f.startsWith('.'))).toEqual([]);
});

test('the oldest backup of its kind can still be restored', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const sqlite = server.running.db.$client;
  const oldest = (await createBackup(server.config, sqlite, 'pre-restore')).name;
  await admin.post(`/households/${householdId}/people`, { name: 'Added later' });
  await createBackup(server.config, sqlite, 'pre-restore');
  await createBackup(server.config, sqlite, 'pre-restore');

  // Restoring makes a fourth, and only three are kept.
  expect((await admin.post(`/admin/backups/${oldest}/restore`)).status).toBe(202);
  await server.reboot();
  const client = server.client();
  await client.signIn('alex@example.com');
  expect(await names(client, householdId)).toEqual(['Alex']);
});

test('the interface lists and deletes backups', async () => {
  const server = await TestServer.start();
  const { admin } = await server.setUp();
  const { name } = (await admin.post('/admin/backups')).body;
  expect((await admin.delete(`/admin/backups/${name}`)).status).toBe(204);
  expect((await admin.delete(`/admin/backups/${name}`)).status).toBe(404);
  expect((await admin.get('/admin/backups')).body.schedule).toMatchObject({
    enabled: true,
    time: '03:00',
    timeZone: 'Australia/Sydney',
  });
});

test('restarting keeps everybody signed in and every setting', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  await server.reboot();
  expect((await admin.get(`/households/${householdId}`)).body).toMatchObject({
    ...SETTINGS,
    version: 1,
  });
});
