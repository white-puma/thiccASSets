import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';

export interface Migration {
  tag: string;
  hash: string;
  statements: string[];
}

export class NewerDatabaseError extends Error {
  constructor(unknown: string[]) {
    super(
      `This database was last used by a newer version of ThiccASSets (unknown changes: ${unknown.join(', ')}). ` +
        'Start the newer version again, or restore a backup made by this version.',
    );
    this.name = 'NewerDatabaseError';
  }
}

export function loadMigrations(dir: string): Migration[] {
  const journal = JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  return journal.entries
    .toSorted((a, b) => a.idx - b.idx)
    .map(({ tag }) => {
      const sql = readFileSync(join(dir, `${tag}.sql`), 'utf8');
      return {
        tag,
        hash: createHash('sha256').update(sql).digest('hex'),
        statements: sql
          .split('--> statement-breakpoint')
          .map((s) => s.trim())
          .filter(Boolean),
      };
    });
}

function appliedTags(sqlite: Database.Database): string[] {
  const exists = sqlite
    .prepare("select 1 from sqlite_master where type = 'table' and name = 'schema_migration'")
    .get();
  if (!exists) return [];
  return sqlite
    .prepare('select tag from schema_migration order by rowid')
    .pluck()
    .all() as string[];
}

/** Which migrations still have to run. Throws if the database is ahead of this version. */
export function pendingMigrations(sqlite: Database.Database, all: Migration[]): Migration[] {
  const applied = new Set(appliedTags(sqlite));
  const known = new Set(all.map((m) => m.tag));
  const unknown = [...applied].filter((tag) => !known.has(tag));
  if (unknown.length > 0) throw new NewerDatabaseError(unknown);
  return all.filter((m) => !applied.has(m.tag));
}

export function hasData(sqlite: Database.Database): boolean {
  return appliedTags(sqlite).length > 0;
}

/** Runs each migration in its own transaction, so a failure leaves the last good version. */
export function applyMigrations(sqlite: Database.Database, migrations: Migration[]): void {
  sqlite.exec(
    `create table if not exists schema_migration (
      tag text primary key not null,
      hash text not null,
      applied_at integer not null
    )`,
  );
  const record = sqlite.prepare(
    'insert into schema_migration (tag, hash, applied_at) values (?, ?, ?)',
  );
  // Rebuilding a table drops and recreates it, which must not cascade into other tables.
  sqlite.pragma('foreign_keys = OFF');
  try {
    for (const migration of migrations) {
      sqlite
        .transaction(() => {
          for (const statement of migration.statements) sqlite.exec(statement);
          const broken = sqlite.pragma('foreign_key_check') as unknown[];
          if (broken.length > 0) {
            throw new Error(`Migration ${migration.tag} left ${broken.length} broken links`);
          }
          record.run(migration.tag, migration.hash, Date.now());
        })
        .immediate();
    }
  } finally {
    sqlite.pragma('foreign_keys = ON');
  }
}
