import { and, eq } from 'drizzle-orm';
import type { Person, PersonInput } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { person } from '../db/schema.ts';
import { AppError, notFound, staleVersion } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';

function toPerson(row: typeof person.$inferSelect): Person {
  return {
    id: row.id,
    name: row.name,
    relationship: row.relationship,
    contact: row.contact,
    notes: row.notes,
    hasAccount: row.userId !== null,
    version: row.version,
  };
}

export function listPeople(db: Tx, householdId: string): Person[] {
  return db
    .select()
    .from(person)
    .where(eq(person.householdId, householdId))
    .all()
    .map(toPerson)
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

export function getPerson(db: Tx, householdId: string, personId: string): Person {
  const row = db
    .select()
    .from(person)
    .where(and(eq(person.householdId, householdId), eq(person.id, personId)))
    .get();
  if (!row) throw notFound('That person');
  return toPerson(row);
}

export function createPerson(
  db: Db,
  actor: Actor,
  householdId: string,
  input: PersonInput,
): Person {
  return db.transaction((tx) => addPerson(tx, actor, householdId, input));
}

/** The same, as a part of something bigger that may already have chosen the ID. */
export function addPerson(
  tx: Tx,
  actor: Actor,
  householdId: string,
  input: PersonInput & { id?: string },
): Person {
  const row = tx
    .insert(person)
    .values({ ...input, householdId })
    .returning()
    .get();
  recordAudit(tx, {
    householdId,
    actor,
    action: 'person.created',
    target: { type: 'person', id: row.id, name: row.name },
  });
  return toPerson(row);
}

export function updatePerson(
  db: Db,
  actor: Actor,
  householdId: string,
  personId: string,
  input: PersonInput & { version: number },
): Person {
  return db.transaction((tx) => {
    const before = getPerson(tx, householdId, personId);
    if (before.version !== input.version) throw staleVersion();
    const row = tx
      .update(person)
      .set({ ...input, version: input.version + 1 })
      .where(eq(person.id, personId))
      .returning()
      .get();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'person.updated',
      target: { type: 'person', id: row.id, name: row.name },
    });
    return toPerson(row);
  });
}

export function deletePerson(db: Db, actor: Actor, householdId: string, personId: string): void {
  db.transaction((tx) => {
    const existing = getPerson(tx, householdId, personId);
    if (existing.hasAccount) {
      throw new AppError(
        'has_account',
        'This person can sign in to the household. Remove them from its members first.',
      );
    }
    tx.delete(person).where(eq(person.id, personId)).run();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'person.deleted',
      target: { type: 'person', id: existing.id, name: existing.name },
    });
  });
}
