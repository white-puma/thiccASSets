import { and, asc, count, eq, isNull, max, notInArray, type SQL, sql } from 'drizzle-orm';
import { readFieldValue } from '../../shared/fields.ts';
import {
  type AssetFilters,
  type CreateField,
  type CustomField,
  NONE,
  type UpdateField,
} from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
import type { Db, Tx } from '../db/client.ts';
import { newId } from '../db/id.ts';
import { asset, category, customField, fieldCategory, fieldValue } from '../db/schema.ts';
import { AppError, notFound, staleVersion, unknownReference } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';
import { indexAsset, inList } from './search.ts';
import { nobody, notHiddenFrom, type Viewer, viewing } from './visibility.ts';

const MAX_FIELDS = 100;

export function listFields(db: Tx, { householdId, userId }: Viewer): CustomField[] {
  const categories = Map.groupBy(
    db
      .select({ fieldId: fieldCategory.fieldId, categoryId: fieldCategory.categoryId })
      .from(fieldCategory)
      .innerJoin(customField, eq(customField.id, fieldCategory.fieldId))
      .where(eq(customField.householdId, householdId))
      .all(),
    (row) => row.fieldId,
  );
  return db
    .select({ field: customField, assetCount: count(asset.id) })
    .from(customField)
    .leftJoin(fieldValue, eq(fieldValue.fieldId, customField.id))
    .leftJoin(
      asset,
      and(eq(asset.id, fieldValue.assetId), isNull(asset.deletedAt), notHiddenFrom(userId)),
    )
    .where(eq(customField.householdId, householdId))
    .groupBy(customField.id)
    .orderBy(asc(customField.position), asc(customField.id))
    .all()
    .map(({ field, assetCount }) => ({
      id: field.id,
      name: field.name,
      type: field.type,
      unit: field.unit,
      choices: field.choices,
      categoryIds: field.everywhere
        ? null
        : (categories.get(field.id) ?? []).map((row) => row.categoryId),
      assetCount,
      version: field.version,
    }));
}

function getField(tx: Tx, viewer: Viewer, fieldId: string): CustomField {
  const found = listFields(tx, viewer).find((f) => f.id === fieldId);
  if (!found) throw notFound('That field');
  return found;
}

/** Choices that are new get an ID. Known ones keep theirs, whatever they are called now. */
function readChoices(input: CreateField | UpdateField, before: CustomField | null) {
  const known = new Set(before?.choices.map((choice) => choice.id));
  const names = input.choices.map((choice) => fold(choice.name));
  if (new Set(names).size < names.length) {
    throw new AppError('validation', 'Two choices have the same name.', { choices: 'Twice' });
  }
  return input.choices.map(({ id, name }) => ({
    id: id && known.has(id) ? id : newId(),
    name,
  }));
}

/** Everything a field has besides its type, checked. */
function prepare(
  type: CustomField['type'],
  input: CreateField | UpdateField,
  before: CustomField | null,
) {
  const choices = type === 'choice' ? readChoices(input, before) : [];
  if (type === 'choice' && choices.length === 0) {
    throw new AppError('validation', 'This needs at least one choice.', { choices: 'Empty' });
  }
  return {
    name: input.name,
    unit: type === 'number' ? input.unit : '',
    choices,
    everywhere: input.categoryIds === null,
  };
}

function setCategories(tx: Tx, householdId: string, fieldId: string, ids: string[]): void {
  const known = new Set(
    tx
      .select({ id: category.id })
      .from(category)
      .where(eq(category.householdId, householdId))
      .all()
      .map((c) => c.id),
  );
  if (ids.some((id) => !known.has(id))) throw unknownReference('categoryIds');
  tx.delete(fieldCategory).where(eq(fieldCategory.fieldId, fieldId)).run();
  for (const categoryId of new Set(ids)) {
    tx.insert(fieldCategory).values({ fieldId, categoryId }).run();
  }
}

const targetOf = ({ id, name }: { id: string; name: string }) => ({ type: 'field', id, name });

export function createField(
  db: Db,
  actor: Actor,
  householdId: string,
  input: CreateField,
): CustomField {
  return db.transaction((tx) => {
    const last = tx
      .select({ position: max(customField.position), n: count() })
      .from(customField)
      .where(eq(customField.householdId, householdId))
      .get();
    if (last && last.n >= MAX_FIELDS) {
      throw new AppError('too_many', `A household can have ${MAX_FIELDS} fields of its own.`);
    }
    const row = tx
      .insert(customField)
      .values({
        ...prepare(input.type, input, null),
        type: input.type,
        householdId,
        position: (last?.position ?? -1) + 1,
      })
      .returning()
      .get();
    setCategories(tx, householdId, row.id, input.categoryIds ?? []);
    recordAudit(tx, { householdId, actor, action: 'field.created', target: targetOf(row) });
    return getField(tx, viewing(householdId, actor), row.id);
  });
}

export function updateField(
  db: Db,
  actor: Actor,
  householdId: string,
  fieldId: string,
  input: UpdateField,
): CustomField {
  return db.transaction((tx) => {
    const before = getField(tx, viewing(householdId, actor), fieldId);
    if (before.version !== input.version) throw staleVersion();
    const change = prepare(before.type, input, before);
    tx.update(customField)
      .set({ ...change, version: input.version + 1 })
      .where(eq(customField.id, fieldId))
      .run();
    setCategories(tx, householdId, fieldId, input.categoryIds ?? []);
    if (before.type === 'choice') {
      // Assets that had a choice that is gone now have none.
      const left = change.choices.map((choice) => choice.id);
      tx.delete(fieldValue)
        .where(and(eq(fieldValue.fieldId, fieldId), notInArray(fieldValue.value, left)))
        .run();
    }
    const target = targetOf({ id: fieldId, name: input.name });
    recordAudit(tx, { householdId, actor, action: 'field.updated', target });
    return getField(tx, viewing(householdId, actor), fieldId);
  });
}

/** Also deletes what assets have in it. */
export function deleteField(db: Db, actor: Actor, householdId: string, fieldId: string): void {
  db.transaction((tx) => {
    const target = targetOf(getField(tx, viewing(householdId, actor), fieldId));
    const assets = tx
      .select({ id: fieldValue.assetId })
      .from(fieldValue)
      .where(eq(fieldValue.fieldId, fieldId))
      .all();
    tx.delete(customField).where(eq(customField.id, fieldId)).run();
    for (const { id } of assets) indexAsset(tx, id);
    recordAudit(tx, { householdId, actor, action: 'field.deleted', target });
  });
}

// What assets have in them ---------------------------------------------------

export function fieldValuesOf(tx: Tx, assetId: string): Record<string, string> {
  const rows = tx.select().from(fieldValue).where(eq(fieldValue.assetId, assetId)).all();
  return Object.fromEntries(rows.map((row) => [row.fieldId, row.value]));
}

/** Checks every value against its field, and leaves out the empty ones. */
export function readFieldValues(
  tx: Tx,
  householdId: string,
  values: Record<string, string>,
): Record<string, string> {
  const given = Object.entries(values).filter(([, value]) => value.trim() !== '');
  if (given.length === 0) return {};
  const fields = new Map(listFields(tx, nobody(householdId)).map((f) => [f.id, f]));
  return Object.fromEntries(
    given.map(([fieldId, value]) => {
      const field = fields.get(fieldId);
      if (!field) throw unknownReference(`fields.${fieldId}`);
      const stored = readFieldValue(field, value);
      if (stored === null) {
        throw new AppError('validation', `That does not fit the field "${field.name}".`, {
          [`fields.${fieldId}`]: 'Does not fit',
        });
      }
      return [fieldId, stored];
    }),
  );
}

export function setFieldValues(tx: Tx, assetId: string, values: Record<string, string>): void {
  tx.delete(fieldValue).where(eq(fieldValue.assetId, assetId)).run();
  for (const [fieldId, value] of Object.entries(values)) {
    tx.insert(fieldValue).values({ assetId, fieldId, value }).run();
  }
}

/** What changed in the household's own fields, in words that outlast the fields. */
export function describeFieldChanges(
  tx: Tx,
  householdId: string,
  before: Record<string, string>,
  after: Record<string, string>,
): Record<string, unknown> {
  const changed = listFields(tx, nobody(householdId)).filter((f) => before[f.id] !== after[f.id]);
  const show = (field: CustomField, value: string | undefined): string | null => {
    if (value === undefined) return null;
    if (field.type === 'choice') return field.choices.find((c) => c.id === value)?.name ?? null;
    return field.unit ? `${value} ${field.unit}` : value;
  };
  return Object.fromEntries(
    changed.map((field) => [
      `field:${field.id}`,
      {
        name: field.name,
        type: field.type,
        from: show(field, before[field.id]),
        to: show(field, after[field.id]),
      },
    ]),
  );
}

// Finding assets by them ------------------------------------------------------

const contentOf = (fieldId: string) =>
  sql`(select ${fieldValue.value} from ${fieldValue} where ${fieldValue.assetId} = ${asset.id} and ${fieldValue.fieldId} = ${fieldId})`;

/** Narrows assets down by one of these fields. Without a value, to those that have one in it. */
export function whereField(
  db: Tx,
  householdId: string,
  { fieldId, fieldIs, fieldFrom, fieldTo }: AssetFilters,
): SQL | undefined {
  if (!fieldId) return undefined;
  const field = listFields(db, nobody(householdId)).find((f) => f.id === fieldId);
  // A saved view can be older than the last clean-up of the fields.
  if (!field) return sql`0`;
  const value = contentOf(fieldId);
  if (fieldIs === NONE) return sql`${value} is null`;
  const conditions = [sql`${value} is not null`];
  if (field.type === 'number' || field.type === 'date') {
    const compared = field.type === 'number' ? sql`cast(${value} as real)` : value;
    const read = (text = '') => {
      const end = text ? readFieldValue(field, text) : null;
      return end !== null && field.type === 'number' ? Number(end) : end;
    };
    const [from, to] = [read(fieldFrom), read(fieldTo)];
    if (from !== null) conditions.push(sql`${compared} >= ${from}`);
    if (to !== null) conditions.push(sql`${compared} <= ${to}`);
  } else if (fieldIs && (field.type === 'text' || field.type === 'link')) {
    // Compared here, because the database does not know that "Café" and "cafe" are the same.
    const wanted = fold(fieldIs);
    const ids = db
      .select({ id: fieldValue.assetId, value: fieldValue.value })
      .from(fieldValue)
      .where(eq(fieldValue.fieldId, fieldId))
      .all()
      .filter((row) => fold(row.value).includes(wanted))
      .map((row) => row.id);
    conditions.push(inList(sql`${asset.id}`, ids));
  } else if (fieldIs) conditions.push(sql`${value} = ${fieldIs}`);
  return and(...conditions);
}

/** Sorts assets by one of these fields. Those without anything in it come last. */
export function byField(db: Tx, householdId: string, fieldId: string): SQL[] {
  const field = listFields(db, nobody(householdId)).find((f) => f.id === fieldId);
  if (!field) return [];
  const value = contentOf(fieldId);
  const order = () => {
    switch (field.type) {
      case 'number':
        return sql`cast(${value} as real)`;
      case 'yesNo':
        return sql`${value} = 'false'`;
      case 'choice':
        // In the order in which the household lists them.
        return sql`(select key from json_each(${JSON.stringify(field.choices.map((c) => c.id))}) where json_each.value = ${value})`;
      default:
        return sql`lower(${value})`;
    }
  };
  return [sql`${value} is null`, order()];
}
