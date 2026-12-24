import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';
import { listBackups } from '../src/server/backup/archive.ts';
import { openSqlite } from '../src/server/db/client.ts';
import {
  applyMigrations,
  loadMigrations,
  NewerDatabaseError,
  pendingMigrations,
} from '../src/server/db/migrate.ts';
import { start } from '../src/server/lifecycle.ts';
import { TestServer, tempDir, testConfig } from './helpers.ts';

/** A copy of the real migrations with one more on the end, as a later release would have. */
function nextRelease(sql: string): string {
  const dir = join(tempDir(), 'migrations');
  cpSync('migrations', dir, { recursive: true });
  const file = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(file, 'utf8'));
  journal.entries.push({ idx: journal.entries.length, tag: '9999_next' });
  writeFileSync(file, JSON.stringify(journal));
  writeFileSync(join(dir, '9999_next.sql'), sql);
  return dir;
}

test('upgrading backs up first, then keeps every record', async () => {
  const server = await TestServer.start();
  const { householdId } = await server.setUp();
  await server.running.stop();
  const migrations = nextRelease("alter table household add column motto text default 'Tidy';");
  const load = () => {
    const config = testConfig(server.dir);
    return { ...config, paths: { ...config.paths, migrations } };
  };

  const upgraded = await start(load, { onRestart: () => {} });
  const row = upgraded.db.$client.prepare('select * from household').get();
  expect(row).toMatchObject({ id: householdId, name: 'Peach Street', motto: 'Tidy' });
  await upgraded.stop();
  expect((await listBackups(server.config)).map((b) => b.kind)).toEqual(['pre-upgrade']);

  // Going back to the older version must not touch a database it does not understand.
  await expect(server.boot()).rejects.toThrow(NewerDatabaseError);
  await expect(server.boot()).rejects.toThrow(/newer version/);
});

test('a household from version 0.1 gets the lists that assets need', async () => {
  const dir = tempDir();
  const config = testConfig(dir);
  const sqlite = openSqlite(config.paths.database);
  applyMigrations(
    sqlite,
    loadMigrations('migrations').filter((m) => m.tag === '0000_foundation'),
  );
  sqlite.exec(`insert into household (id, name, currency, time_zone, date_format, time_format,
    measurement_system, created_at, updated_at)
    values ('old', 'Peach Street', 'AUD', 'Australia/Sydney', 'dd/MM/yyyy', '12h', 'metric', 1, 1)`);
  sqlite.close();

  const server = await TestServer.start({}, dir);
  const count = (table: string) =>
    server.running.db.$client
      .prepare(`select count(*) from ${table} where household_id = 'old'`)
      .pluck()
      .get();
  expect(server.running.db.$client.prepare('select name from household').pluck().all()).toEqual([
    'Peach Street',
  ]);
  const before = [count('status'), count('category')];
  expect(before[0]).toBeGreaterThan(3);
  expect(before[1]).toBeGreaterThan(10);
  await server.reboot();
  expect([count('status'), count('category')]).toEqual(before);
  expect((await listBackups(config)).map((b) => b.kind)).toEqual(['pre-upgrade']);
});

test('what assets were worth becomes the first entry of their list of values', () => {
  const sqlite = openSqlite(join(tempDir(), 'db.sqlite'));
  const migrations = loadMigrations('migrations');
  const added = migrations.findIndex((m) => m.tag.startsWith('0004'));
  applyMigrations(sqlite, migrations.slice(0, added));
  sqlite.exec(`insert into household (id, name, currency, time_zone, date_format, time_format,
      measurement_system, created_at, updated_at)
      values ('h', 'Peach Street', 'AUD', 'UTC', 'dd/MM/yyyy', '12h', 'metric', 1, 1);
    insert into status (id, household_id, name, is_gone, position, created_at, updated_at)
      values ('s', 'h', 'In use', 0, 1, 1, 1)`);
  const insert = sqlite.prepare(`insert into asset (id, household_id, number, name, status_id,
    currency, current_value, search_text, created_at, updated_at)
    values (?, 'h', ?, 'Lamp', 's', 'AUD', ?, 'lamp', 1, ?)`);
  insert.run('known', 1, 5000, Date.parse('2026-11-30T12:00:00Z'));
  insert.run('unknown', 2, null, 1);
  applyMigrations(sqlite, migrations.slice(added));
  expect(sqlite.prepare('select asset_id, day, amount, note from valuation').all()).toEqual([
    { asset_id: 'known', day: '2026-11-30', amount: 5000, note: '' },
  ]);
  sqlite.close();
});

test('what is there already belongs to whoever its history says added it', () => {
  const sqlite = openSqlite(join(tempDir(), 'db.sqlite'));
  const migrations = loadMigrations('migrations');
  const added = migrations.findIndex((m) => m.tag.startsWith('0005'));
  applyMigrations(sqlite, migrations.slice(0, added));
  sqlite.exec(`insert into household (id, name, currency, time_zone, date_format, time_format,
      measurement_system, created_at, updated_at)
      values ('h', 'Peach Street', 'AUD', 'UTC', 'dd/MM/yyyy', '12h', 'metric', 1, 1);
    insert into status (id, household_id, name, is_gone, position, created_at, updated_at)
      values ('s', 'h', 'In use', 0, 1, 1, 1);
    insert into user (id, name, email, created_at, updated_at)
      values ('alex', 'Alex', 'alex@example.com', 1, 1), ('sam', 'Sam', 'sam@example.com', 1, 1);
    insert into asset (id, household_id, number, name, status_id, currency, search_text,
      created_at, updated_at)
      values ('drill', 'h', 1, 'Drill', 's', 'AUD', 'drill', 1, 1),
        ('lamp', 'h', 2, 'Lamp', 's', 'AUD', 'lamp', 1, 1)`);
  const log = sqlite.prepare(`insert into audit_log (id, household_id, actor_user_id, actor_name,
    action, target_id, detail, created_at) values (?, 'h', ?, '', ?, 'drill', '{}', 1)`);
  log.run('1', 'sam', 'asset.created');
  log.run('2', 'alex', 'asset.updated');
  applyMigrations(sqlite, migrations.slice(added));
  expect(sqlite.prepare('select id, added_by, private_to from asset').all()).toEqual([
    { id: 'drill', added_by: 'sam', private_to: null },
    { id: 'lamp', added_by: null, private_to: null },
  ]);
  sqlite.close();
});

test('a failing migration leaves the last good version', () => {
  const sqlite = openSqlite(join(tempDir(), 'db.sqlite'));
  applyMigrations(sqlite, loadMigrations('migrations'));
  const broken = loadMigrations(
    nextRelease('create table extra (id text);--> statement-breakpoint\nnot really sql;'),
  );
  expect(() => applyMigrations(sqlite, pendingMigrations(sqlite, broken))).toThrow();
  expect(pendingMigrations(sqlite, broken)).toHaveLength(1);
  expect(sqlite.prepare("select 1 from sqlite_master where name = 'extra'").get()).toBeUndefined();
  sqlite.close();
});

test('the migrations match the schema in the code', () => {
  const out = tempDir();
  cpSync('migrations', join(out, 'migrations'), { recursive: true });
  const output = execFileSync(
    'node_modules/.bin/drizzle-kit',
    [
      'generate',
      '--dialect=sqlite',
      '--schema=./src/server/db/schema.ts',
      // The tool only understands a path relative to where it runs.
      `--out=${relative('.', join(out, 'migrations'))}`,
    ],
    { encoding: 'utf8' },
  );
  expect(output).toContain('No schema changes');
});
