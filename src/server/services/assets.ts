import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { decimals } from '../../shared/money.ts';
import {
  type Asset,
  type AssetFilters,
  type AssetInput,
  type AssetQuery,
  type AssetSort,
  type AssetSummary,
  type BulkChange,
  type CreateAsset,
  type MoveAsset,
  NONE,
  type Stock,
  TRASH_DAYS,
} from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import {
  asset,
  auditLog,
  category,
  coOwner,
  household,
  person,
  share,
  status,
  stock,
  tag,
  tagging,
  valuation,
} from '../db/schema.ts';
import { AppError, notFound, staleVersion, unknownReference } from '../errors.ts';
import { type Actor, recordAudit, SYSTEM_ACTOR } from './audit.ts';
import {
  byField,
  describeFieldChanges,
  fieldValuesOf,
  readFieldValues,
  setFieldValues,
  whereField,
} from './fields.ts';
import { filesOf, photosOf } from './files.ts';
import { coveredBy, insure } from './insurance.ts';
import { belongingTo } from './links.ts';
import { addTags, removeUnusedTags, setTags, tagIds } from './lists.ts';
import { assertLocation, insideOf, locationPath } from './locations.ts';
import { indexAsset, inList, isGone, matches, searchText } from './search.ts';
import { saveValuation, today, valuationsOf } from './values.ts';
import { type Viewer, viewing, visibleTo } from './visibility.ts';

type Row = typeof asset.$inferSelect;
interface Scope {
  householdId: string;
  actor: Actor;
}

// Reading --------------------------------------------------------------------

function stockOf(tx: Tx, assetId: string) {
  return tx.select().from(stock).where(eq(stock.assetId, assetId)).orderBy(asc(stock.id)).all();
}

const toStock = ({ locationId, quantity, spot }: Stock): Stock => ({ locationId, quantity, spot });

function toSummary(row: Row, places: Stock[], photoId: string | null): AssetSummary {
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    assetTag: row.assetTag,
    brand: row.brand,
    model: row.model,
    categoryId: row.categoryId,
    statusId: row.statusId,
    ownerId: row.ownerId,
    tracking: row.tracking,
    unit: row.unit,
    minQuantity: row.minQuantity,
    homeLocationId: row.homeLocationId,
    stock: places.map(toStock),
    photoId,
    archived: row.archivedAt !== null,
    isPrivate: row.privateTo !== null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    version: row.version,
  };
}

/** What is private to somebody else is answered like something that does not exist. */
export function getRow(tx: Tx, viewer: Viewer, assetId: string): Row {
  const row = tx
    .select()
    .from(asset)
    .where(and(visibleTo(viewer), eq(asset.id, assetId)))
    .get();
  if (!row) throw notFound('That asset');
  return row;
}

/** An asset in the trash can be looked at and put back, but not changed. */
export function getEditableRow(tx: Tx, viewer: Viewer, assetId: string): Row {
  const row = getRow(tx, viewer, assetId);
  if (row.deletedAt) throw notFound('That asset');
  return row;
}

export function getAsset(db: Tx, viewer: Viewer, assetId: string): Asset {
  const row = getRow(db, viewer, assetId);
  const tags = db
    .select({ name: tag.name })
    .from(tagging)
    .innerJoin(tag, eq(tag.id, tagging.tagId))
    .where(eq(tagging.assetId, assetId))
    .orderBy(tag.name)
    .all();
  const others = db.select().from(coOwner).where(eq(coOwner.assetId, assetId)).all();
  const files = filesOf(db, assetId);
  const photo = files.find((file) => file.kind === 'photo');
  return {
    ...toSummary(row, stockOf(db, assetId), photo?.id ?? null),
    description: row.description,
    condition: row.condition,
    manufacturer: row.manufacturer,
    serialNumber: row.serialNumber,
    barcode: row.barcode,
    tags: tags.map((t) => t.name),
    coOwnerIds: others.map((o) => o.personId),
    currency: row.currency,
    purchaseDate: row.purchaseDate,
    purchasePrice: row.purchasePrice,
    retailer: row.retailer,
    currentValue: row.currentValue,
    valuations: valuationsOf(db, assetId),
    replacementValue: row.replacementValue,
    depreciation: row.depreciation,
    warrantyUntil: row.warrantyUntil,
    disposedOn: row.disposedOn,
    disposalValue: row.disposalValue,
    notes: row.notes,
    fields: fieldValuesOf(db, assetId),
    files,
    isYours: row.addedBy !== null && row.addedBy === viewer.userId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const total = sql<number>`(select coalesce(sum(${stock.quantity}), 0) from ${stock} where ${stock.assetId} = ${asset.id})`;

function filters(db: Tx, viewer: Viewer, query: AssetQuery): (SQL | undefined)[] {
  const { householdId } = viewer;
  const { view, locationId, inside, categoryId, statusId, ownerId, low } = query;
  const here = (condition: SQL) =>
    sql`${asset.id} in (select ${stock.assetId} from ${stock} where ${stock.householdId} = ${householdId} and ${condition})`;
  return [
    visibleTo(viewer),
    query.isPrivate ? isNotNull(asset.privateTo) : undefined,
    view === 'trash' ? isNotNull(asset.deletedAt) : isNull(asset.deletedAt),
    view === 'archived' ? isNotNull(asset.archivedAt) : undefined,
    view === 'current' || view === 'gone' ? isNull(asset.archivedAt) : undefined,
    view === 'gone' ? isGone : undefined,
    // Choosing a status such as "Sold" is a clear enough wish to see what was sold.
    view === 'current' && !statusId ? sql`not ${isGone}` : undefined,
    locationId === undefined
      ? undefined
      : locationId === NONE
        ? here(sql`${stock.locationId} is null`)
        : inside
          ? here(sql`${stock.locationId} in ${insideOf([locationId])}`)
          : here(sql`${stock.locationId} = ${locationId}`),
    categoryId === undefined
      ? undefined
      : categoryId === NONE
        ? isNull(asset.categoryId)
        : sql`${asset.categoryId} in (select ${category.id} from ${category} where ${category.id} = ${categoryId} or ${category.parentId} = ${categoryId})`,
    statusId ? eq(asset.statusId, statusId) : undefined,
    ownerId === undefined
      ? undefined
      : ownerId === NONE
        ? isNull(asset.ownerId)
        : sql`(${asset.ownerId} = ${ownerId} or ${asset.id} in (select ${coOwner.assetId} from ${coOwner} where ${coOwner.personId} = ${ownerId}))`,
    query.tag
      ? sql`${asset.id} in (select ${tagging.assetId} from ${tagging} join ${tag} on ${tag.id} = ${tagging.tagId} where lower(${tag.name}) = lower(${query.tag}))`
      : undefined,
    low ? sql`${asset.minQuantity} is not null and ${total} <= ${asset.minQuantity}` : undefined,
    query.policyId ? coveredBy(db, householdId, query.policyId) : undefined,
    whereField(db, householdId, query),
    ...matches(db, householdId, query.q),
  ];
}

/** The same as `estimate` in `shared/value.ts`, for sorting. */
const estimated = (() => {
  const from = (key: string) => sql`json_extract(${asset.depreciation}, ${`$.${key}`})`;
  const price = asset.purchasePrice;
  const years = sql`max(0, (julianday('now') - julianday(${asset.purchaseDate})) / 365.25)`;
  return sql`max(min(${from('residual')}, ${price}), case ${from('method')}
    when 'straight' then ${price} - (${price} - ${from('residual')}) * min(1, ${years} / ${from('years')})
    when 'declining' then ${price} * pow(1 - ${from('rate')} / 100.0, ${years}) end)`;
})();

const ORDER = {
  name: [asc(sql`lower(${asset.name})`)],
  newest: [desc(asset.number)],
  updated: [desc(asset.updatedAt)],
  value: [desc(sql`coalesce(${asset.currentValue}, ${estimated}, ${asset.purchasePrice}, -1)`)],
  number: [asc(asset.number)],
} satisfies Record<AssetSort, SQL[]>;

function order(db: Tx, householdId: string, sort: AssetFilters['sort'] = 'name'): SQL[] {
  if (sort in ORDER) return ORDER[sort as AssetSort];
  // By name among those with the same in it.
  return [...byField(db, householdId, sort.slice('field:'.length)), ...ORDER.name];
}

export function listAssets(
  db: Tx,
  viewer: Viewer,
  query: AssetQuery,
): { assets: AssetSummary[]; total: number } {
  const where = and(...filters(db, viewer, query));
  const rows = db
    .select()
    .from(asset)
    .where(where)
    .orderBy(...order(db, viewer.householdId, query.sort), asc(asset.id))
    .limit(query.limit)
    .offset(query.offset)
    .all();
  return {
    assets: toSummaries(db, rows),
    total: db.select({ n: count() }).from(asset).where(where).get()?.n ?? 0,
  };
}

/** For lists of assets that come from somewhere else. Leaves out what does not exist. */
export function summariesOf(db: Tx, viewer: Viewer, ids: string[]): AssetSummary[] {
  const rows = db
    .select()
    .from(asset)
    .where(and(visibleTo(viewer), inList(sql`${asset.id}`, ids)))
    .orderBy(asc(asset.number))
    .all();
  return toSummaries(db, rows);
}

function toSummaries(db: Tx, rows: Row[]): AssetSummary[] {
  const places = new Map<string, Stock[]>();
  const found = db
    .select()
    .from(stock)
    .where(
      inList(
        sql`${stock.assetId}`,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(stock.id))
    .all();
  for (const row of found) places.set(row.assetId, [...(places.get(row.assetId) ?? []), row]);
  const photos = photosOf(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((row) => toSummary(row, places.get(row.id) ?? [], photos.get(row.id) ?? null));
}

/** The same assets with everything about them. For an export, which asks for a page at a time. */
export function exportAssets(
  db: Tx,
  viewer: Viewer,
  query: AssetQuery,
): { assets: Asset[]; total: number } {
  const page = listAssets(db, viewer, query);
  return { ...page, assets: page.assets.map(({ id }) => getAsset(db, viewer, id)) };
}

// Checking and preparing -----------------------------------------------------

/** Refuses anything from another household, and anything that does not exist. */
export function assertReferences(tx: Tx, householdId: string, input: Partial<AssetInput>): void {
  const known = (table: typeof category | typeof status | typeof person, id: string) =>
    tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.householdId, householdId), eq(table.id, id)))
      .get() !== undefined;
  if (input.categoryId && !known(category, input.categoryId)) throw unknownReference('categoryId');
  if (input.statusId && !known(status, input.statusId)) throw unknownReference('statusId');
  if (input.ownerId && !known(person, input.ownerId)) throw unknownReference('ownerId');
  for (const id of input.coOwnerIds ?? []) {
    if (!known(person, id)) throw unknownReference('coOwnerIds');
  }
  assertLocation(tx, householdId, input.homeLocationId ?? null, 'homeLocationId');
}

/** Also when the other one is private. Two cannot share a tag, and this says no more than that. */
function assertTagIsFree(tx: Tx, householdId: string, assetTag: string, own?: string): void {
  if (!assetTag) return;
  const other = tx
    .select({ id: asset.id })
    .from(asset)
    .where(and(eq(asset.householdId, householdId), eq(asset.assetTag, assetTag)))
    .get();
  if (other && other.id !== own) {
    throw new AppError('tag_taken', 'Another asset already has this asset tag.', {
      assetTag: 'tag_taken',
    });
  }
}

function firstStatus(tx: Tx, householdId: string): string {
  const row = tx
    .select({ id: status.id })
    .from(status)
    .where(eq(status.householdId, householdId))
    .orderBy(asc(status.position), asc(status.id))
    .get();
  if (!row) throw new Error('This household has no statuses');
  return row.id;
}

/** Everything except tags, co-owners and custom fields, which have tables of their own. */
function columns(tx: Tx, householdId: string, input: AssetInput, before?: Row) {
  const currency =
    input.currency ??
    before?.currency ??
    tx
      .select({ currency: household.currency })
      .from(household)
      .where(eq(household.id, householdId))
      .get()?.currency ??
    'USD';
  const { tags: _, coOwnerIds: __, fields: ___, ...rest } = input;
  return {
    ...rest,
    currency,
    statusId: input.statusId ?? before?.statusId ?? firstStatus(tx, householdId),
  };
}

function addCoOwners(tx: Tx, assetId: string, ownerId: string | null, personIds: string[]): void {
  for (const personId of new Set(personIds)) {
    if (personId !== ownerId) tx.insert(coOwner).values({ assetId, personId }).run();
  }
}

// Changing -------------------------------------------------------------------

/** For the history. What is private stays private there as well. */
export const targetOf = ({ id, name, privateTo }: Pick<Row, 'id' | 'name' | 'privateTo'>) => ({
  type: 'asset',
  id,
  name,
  privateTo,
});

export const touch = (tx: Tx, assetId: string, change: Partial<Row> = {}) =>
  tx
    .update(asset)
    .set({ ...change, version: sql`${asset.version} + 1` })
    .where(eq(asset.id, assetId))
    .run();

export function createAsset(db: Db, actor: Actor, householdId: string, input: CreateAsset): Asset {
  return db.transaction((tx) => {
    assertReferences(tx, householdId, input);
    assertLocation(tx, householdId, input.stock.locationId, 'stock.locationId');
    assertTagIsFree(tx, householdId, input.assetTag);
    const id = insertAsset(
      tx,
      { householdId, actor },
      { ...input, fields: readFieldValues(tx, householdId, input.fields) },
      { to: locationPath(tx, input.stock.locationId) },
    );
    return getAsset(tx, viewing(householdId, actor), id);
  });
}

function nextNumber(tx: Tx, householdId: string): number {
  const counter = tx
    .update(household)
    .set({ nextAssetNumber: sql`${household.nextAssetNumber} + 1` })
    .where(eq(household.id, householdId))
    .returning({ next: household.nextAssetNumber })
    .get();
  return (counter?.next ?? 2) - 1;
}

/** New assets get numbers above this one from now on. */
export function skipNumbers(tx: Tx, householdId: string, upTo: number): void {
  tx.update(household)
    .set({ nextAssetNumber: sql`max(${household.nextAssetNumber}, ${upTo} + 1)` })
    .where(eq(household.id, householdId))
    .run();
}

/** Adds an asset that has been checked before, and gives its ID. */
export function insertAsset(
  tx: Tx,
  { householdId, actor }: Scope,
  { stock: place, isPrivate, ...input }: CreateAsset,
  /** What its history says about where it comes from. */
  detail: Record<string, unknown>,
  {
    tags = tagIds(tx, householdId),
    number,
  }: {
    /** Saves looking them up for each of many assets. */
    tags?: Map<string, string>;
    /** One that is free, instead of the next one. */
    number?: number | null;
  } = {},
): string {
  const single = input.tracking === 'single';
  const values = {
    ...columns(tx, householdId, input),
    homeLocationId: single ? (input.homeLocationId ?? place.locationId) : null,
    householdId,
    number: number ?? nextNumber(tx, householdId),
  };
  const row = tx
    .insert(asset)
    .values({
      ...values,
      searchText: searchText(values, []),
      addedBy: actor.id,
      privateTo: isPrivate ? actor.id : null,
    })
    .returning()
    .get();
  tx.insert(stock)
    .values({ ...place, quantity: single ? 1 : place.quantity, assetId: row.id, householdId })
    .run();
  addTags(tx, householdId, row.id, input.tags, tags);
  addCoOwners(tx, row.id, input.ownerId, input.coOwnerIds);
  if (input.currentValue !== null) {
    const day = today(tx, householdId);
    saveValuation(tx, row.id, { day, amount: input.currentValue, note: '' });
  }
  if (Object.keys(input.fields).length > 0) {
    setFieldValues(tx, row.id, input.fields);
    indexAsset(tx, row.id);
  }
  const target = targetOf(row);
  recordAudit(tx, { householdId, actor, action: 'asset.created', target, detail });
  return row.id;
}

/** These have their own lines in the history, or none at all. */
const NOT_DETAILS = new Set(
  'stock version updatedAt archived deletedAt fields valuations files photoId'.split(' '),
);

/** What changed, in words that still make sense after a person or category is gone. */
function describeChanges(
  tx: Tx,
  householdId: string,
  before: Asset,
  after: Asset,
): Record<string, unknown> {
  const nameIn = (table: typeof category | typeof status | typeof person, id: string | null) =>
    id
      ? (tx.select({ name: table.name }).from(table).where(eq(table.id, id)).get()?.name ?? null)
      : null;
  const show = (of: Asset, key: keyof AssetInput): unknown => {
    if (key === 'categoryId') return nameIn(category, of.categoryId);
    if (key === 'statusId') return nameIn(status, of.statusId);
    if (key === 'ownerId') return nameIn(person, of.ownerId);
    if (key === 'coOwnerIds') return of.coOwnerIds.map((id) => nameIn(person, id)).toSorted();
    if (key === 'homeLocationId') return locationPath(tx, of.homeLocationId);
    return of[key];
  };
  const keys = Object.keys(before).filter((key) => !NOT_DETAILS.has(key)) as (keyof AssetInput)[];
  const changes: Record<string, unknown> = {};
  for (const key of keys) {
    const [from, to] = [show(before, key), show(after, key)];
    if (JSON.stringify(from) === JSON.stringify(to)) continue;
    // Long texts would fill the history, so it only says that they changed.
    const long = key === 'description' || key === 'notes';
    changes[key] = long ? {} : { from, to };
  }
  return { ...changes, ...describeFieldChanges(tx, householdId, before.fields, after.fields) };
}

export function updateAsset(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  { version, ...input }: AssetInput & { version: number },
): Asset {
  const viewer = viewing(householdId, actor);
  return db.transaction((tx) => {
    const row = getEditableRow(tx, viewer, assetId);
    if (row.version !== version) throw staleVersion();
    assertReferences(tx, householdId, input);
    assertTagIsFree(tx, householdId, input.assetTag, assetId);
    const fields = readFieldValues(tx, householdId, input.fields);
    const before = getAsset(tx, viewer, assetId);
    if (input.tracking === 'single' && row.tracking === 'quantity') {
      // One item cannot be in two places, or be there three times.
      const [only, ...more] = before.stock;
      if (more.length > 0 || only?.quantity !== 1) {
        throw new AppError('validation', 'Only a quantity of 1 in one location can be one item.', {
          tracking: 'Quantity is not 1',
        });
      }
    }
    tx.update(asset)
      .set({
        ...columns(tx, householdId, input, row),
        homeLocationId: input.tracking === 'single' ? input.homeLocationId : null,
        version: version + 1,
      })
      .where(eq(asset.id, assetId))
      .run();
    setTags(tx, householdId, assetId, input.tags);
    tx.delete(coOwner).where(eq(coOwner.assetId, assetId)).run();
    addCoOwners(tx, assetId, input.ownerId, input.coOwnerIds);
    // "100" stays "100" when somebody corrects the currency, as it does in the form.
    const scale = 10 ** (decimals(input.currency ?? row.currency) - decimals(row.currency));
    if (scale !== 1) {
      tx.update(valuation)
        .set({ amount: sql`cast(round(${valuation.amount} * ${scale}) as integer)` })
        .where(eq(valuation.assetId, assetId))
        .run();
    }
    if (input.currentValue !== null && input.currentValue !== row.currentValue) {
      const day = today(tx, householdId);
      saveValuation(tx, assetId, { day, amount: input.currentValue, note: '' });
    }
    setFieldValues(tx, assetId, fields);
    indexAsset(tx, assetId);
    const after = getAsset(tx, viewer, assetId);
    const changes = describeChanges(tx, householdId, before, after);
    if (Object.keys(changes).length > 0) {
      recordAudit(tx, {
        householdId,
        actor,
        action: 'asset.updated',
        target: targetOf({ ...row, name: after.name }),
        detail: { changes, currency: after.currency },
      });
    }
    return after;
  });
}

const sameLocation = (locationId: string | null) => (row: Stock) => row.locationId === locationId;

function move(tx: Tx, { householdId, actor }: Scope, assetId: string, input: MoveAsset): void {
  const row = getEditableRow(tx, viewing(householdId, actor), assetId);
  const places = stockOf(tx, assetId);
  const source =
    input.from === undefined && places.length === 1
      ? places[0]
      : places.find(sameLocation(input.from ?? null));
  // Somebody else may have moved it since this page was opened.
  if (!source) throw staleVersion();
  const quantity = row.tracking === 'single' ? 1 : (input.quantity ?? source.quantity);
  if (quantity > source.quantity) {
    throw new AppError('validation', 'There are not that many there.', { quantity: 'Too many' });
  }
  const { to, spot } = input;
  const home = row.tracking === 'single' && input.makeHome ? { homeLocationId: to } : {};
  if (to === source.locationId) {
    tx.update(stock).set({ spot }).where(eq(stock.id, source.id)).run();
    touch(tx, assetId, home);
    if (spot !== source.spot) {
      const detail = { changes: { spot: { from: source.spot, to: spot } } };
      const target = targetOf(row);
      recordAudit(tx, { householdId, actor, action: 'asset.updated', target, detail });
    }
    return;
  }
  const existing = places.find(sameLocation(to));
  const everything = quantity === source.quantity;
  if (existing) {
    tx.update(stock)
      .set({ quantity: existing.quantity + quantity, ...(spot && { spot }) })
      .where(eq(stock.id, existing.id))
      .run();
    if (everything) tx.delete(stock).where(eq(stock.id, source.id)).run();
  } else if (everything) {
    tx.update(stock).set({ locationId: to, spot }).where(eq(stock.id, source.id)).run();
  } else tx.insert(stock).values({ householdId, assetId, locationId: to, quantity, spot }).run();
  if (!everything) {
    tx.update(stock)
      .set({ quantity: source.quantity - quantity })
      .where(eq(stock.id, source.id))
      .run();
  }
  touch(tx, assetId, home);
  recordAudit(tx, {
    householdId,
    actor,
    action: 'asset.moved',
    target: targetOf(row),
    detail: {
      from: locationPath(tx, source.locationId),
      to: locationPath(tx, to),
      ...(row.tracking === 'quantity' && { quantity, unit: row.unit }),
    },
  });
}

const AS_A_WHOLE = { quantity: null, spot: '', together: false };

export function moveAsset(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  input: MoveAsset,
): Asset {
  const viewer = viewing(householdId, actor);
  return db.transaction((tx) => {
    const { homeLocationId } = getEditableRow(tx, viewer, assetId);
    assertLocation(tx, householdId, input.to, 'to');
    const [from, ...others] = stockOf(tx, assetId);
    const goes = input.together && from && others.length === 0 && input.quantity === null;
    const related = goes ? belongingTo(tx, viewer, assetId) : [];
    const visiting = homeLocationId !== null && homeLocationId !== from?.locationId;
    move(tx, { householdId, actor }, assetId, input);
    for (const id of related) {
      const [place, ...more] = stockOf(tx, id);
      // What is somewhere else was not standing next to it, so it stays there.
      if (!place || more.length > 0 || place.locationId !== from?.locationId) continue;
      // So does what belongs where the main one was only for a while.
      if (visiting && getRow(tx, viewer, id).homeLocationId === place.locationId) continue;
      const { to, makeHome } = input;
      move(tx, { householdId, actor }, id, { ...AS_A_WHOLE, to, makeHome });
    }
    return getAsset(tx, viewer, assetId);
  });
}

/** Says how many there are in each location, for things that are used up and bought again. */
export function setStock(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  input: { stock: Stock[]; version: number },
): Asset {
  const viewer = viewing(householdId, actor);
  return db.transaction((tx) => {
    const row = getEditableRow(tx, viewer, assetId);
    if (row.version !== input.version) throw staleVersion();
    if (row.tracking === 'single') {
      throw new AppError('validation', 'One item has no quantity to change.', {
        stock: 'Not a quantity',
      });
    }
    if (new Set(input.stock.map((s) => s.locationId)).size < input.stock.length) {
      throw new AppError('validation', 'Each location can be listed only once.', {
        stock: 'Listed twice',
      });
    }
    for (const { locationId } of input.stock) {
      assertLocation(tx, householdId, locationId, 'stock');
    }
    const add = (rows: Stock[]) => rows.reduce((n, s) => n + s.quantity, 0);
    const from = add(stockOf(tx, assetId));
    tx.delete(stock).where(eq(stock.assetId, assetId)).run();
    tx.insert(stock)
      .values(input.stock.map((s) => ({ ...s, assetId, householdId })))
      .run();
    touch(tx, assetId);
    recordAudit(tx, {
      householdId,
      actor,
      action: 'asset.stock_changed',
      target: targetOf(row),
      detail: { from, to: add(input.stock), unit: row.unit },
    });
    return getAsset(tx, viewer, assetId);
  });
}

/**
 * Only whoever added something can hide it, so that nobody takes what belongs to all out of sight.
 * Its past goes with it, or the household's activity would still say what it is. Afterwards that
 * past stays theirs: the others see what happens from the day it is shown to them.
 */
function setPrivacy(tx: Tx, { householdId, actor }: Scope, row: Row, isPrivate: boolean): void {
  if (isPrivate === (row.privateTo !== null)) return;
  if (isPrivate && row.addedBy !== actor.id) {
    throw new AppError('not_yours', 'Only whoever added something can make it private.');
  }
  const privateTo = isPrivate ? actor.id : null;
  touch(tx, row.id, { privateTo });
  if (isPrivate) {
    tx.delete(share).where(eq(share.assetId, row.id)).run();
    tx.update(auditLog)
      .set({ privateTo })
      .where(
        and(
          eq(auditLog.householdId, householdId),
          isNull(auditLog.privateTo),
          // Also where the history of another asset says that the two were linked.
          or(
            eq(auditLog.targetId, row.id),
            and(
              inArray(auditLog.action, ['asset.linked', 'asset.unlinked']),
              sql`json_extract(${auditLog.detail}, '$.otherId') = ${row.id}`,
            ),
          ),
        ),
      )
      .run();
  }
  const action = isPrivate ? 'asset.hidden' : 'asset.shown';
  recordAudit(tx, { householdId, actor, action, target: targetOf({ ...row, privateTo }) });
}

function changeOne(tx: Tx, scope: Scope, assetId: string, change: BulkChange): void {
  const { householdId, actor } = scope;
  const viewer = viewing(householdId, actor);
  if (change.action === 'move') {
    // A quantity in several locations comes together in the new one.
    for (const { locationId } of stockOf(tx, assetId)) {
      if (locationId === change.to) continue;
      const { to, makeHome } = change;
      move(tx, scope, assetId, { ...AS_A_WHOLE, from: locationId, to, makeHome });
    }
    return;
  }
  const row =
    change.action === 'restore' ? getRow(tx, viewer, assetId) : getEditableRow(tx, viewer, assetId);
  const log = (action: string, detail = {}) =>
    recordAudit(tx, { householdId, actor, action, target: targetOf(row), detail });
  switch (change.action) {
    case 'trash':
      touch(tx, assetId, { deletedAt: new Date() });
      log('asset.trashed');
      return;
    case 'restore':
      if (!row.deletedAt) return;
      touch(tx, assetId, { deletedAt: null });
      log('asset.restored');
      return;
    case 'archive':
      if (row.archivedAt) return;
      touch(tx, assetId, { archivedAt: new Date() });
      log('asset.archived');
      return;
    case 'unarchive':
      if (!row.archivedAt) return;
      touch(tx, assetId, { archivedAt: null });
      log('asset.unarchived');
      return;
    case 'insure': {
      const policy = insure(tx, householdId, assetId, change);
      if (policy) log(change.insured ? 'asset.insured' : 'asset.uninsured', { policy });
      return;
    }
    case 'privacy':
      setPrivacy(tx, scope, row, change.isPrivate);
      return;
    default: {
      const before = getAsset(tx, viewer, assetId);
      const { action: _, ...set } = change;
      touch(tx, assetId, set);
      if ('ownerId' in change && change.ownerId) {
        tx.delete(coOwner)
          .where(and(eq(coOwner.assetId, assetId), eq(coOwner.personId, change.ownerId)))
          .run();
      }
      const changes = describeChanges(tx, householdId, before, getAsset(tx, viewer, assetId));
      if (Object.keys(changes).length > 0) log('asset.updated', { changes });
    }
  }
}

/** One change for many assets. Either all of them change or none does. */
export function changeAssets(
  db: Db,
  actor: Actor,
  householdId: string,
  ids: string[],
  change: BulkChange,
): void {
  db.transaction((tx) => {
    if (change.action === 'move') assertLocation(tx, householdId, change.to, 'to');
    if ('statusId' in change || 'categoryId' in change || 'ownerId' in change) {
      assertReferences(tx, householdId, change);
    }
    for (const id of new Set(ids)) {
      getRow(tx, viewing(householdId, actor), id);
      changeOne(tx, { householdId, actor }, id, change);
    }
  });
}

// Trash ----------------------------------------------------------------------

/** Deletes for good what is in the trash and matches. Says how many assets that were. */
function purge(tx: Tx, actor: Actor, which: SQL | undefined): number {
  const gone = tx
    .delete(asset)
    .where(and(isNotNull(asset.deletedAt), which))
    .returning()
    .all();
  for (const row of gone) {
    const { householdId } = row;
    recordAudit(tx, { householdId, actor, action: 'asset.deleted', target: targetOf(row) });
  }
  for (const id of new Set(gone.map((row) => row.householdId))) removeUnusedTags(tx, id);
  return gone.length;
}

export function deleteForGood(db: Db, actor: Actor, householdId: string, assetId: string): void {
  db.transaction((tx) => {
    const { id } = getRow(tx, viewing(householdId, actor), assetId);
    if (purge(tx, actor, eq(asset.id, id)) === 0) throw notFound('That asset');
  });
}

/** Leaves what others have in there and keep to themselves. The night takes that when it is due. */
export function emptyTrash(db: Db, actor: Actor, householdId: string): void {
  db.transaction((tx) => purge(tx, actor, visibleTo(viewing(householdId, actor))));
}

/** Runs every night. */
export function emptyOldTrash(db: Db, now: Date): void {
  const limit = new Date(now.getTime() - TRASH_DAYS * 24 * 60 * 60 * 1000);
  db.transaction((tx) => purge(tx, SYSTEM_ACTOR, lt(asset.deletedAt, limit)));
}
