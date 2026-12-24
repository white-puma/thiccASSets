import { and, asc, count, desc, eq, isNotNull, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import {
  type Asset,
  type AssetInput,
  type AssetQuery,
  type AssetSummary,
  type BulkChange,
  type CreateAsset,
  type MoveAsset,
  NONE,
  type Stock,
  TRASH_DAYS,
} from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
import type { Db, Tx } from '../db/client.ts';
import {
  asset,
  category,
  coOwner,
  household,
  location,
  person,
  status,
  stock,
  tag,
  tagging,
} from '../db/schema.ts';
import { AppError, notFound, staleVersion, unknownReference } from '../errors.ts';
import { type Actor, recordAudit, SYSTEM_ACTOR } from './audit.ts';
import { filesOf, photosOf } from './files.ts';
import { removeUnusedTags, setTags } from './lists.ts';
import { assertLocation, insideOf, locationPath } from './locations.ts';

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
    deletedAt: row.deletedAt?.toISOString() ?? null,
    version: row.version,
  };
}

function getRow(tx: Tx, householdId: string, assetId: string): Row {
  const row = tx
    .select()
    .from(asset)
    .where(and(eq(asset.householdId, householdId), eq(asset.id, assetId)))
    .get();
  if (!row) throw notFound('That asset');
  return row;
}

/** An asset in the trash can be looked at and put back, but not changed. */
function getEditableRow(tx: Tx, householdId: string, assetId: string): Row {
  const row = getRow(tx, householdId, assetId);
  if (row.deletedAt) throw notFound('That asset');
  return row;
}

export function getAsset(db: Tx, householdId: string, assetId: string): Asset {
  const row = getRow(db, householdId, assetId);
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
    replacementValue: row.replacementValue,
    warrantyUntil: row.warrantyUntil,
    disposedOn: row.disposedOn,
    disposalValue: row.disposalValue,
    notes: row.notes,
    files,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const inList = (column: SQL, ids: string[]) =>
  sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;

/**
 * Every word has to be somewhere: in the asset's own details, or in the name of its category,
 * owner, tag, status or location. The names are looked up now, so renaming one needs no reindexing.
 */
function matches(db: Tx, householdId: string, text: string): SQL[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const named = (
    table: typeof location | typeof category | typeof person | typeof status | typeof tag,
  ) =>
    db
      .select({ id: table.id, name: table.name })
      .from(table)
      .where(eq(table.householdId, householdId))
      .all()
      .map(({ id, name }) => ({ id, name: fold(name) }));
  const [locations, categories, people, statuses, tags] = [
    named(location),
    named(category),
    named(person),
    named(status),
    named(tag),
  ];
  return words.map((word) => {
    if (/^#\d+$/.test(word)) return eq(asset.number, Number(word.slice(1)));
    const having = (list: { id: string; name: string }[]) =>
      list.filter((item) => item.name.includes(word)).map((item) => item.id);
    const categoryIds = having(categories);
    const ownerIds = having(people);
    const locationIds = having(locations);
    const tagIds = having(tags);
    const statusIds = having(statuses);
    return or(
      sql`instr(${asset.searchText}, ${word}) > 0`,
      categoryIds.length > 0
        ? sql`${asset.categoryId} in (select ${category.id} from ${category} where ${inList(sql`${category.id}`, categoryIds)} or ${inList(sql`${category.parentId}`, categoryIds)})`
        : undefined,
      statusIds.length > 0 ? inList(sql`${asset.statusId}`, statusIds) : undefined,
      ownerIds.length > 0
        ? sql`(${inList(sql`${asset.ownerId}`, ownerIds)} or ${asset.id} in (select ${coOwner.assetId} from ${coOwner} where ${inList(sql`${coOwner.personId}`, ownerIds)}))`
        : undefined,
      locationIds.length > 0
        ? sql`${asset.id} in (select ${stock.assetId} from ${stock} where ${stock.locationId} in ${insideOf(locationIds)})`
        : undefined,
      tagIds.length > 0
        ? sql`${asset.id} in (select ${tagging.assetId} from ${tagging} where ${inList(sql`${tagging.tagId}`, tagIds)})`
        : undefined,
    ) as SQL;
  });
}

const total = sql<number>`(select coalesce(sum(${stock.quantity}), 0) from ${stock} where ${stock.assetId} = ${asset.id})`;

function filters(db: Tx, householdId: string, query: AssetQuery): (SQL | undefined)[] {
  const { view, locationId, inside, categoryId, statusId, ownerId, low } = query;
  const isGone = sql`${asset.statusId} in (select ${status.id} from ${status} where ${status.isGone} = 1)`;
  const here = (condition: SQL) =>
    sql`${asset.id} in (select ${stock.assetId} from ${stock} where ${stock.householdId} = ${householdId} and ${condition})`;
  return [
    eq(asset.householdId, householdId),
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
    ...matches(db, householdId, query.q),
  ];
}

const ORDER = {
  name: [asc(sql`lower(${asset.name})`)],
  newest: [desc(asset.number)],
  updated: [desc(asset.updatedAt)],
  value: [
    desc(
      sql`coalesce(${asset.currentValue}, ${asset.replacementValue}, ${asset.purchasePrice}, -1)`,
    ),
  ],
  number: [asc(asset.number)],
} as const;

export function listAssets(
  db: Tx,
  householdId: string,
  query: AssetQuery,
): { assets: AssetSummary[]; total: number } {
  const where = and(...filters(db, householdId, query));
  const rows = db
    .select()
    .from(asset)
    .where(where)
    .orderBy(...ORDER[query.sort], asc(asset.id))
    .limit(query.limit)
    .offset(query.offset)
    .all();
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
  return {
    assets: rows.map((row) => toSummary(row, places.get(row.id) ?? [], photos.get(row.id) ?? null)),
    total: db.select({ n: count() }).from(asset).where(where).get()?.n ?? 0,
  };
}

// Checking and preparing -----------------------------------------------------

/** Refuses anything from another household, and anything that does not exist. */
function assertReferences(tx: Tx, householdId: string, input: Partial<AssetInput>): void {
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

const SEARCHED = [
  'name',
  'assetTag',
  'manufacturer',
  'brand',
  'model',
  'serialNumber',
  'barcode',
  'retailer',
  'description',
  'notes',
] as const satisfies (keyof AssetInput)[];

const searchText = (number: number, input: AssetInput) =>
  fold([`#${number}`, ...SEARCHED.map((key) => input[key])].join('\n'));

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

/** Everything except tags and co-owners, which have tables of their own. */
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
  const { tags: _, coOwnerIds: __, ...rest } = input;
  return {
    ...rest,
    currency,
    statusId: input.statusId ?? before?.statusId ?? firstStatus(tx, householdId),
  };
}

function setCoOwners(tx: Tx, assetId: string, ownerId: string | null, personIds: string[]): void {
  tx.delete(coOwner).where(eq(coOwner.assetId, assetId)).run();
  for (const personId of new Set(personIds)) {
    if (personId !== ownerId) tx.insert(coOwner).values({ assetId, personId }).run();
  }
}

// Changing -------------------------------------------------------------------

const targetOf = (row: Pick<Row, 'id' | 'name'>) => ({ type: 'asset', id: row.id, name: row.name });

const touch = (tx: Tx, assetId: string, change: Partial<Row> = {}) =>
  tx
    .update(asset)
    .set({ ...change, version: sql`${asset.version} + 1` })
    .where(eq(asset.id, assetId))
    .run();

export function createAsset(
  db: Db,
  actor: Actor,
  householdId: string,
  { stock: place, ...input }: CreateAsset,
): Asset {
  return db.transaction((tx) => {
    assertReferences(tx, householdId, input);
    assertLocation(tx, householdId, place.locationId, 'stock.locationId');
    assertTagIsFree(tx, householdId, input.assetTag);
    const counter = tx
      .update(household)
      .set({ nextAssetNumber: sql`${household.nextAssetNumber} + 1` })
      .where(eq(household.id, householdId))
      .returning({ next: household.nextAssetNumber })
      .get();
    const number = (counter?.next ?? 2) - 1;
    const single = input.tracking === 'single';
    const row = tx
      .insert(asset)
      .values({
        ...columns(tx, householdId, input),
        homeLocationId: single ? (input.homeLocationId ?? place.locationId) : null,
        householdId,
        number,
        searchText: searchText(number, input),
      })
      .returning()
      .get();
    tx.insert(stock)
      .values({ ...place, quantity: single ? 1 : place.quantity, assetId: row.id, householdId })
      .run();
    setTags(tx, householdId, row.id, input.tags);
    setCoOwners(tx, row.id, input.ownerId, input.coOwnerIds);
    recordAudit(tx, {
      householdId,
      actor,
      action: 'asset.created',
      target: targetOf(row),
      detail: { to: locationPath(tx, place.locationId) },
    });
    return getAsset(tx, householdId, row.id);
  });
}

/** What changed, in words that still make sense after a person or category is gone. */
function describeChanges(tx: Tx, before: Asset, after: Asset): Record<string, unknown> {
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
  const keys = Object.keys(before).filter(
    (key) => !['stock', 'version', 'updatedAt', 'archived', 'deletedAt'].includes(key),
  ) as (keyof AssetInput)[];
  const changes: Record<string, unknown> = {};
  for (const key of keys) {
    const [from, to] = [show(before, key), show(after, key)];
    if (JSON.stringify(from) === JSON.stringify(to)) continue;
    // Long texts would fill the history, so it only says that they changed.
    const long = key === 'description' || key === 'notes';
    changes[key] = long ? {} : { from, to };
  }
  return changes;
}

export function updateAsset(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  { version, ...input }: AssetInput & { version: number },
): Asset {
  return db.transaction((tx) => {
    const row = getEditableRow(tx, householdId, assetId);
    if (row.version !== version) throw staleVersion();
    assertReferences(tx, householdId, input);
    assertTagIsFree(tx, householdId, input.assetTag, assetId);
    const before = getAsset(tx, householdId, assetId);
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
        searchText: searchText(row.number, input),
        version: version + 1,
      })
      .where(eq(asset.id, assetId))
      .run();
    setTags(tx, householdId, assetId, input.tags);
    setCoOwners(tx, assetId, input.ownerId, input.coOwnerIds);
    const after = getAsset(tx, householdId, assetId);
    const changes = describeChanges(tx, before, after);
    if (Object.keys(changes).length > 0) {
      recordAudit(tx, {
        householdId,
        actor,
        action: 'asset.updated',
        target: targetOf(after),
        detail: { changes, currency: after.currency },
      });
    }
    return after;
  });
}

const sameLocation = (locationId: string | null) => (row: Stock) => row.locationId === locationId;

function move(tx: Tx, { householdId, actor }: Scope, assetId: string, input: MoveAsset): void {
  const row = getEditableRow(tx, householdId, assetId);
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

export function moveAsset(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  input: MoveAsset,
): Asset {
  return db.transaction((tx) => {
    getEditableRow(tx, householdId, assetId);
    assertLocation(tx, householdId, input.to, 'to');
    move(tx, { householdId, actor }, assetId, input);
    return getAsset(tx, householdId, assetId);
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
  return db.transaction((tx) => {
    const row = getEditableRow(tx, householdId, assetId);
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
    return getAsset(tx, householdId, assetId);
  });
}

function changeOne(tx: Tx, scope: Scope, assetId: string, change: BulkChange): void {
  const { householdId, actor } = scope;
  if (change.action === 'move') {
    // A quantity in several locations comes together in the new one.
    for (const { locationId } of stockOf(tx, assetId)) {
      if (locationId === change.to) continue;
      const { to, makeHome } = change;
      move(tx, scope, assetId, { from: locationId, to, quantity: null, spot: '', makeHome });
    }
    return;
  }
  const row =
    change.action === 'restore'
      ? getRow(tx, householdId, assetId)
      : getEditableRow(tx, householdId, assetId);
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
    default: {
      const before = getAsset(tx, householdId, assetId);
      const { action: _, ...set } = change;
      touch(tx, assetId, set);
      if ('ownerId' in change && change.ownerId) {
        tx.delete(coOwner)
          .where(and(eq(coOwner.assetId, assetId), eq(coOwner.personId, change.ownerId)))
          .run();
      }
      const changes = describeChanges(tx, before, getAsset(tx, householdId, assetId));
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
      getRow(tx, householdId, id);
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
    const { id } = getRow(tx, householdId, assetId);
    if (purge(tx, actor, eq(asset.id, id)) === 0) throw notFound('That asset');
  });
}

export function emptyTrash(db: Db, actor: Actor, householdId: string): void {
  db.transaction((tx) => purge(tx, actor, eq(asset.householdId, householdId)));
}

/** Runs every night. */
export function emptyOldTrash(db: Db, now: Date): void {
  const limit = new Date(now.getTime() - TRASH_DAYS * 24 * 60 * 60 * 1000);
  db.transaction((tx) => purge(tx, SYSTEM_ACTOR, lt(asset.deletedAt, limit)));
}
