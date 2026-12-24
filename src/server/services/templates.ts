import { and, eq } from 'drizzle-orm';
import { readFieldValue } from '../../shared/fields.ts';
import { type Template, type TemplateInput, templateInputSchema } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { category, location, person, status, template } from '../db/schema.ts';
import { notFound, staleVersion } from '../errors.ts';
import { assertReferences } from './assets.ts';
import { type Actor, recordAudit } from './audit.ts';
import { listFields, readFieldValues } from './fields.ts';
import { byName } from './locations.ts';
import { nobody } from './visibility.ts';

/**
 * Leaves out what a template mentions but the household no longer has, such as a category that was
 * deleted since. A template therefore never stops working, and never has to be tidied up.
 */
export function listTemplates(db: Tx, householdId: string): Template[] {
  const rows = db.select().from(template).where(eq(template.householdId, householdId)).all();
  if (rows.length === 0) return [];
  const idsIn = (table: typeof category | typeof status | typeof person | typeof location) =>
    new Set(
      db
        .select({ id: table.id })
        .from(table)
        .where(eq(table.householdId, householdId))
        .all()
        .map((row) => row.id),
    );
  const [categories, statuses, people, locations] = [
    idsIn(category),
    idsIn(status),
    idsIn(person),
    idsIn(location),
  ];
  const fields = new Map(listFields(db, nobody(householdId)).map((field) => [field.id, field]));
  const still = (known: Set<string>, id: string | null) => (id && known.has(id) ? id : null);
  return rows
    .map(({ id, name, content, version }) => {
      const input = templateInputSchema.parse({ ...content, name });
      return {
        ...input,
        id,
        version,
        categoryId: still(categories, input.categoryId),
        statusId: still(statuses, input.statusId),
        ownerId: still(people, input.ownerId),
        coOwnerIds: input.coOwnerIds.filter((personId) => people.has(personId)),
        homeLocationId: still(locations, input.homeLocationId),
        fields: Object.fromEntries(
          Object.entries(input.fields).filter(([fieldId, value]) => {
            const field = fields.get(fieldId);
            return field && readFieldValue(field, value) !== null;
          }),
        ),
      };
    })
    .toSorted(byName);
}

function getTemplate(tx: Tx, householdId: string, templateId: string): Template {
  const found = listTemplates(tx, householdId).find((t) => t.id === templateId);
  if (!found) throw notFound('That template');
  return found;
}

function prepare(tx: Tx, householdId: string, { name, ...input }: TemplateInput) {
  assertReferences(tx, householdId, input);
  return { name, content: { ...input, fields: readFieldValues(tx, householdId, input.fields) } };
}

const targetOf = (id: string, name: string) => ({ type: 'template', id, name });

export function createTemplate(
  db: Db,
  actor: Actor,
  householdId: string,
  input: TemplateInput,
): Template {
  return db.transaction((tx) => {
    const { id, name } = tx
      .insert(template)
      .values({ ...prepare(tx, householdId, input), householdId })
      .returning()
      .get();
    const target = targetOf(id, name);
    recordAudit(tx, { householdId, actor, action: 'template.created', target });
    return getTemplate(tx, householdId, id);
  });
}

export function updateTemplate(
  db: Db,
  actor: Actor,
  householdId: string,
  templateId: string,
  { version, ...input }: TemplateInput & { version: number },
): Template {
  return db.transaction((tx) => {
    if (getTemplate(tx, householdId, templateId).version !== version) throw staleVersion();
    tx.update(template)
      .set({ ...prepare(tx, householdId, input), version: version + 1 })
      .where(eq(template.id, templateId))
      .run();
    const target = targetOf(templateId, input.name);
    recordAudit(tx, { householdId, actor, action: 'template.updated', target });
    return getTemplate(tx, householdId, templateId);
  });
}

/** Assets that were made with it stay as they are. */
export function deleteTemplate(
  db: Db,
  actor: Actor,
  householdId: string,
  templateId: string,
): void {
  db.transaction((tx) => {
    const { name } = getTemplate(tx, householdId, templateId);
    tx.delete(template)
      .where(and(eq(template.householdId, householdId), eq(template.id, templateId)))
      .run();
    const target = targetOf(templateId, name);
    recordAudit(tx, { householdId, actor, action: 'template.deleted', target });
  });
}
