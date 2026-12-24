import { and, asc, count, eq, isNull, max, notExists, sql } from 'drizzle-orm';
import type {
  AssetStatus,
  Category,
  CategoryInput,
  StatusInput,
  Tag,
} from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
import type { Db, Tx } from '../db/client.ts';
import {
  asset,
  category,
  type customField,
  fieldCategory,
  household,
  status,
  tag,
  tagging,
} from '../db/schema.ts';
import { AppError, notFound, staleVersion, unknownReference } from '../errors.ts';
import { type Actor, recordAudit } from './audit.ts';
import { byName } from './locations.ts';
import { nobody, type Viewer, viewing, visibleTo } from './visibility.ts';

/*
 * The lists that assets choose from: categories, statuses and tags. Every household starts with
 * these and can change all of them.
 */
const STATUSES: StatusInput[] = [
  { name: 'In use', isGone: false },
  { name: 'Stored away', isGone: false },
  { name: 'On order', isGone: false },
  { name: 'Needs repair', isGone: false },
  { name: 'Missing', isGone: false },
  { name: 'Sold', isGone: true },
  { name: 'Given away', isGone: true },
  { name: 'Thrown away', isGone: true },
];
const CATEGORIES: Record<string, string[]> = {
  Appliances: ['Kitchen appliances', 'Laundry and cleaning', 'Heating and cooling'],
  Clothing: [],
  Consumables: ['Batteries', 'Cleaning supplies', 'Filters and spare parts'],
  Documents: [],
  Electronics: ['Audio and video', 'Cameras', 'Computers', 'Networking', 'Phones and tablets'],
  Furniture: [],
  'Garden and outdoors': [],
  'Jewellery and valuables': [],
  'Kitchen and dining': [],
  'Sports and hobbies': [],
  Tools: ['Garden tools', 'Hand tools', 'Power tools'],
  'Toys and games': [],
  Vehicles: [],
};

export function addDefaultLists(tx: Tx, householdId: string): void {
  tx.insert(status)
    .values(STATUSES.map((item, position) => ({ ...item, position, householdId })))
    .run();
  for (const [name, children] of Object.entries(CATEGORIES)) {
    const parent = tx.insert(category).values({ householdId, name }).returning().get();
    for (const child of children) {
      tx.insert(category).values({ householdId, name: child, parentId: parent.id }).run();
    }
  }
}

/** Households from version 0.1 have no lists yet. A household always keeps at least one status. */
export function addMissingLists(db: Db): void {
  db.transaction((tx) => {
    const without = tx
      .select({ id: household.id })
      .from(household)
      .where(notExists(tx.select().from(status).where(eq(status.householdId, household.id))))
      .all();
    for (const { id } of without) addDefaultLists(tx, id);
  });
}

/** How many assets somebody can see with each value of a column, leaving out the trash. */
function usage(tx: Tx, viewer: Viewer, column: typeof asset.categoryId | typeof asset.statusId) {
  return new Map(
    tx
      .select({ id: column, n: count() })
      .from(asset)
      .where(and(visibleTo(viewer), isNull(asset.deletedAt)))
      .groupBy(column)
      .all()
      .map(({ id, n }) => [id, n]),
  );
}

// Categories -----------------------------------------------------------------

export function listCategories(db: Tx, viewer: Viewer): Category[] {
  const counts = usage(db, viewer, asset.categoryId);
  return db
    .select()
    .from(category)
    .where(eq(category.householdId, viewer.householdId))
    .all()
    .map(({ id, parentId, name, version }) => ({
      id,
      parentId,
      name,
      version,
      assetCount: counts.get(id) ?? 0,
    }))
    .toSorted(byName);
}

function getCategory(tx: Tx, viewer: Viewer, categoryId: string): Category {
  const found = listCategories(tx, viewer).find((c) => c.id === categoryId);
  if (!found) throw notFound('That category');
  return found;
}

/** A parent has to be a category of this household that is not a subcategory itself. */
function assertParent(tx: Tx, householdId: string, parentId: string | null, own?: string): void {
  if (parentId === null) return;
  const all = listCategories(tx, nobody(householdId));
  const parent = all.find((c) => c.id === parentId);
  if (!parent || parent.parentId !== null) throw unknownReference('parentId');
  if (own && (parentId === own || all.some((c) => c.parentId === own))) {
    throw new AppError('inside_itself', 'A category with subcategories has to stay at the top.', {
      parentId: 'inside_itself',
    });
  }
}

export function createCategory(
  db: Db,
  actor: Actor,
  householdId: string,
  input: CategoryInput,
): Category {
  return db.transaction((tx) => addCategory(tx, actor, householdId, input));
}

/** The same, as a part of something bigger that may already have chosen the ID. */
export function addCategory(
  tx: Tx,
  actor: Actor,
  householdId: string,
  input: CategoryInput & { id?: string },
): Category {
  assertParent(tx, householdId, input.parentId);
  const { id, name } = tx
    .insert(category)
    .values({ ...input, householdId })
    .returning()
    .get();
  const target = { type: 'category', id, name };
  recordAudit(tx, { householdId, actor, action: 'category.created', target });
  return getCategory(tx, viewing(householdId, actor), id);
}

export function updateCategory(
  db: Db,
  actor: Actor,
  householdId: string,
  categoryId: string,
  input: CategoryInput & { version: number },
): Category {
  return db.transaction((tx) => {
    const before = getCategory(tx, viewing(householdId, actor), categoryId);
    if (before.version !== input.version) throw staleVersion();
    if (input.parentId !== before.parentId) {
      assertParent(tx, householdId, input.parentId, categoryId);
    }
    tx.update(category)
      .set({ ...input, version: input.version + 1 })
      .where(eq(category.id, categoryId))
      .run();
    const target = { type: 'category', id: categoryId, name: input.name };
    recordAudit(tx, { householdId, actor, action: 'category.updated', target });
    return getCategory(tx, viewing(householdId, actor), categoryId);
  });
}

/** Its assets go to the category above it, if there is one. Its subcategories move to the top. */
export function deleteCategory(
  db: Db,
  actor: Actor,
  householdId: string,
  categoryId: string,
): void {
  db.transaction((tx) => {
    const { parentId, name } = getCategory(tx, viewing(householdId, actor), categoryId);
    tx.update(asset).set({ categoryId: parentId }).where(eq(asset.categoryId, categoryId)).run();
    tx.update(category).set({ parentId: null }).where(eq(category.parentId, categoryId)).run();
    if (parentId) {
      // The assets that move up take the fields of this category along.
      const fields = tx
        .select()
        .from(fieldCategory)
        .where(eq(fieldCategory.categoryId, categoryId))
        .all();
      for (const { fieldId } of fields) {
        const row = { fieldId, categoryId: parentId };
        tx.insert(fieldCategory).values(row).onConflictDoNothing().run();
      }
    }
    tx.delete(category).where(eq(category.id, categoryId)).run();
    const target = { type: 'category', id: categoryId, name };
    recordAudit(tx, { householdId, actor, action: 'category.deleted', target });
  });
}

// Statuses -------------------------------------------------------------------

export function listStatuses(db: Tx, viewer: Viewer): AssetStatus[] {
  const counts = usage(db, viewer, asset.statusId);
  return db
    .select()
    .from(status)
    .where(eq(status.householdId, viewer.householdId))
    .orderBy(asc(status.position), asc(status.id))
    .all()
    .map(({ id, name, isGone, version }) => ({
      id,
      name,
      isGone,
      version,
      assetCount: counts.get(id) ?? 0,
    }));
}

function getStatus(tx: Tx, viewer: Viewer, statusId: string): AssetStatus {
  const found = listStatuses(tx, viewer).find((s) => s.id === statusId);
  if (!found) throw notFound('That status');
  return found;
}

export function createStatus(
  db: Db,
  actor: Actor,
  householdId: string,
  input: StatusInput,
): AssetStatus {
  return db.transaction((tx) => {
    const last = tx
      .select({ position: max(status.position) })
      .from(status)
      .where(eq(status.householdId, householdId))
      .get();
    const { id, name } = tx
      .insert(status)
      .values({ ...input, householdId, position: (last?.position ?? -1) + 1 })
      .returning()
      .get();
    const target = { type: 'status', id, name };
    recordAudit(tx, { householdId, actor, action: 'status.created', target });
    return getStatus(tx, viewing(householdId, actor), id);
  });
}

export function updateStatus(
  db: Db,
  actor: Actor,
  householdId: string,
  statusId: string,
  input: StatusInput & { version: number },
): AssetStatus {
  return db.transaction((tx) => {
    const before = getStatus(tx, viewing(householdId, actor), statusId);
    if (before.version !== input.version) throw staleVersion();
    tx.update(status)
      .set({ ...input, version: input.version + 1 })
      .where(eq(status.id, statusId))
      .run();
    const target = { type: 'status', id: statusId, name: input.name };
    recordAudit(tx, { householdId, actor, action: 'status.updated', target });
    return getStatus(tx, viewing(householdId, actor), statusId);
  });
}

/** Assets that had it get `replaceWith`, or the first one left. */
export function deleteStatus(
  db: Db,
  actor: Actor,
  householdId: string,
  statusId: string,
  replaceWith?: string,
): void {
  db.transaction((tx) => {
    const { name } = getStatus(tx, viewing(householdId, actor), statusId);
    const others = listStatuses(tx, nobody(householdId)).filter((s) => s.id !== statusId);
    if (others.length === 0) {
      throw new AppError('last_status', 'A household needs at least one status.');
    }
    const next = replaceWith ? others.find((s) => s.id === replaceWith) : others[0];
    if (!next) throw unknownReference('replaceWith');
    tx.update(asset).set({ statusId: next.id }).where(eq(asset.statusId, statusId)).run();
    tx.delete(status).where(eq(status.id, statusId)).run();
    recordAudit(tx, {
      householdId,
      actor,
      action: 'status.deleted',
      target: { type: 'status', id: statusId, name },
      detail: { replacedWith: next.name },
    });
  });
}

/** Puts the statuses or custom fields of a household in this order. */
export function setOrder(
  db: Db,
  table: typeof status | typeof customField,
  householdId: string,
  ids: string[],
): void {
  db.transaction((tx) => {
    const now = tx
      .select({ id: table.id })
      .from(table)
      .where(eq(table.householdId, householdId))
      .orderBy(asc(table.position), asc(table.id))
      .all()
      .map((row) => row.id);
    if (ids.some((id) => !now.includes(id))) throw unknownReference('ids');
    for (const [position, id] of [...new Set([...ids, ...now])].entries()) {
      tx.update(table).set({ position }).where(eq(table.id, id)).run();
    }
  });
}

// Tags -----------------------------------------------------------------------

/** A tag that is only on somebody else's private assets does not show, whatever it says. */
export function listTags(db: Tx, viewer: Viewer): Tag[] {
  return db
    .select({
      id: tag.id,
      name: tag.name,
      assetCount: sql<number>`count(case when ${asset.deletedAt} is null then 1 end)`,
    })
    .from(tag)
    .innerJoin(tagging, eq(tagging.tagId, tag.id))
    .innerJoin(asset, eq(asset.id, tagging.assetId))
    .where(visibleTo(viewer))
    .groupBy(tag.id)
    .all()
    .toSorted(byName);
}

/** Tags appear when somebody first types them and go away with the last asset that has them. */
export function setTags(tx: Tx, householdId: string, assetId: string, names: string[]): void {
  tx.delete(tagging).where(eq(tagging.assetId, assetId)).run();
  addTags(tx, householdId, assetId, names, tagIds(tx, householdId));
  removeUnusedTags(tx, householdId);
}

/** The household's tags by name, for `addTags`. */
export function tagIds(tx: Tx, householdId: string): Map<string, string> {
  const rows = tx.select().from(tag).where(eq(tag.householdId, householdId)).all();
  return new Map(rows.map((row) => [fold(row.name), row.id]));
}

/** For a new asset, which has none yet. Tags that are new go in `existing` as well. */
export function addTags(
  tx: Tx,
  householdId: string,
  assetId: string,
  names: string[],
  existing: Map<string, string>,
): void {
  const wanted = new Set<string>();
  for (const name of names) {
    let id = existing.get(fold(name));
    if (!id) {
      id = tx.insert(tag).values({ householdId, name }).returning().get().id;
      existing.set(fold(name), id);
    }
    wanted.add(id);
  }
  for (const tagId of wanted) tx.insert(tagging).values({ assetId, tagId }).run();
}

export function removeUnusedTags(tx: Tx, householdId: string): void {
  tx.delete(tag)
    .where(
      and(
        eq(tag.householdId, householdId),
        sql`${tag.id} not in (select ${tagging.tagId} from ${tagging})`,
      ),
    )
    .run();
}
