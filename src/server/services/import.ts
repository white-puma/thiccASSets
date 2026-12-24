import { eq } from 'drizzle-orm';
import { readFieldValue } from '../../shared/fields.ts';
import { decimals, parseMoney } from '../../shared/money.ts';
import {
  CONDITIONS,
  type CreateAsset,
  type CustomField,
  createAssetSchema,
  type ImportInput,
  type ImportReport,
  type LocationType,
} from '../../shared/schemas.ts';
import {
  dateOrder,
  LEVEL,
  readDay,
  readYesNo,
  type SheetColumn,
  splitList,
} from '../../shared/spreadsheet.ts';
import { fold } from '../../shared/text.ts';
import { readDepreciation } from '../../shared/value.ts';
import type { Db, Tx } from '../db/client.ts';
import { newId } from '../db/id.ts';
import { asset, household, stock } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { insertAsset, skipNumbers } from './assets.ts';
import { type Actor, recordAudit } from './audit.ts';
import { listFields } from './fields.ts';
import { addCategory, listCategories, listStatuses, tagIds } from './lists.ts';
import { addLocation, assertLocation, listLocations } from './locations.ts';
import { type Found, NameTree, type Node, type Unusable } from './names.ts';
import { addPerson, listPeople } from './people.ts';
import { canSee, type Viewer, viewing } from './visibility.ts';

/*
 * Adding assets from a spreadsheet. The browser reads the file and says what each column holds.
 * This turns every row into an asset, and says what it made of it. Checking and importing go the
 * same way, so what somebody sees beforehand is what they get.
 *
 * Nothing in a row gets lost: what cannot be used goes in the notes, in the words it came in.
 */

type Cell = string | number;
type ReportRow = ImportReport['rows'][number];

const UNREADABLE: Unusable = { remark: 'unreadable' };
const TOO_LONG: Unusable = { remark: 'tooLong' };
const isUnusable = (value: unknown): value is Unusable =>
  typeof value === 'object' && value !== null && 'remark' in value;

// What the household has -------------------------------------------------------

type PlannedLocation = Node & { type: LocationType };
/** What is usually found inside each kind of location. */
const INSIDE: Partial<Record<LocationType, LocationType>> = {
  property: 'room',
  building: 'room',
  floor: 'room',
  room: 'furniture',
  area: 'furniture',
  furniture: 'shelf',
};

/** Finds everything that rows mention by name. */
function openLists(tx: Tx, viewer: Viewer, { addMissing, parentId }: ImportInput) {
  const people = new Map(listPeople(tx, viewer.householdId).map((p) => [fold(p.name), p.id]));
  const statuses = new Map(listStatuses(tx, viewer).map((s) => [fold(s.name), s.id]));
  const newPeople: { id: string; name: string }[] = [];
  const known = listLocations(tx, viewer);
  const inside = known.find((location) => location.id === parentId);
  const locations = new NameTree<PlannedLocation>(
    known,
    Number.POSITIVE_INFINITY,
    addMissing
      ? (name, below, levels) => {
          const parent = below ?? inside;
          // The first level of a path is most likely a home, and a name by itself a room.
          const type = parent ? (INSIDE[parent.type] ?? 'container') : undefined;
          return {
            id: newId(),
            name,
            parentId: parent?.id ?? null,
            type: type ?? (levels > 1 ? 'property' : 'room'),
          };
        }
      : null,
  );
  const categories = new NameTree<Node>(
    listCategories(tx, viewer),
    2,
    addMissing ? (name, parent) => ({ id: newId(), name, parentId: parent?.id ?? null }) : null,
  );
  const findPerson = (name: string): Found => {
    const id = people.get(fold(name));
    if (id) return { id };
    if (!addMissing) return { remark: 'unknown' };
    if (name.length > 120) return TOO_LONG;
    const added = { id: newId(), name };
    newPeople.push(added);
    people.set(fold(name), added.id);
    return { id: added.id };
  };
  const findStatus = (name: string): Found => {
    const id = statuses.get(fold(name));
    return id ? { id } : { remark: 'unknown' };
  };
  const firstStatus = [...statuses.values()][0] ?? null;
  return { locations, categories, newPeople, findPerson, findStatus, firstStatus };
}

const keyOf = (...parts: string[]) => fold(parts.join('\n'));

/** Recognises things that are there already, so that importing a file twice does no harm. */
function openAssets(tx: Tx, viewer: Viewer) {
  const rows = tx.select().from(asset).where(eq(asset.householdId, viewer.householdId)).all();
  // Somebody else's private assets only take up their numbers and tags.
  const current = rows.filter((row) => row.deletedAt === null && canSee(viewer, row));
  const bySerial = new Map(
    current.filter((row) => row.serialNumber).map((row) => [fold(row.serialNumber), row]),
  );
  const byName = Map.groupBy(current, (row) => keyOf(row.name, row.brand, row.model));
  return {
    numbers: new Set(rows.map((row) => row.number)),
    assetTags: new Set(rows.map((row) => row.assetTag)),
    findSame({
      name,
      brand,
      model,
      serialNumber,
    }: Record<'name' | 'brand' | 'model' | 'serialNumber', string>) {
      const same =
        bySerial.get(fold(serialNumber)) ??
        // Two of the same thing, each with its own serial number, are two things.
        byName.get(keyOf(name, brand, model))?.find((row) => !(row.serialNumber && serialNumber));
      return same ? { id: same.id, number: same.number, name: same.name } : null;
    },
  };
}

// Reading cells ----------------------------------------------------------------

/** An asset's number, also the way Homebox writes it: "000-042". */
function readNumber(cell: Cell): number | Unusable {
  const text = String(cell).replace(/^#/, '');
  const number = /^\d+(-\d+)*$/.test(text) ? Number(text.replaceAll('-', '')) : 0;
  return number > 0 && number < MAX_NUMBER ? number : UNREADABLE;
}
/** The next asset gets a number above all others, so a barcode must not end up as one. */
const MAX_NUMBER = 1_000_000;

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

function readWhole(cell: Cell): number | Unusable {
  const text = String(cell).replaceAll(/[\s,](?=\d{3}(\D|$))/g, '');
  const number = /^\d+([.,]0+)?$/.test(text) ? Number.parseInt(text, 10) : Number.NaN;
  return number <= 1_000_000_000 ? number : UNREADABLE;
}

function readMoney(cell: Cell, currency: string): number | Unusable {
  const amount =
    typeof cell === 'number'
      ? Math.round(cell * 10 ** decimals(currency))
      : // "AUD 12.50" as well as "$12.50"
        parseMoney(cell.replace(/^[a-z]{1,3}(?=[\s$])/i, '').replace(/\s[a-z]{3}$/i, ''), currency);
  return amount !== null && amount >= 0 && amount <= 1_000_000_000_000 ? amount : UNREADABLE;
}

type Order = ReturnType<typeof dateOrder>;

function readField(field: CustomField, cell: Cell, order: Order): string | Unusable {
  const text = String(cell);
  const read = () => {
    switch (field.type) {
      case 'date':
        return readDay(cell, order);
      case 'yesNo': {
        const answer = readYesNo(text);
        return answer === null ? null : String(answer);
      }
      case 'choice':
        return field.choices.find((choice) => fold(choice.name) === fold(text))?.id ?? null;
      case 'number':
        // "1200 W" as well as "1200"
        return readFieldValue(field, field.unit ? text.replace(field.unit, '') : text);
      default:
        return readFieldValue(field, text);
    }
  };
  if (text.length > 1000) return TOO_LONG;
  return read() ?? UNREADABLE;
}

// Reading rows -----------------------------------------------------------------

interface Planned {
  asset: CreateAsset;
  /** The number it had, if no other asset has it. */
  number: number | null;
  archived: boolean;
  /** The other locations of the same thing, from rows further down. */
  elsewhere: CreateAsset['stock'][];
}

function assertColumns(columns: ImportInput['columns']): void {
  const keys = columns.map((c) => c.key).filter((key) => key !== 'keep' && key !== 'notes');
  if (new Set(keys).size < keys.length) {
    throw new AppError('validation', 'Two columns hold the same thing.', { columns: 'Twice' });
  }
  if (!keys.includes('name')) {
    throw new AppError('validation', 'One column has to hold the names.', { columns: 'No name' });
  }
}

/** One row, with a way to read each of its cells that keeps what it cannot use. */
function openRow(columns: ImportInput['columns'], row: ImportInput['rows'][number]) {
  const remarks: ReportRow['remarks'] = [];
  const kept: string[] = [];
  const cellOf = (key: string): Cell => {
    const cell = row[columns.findIndex((column) => column.key === key)] ?? '';
    return typeof cell === 'string' ? cell.trim() : cell;
  };
  function read<T>(key: SheetColumn | `fields.${string}`, reader: (cell: Cell) => T | Unusable) {
    const cell = cellOf(key);
    if (cell === '') return null;
    const value = reader(cell);
    if (!isUnusable(value)) return value;
    const column = columns.findIndex((c) => c.key === key);
    remarks.push({ column, reason: value.remark });
    kept.push(`${columns[column]?.header || key}: ${cell}`);
    return null;
  }
  return {
    cellOf,
    read,
    text: (key: SheetColumn, max = 120) =>
      read(key, (cell) => (String(cell).length > max ? TOO_LONG : String(cell))) ?? '',
    idOf: (key: SheetColumn, find: (name: string) => Found) =>
      read(key, (cell) => {
        const found = find(String(cell));
        return 'id' in found ? found.id : found;
      }),
    remarks: () => remarks.toSorted((a, b) => a.column - b.column),
    /** The notes of the row itself, and below them everything that had no better place. */
    notes: () => {
      const own = columns.flatMap(({ key, header }, i) => {
        const value = String(row[i] ?? '').trim();
        if (!value || (key !== 'notes' && key !== 'keep')) return [];
        return [key === 'keep' && header ? `${header}: ${value}` : value];
      });
      return [...own, ...kept].join('\n').slice(0, 10_000);
    },
  };
}

/**
 * An export has a row for each location that something is in, all with the same number and name.
 * The one with the most in it says what it is, wherever it ended up after somebody sorted them.
 */
function groupRows(columns: ImportInput['columns'], rows: ImportInput['rows']) {
  const at = (['number', 'name', 'serialNumber'] as const).map((key) =>
    columns.findIndex((column) => column.key === key),
  );
  const filled = (index: number) => rows[index]?.filter((cell) => cell ?? '').length ?? 0;
  const mains = new Map<string, number>();
  const groups = rows.map((row, index) => {
    const [number, ...words] = at.map((column) => String(row[column] ?? '').trim());
    if (!number) return '';
    const group = keyOf(number, ...words);
    const main = mains.get(group);
    if (main === undefined || filled(index) > filled(main)) mains.set(group, index);
    return group;
  });
  return groups.map((group, index) => ({ group, main: mains.get(group) ?? index }));
}

function plan(tx: Tx, viewer: Viewer, input: ImportInput) {
  const { householdId } = viewer;
  const settings = tx.select().from(household).where(eq(household.id, householdId)).get();
  if (!settings) throw notFound('That household');
  assertLocation(tx, householdId, input.parentId, 'parentId');
  const { columns } = input;
  assertColumns(columns);

  const lists = openLists(tx, viewer, input);
  const { locations, categories, findPerson, findStatus, firstStatus } = lists;
  const { numbers, assetTags, findSame } = openAssets(tx, viewer);
  const fields = listFields(tx, viewer);

  const dates = new Set<string>(['purchaseDate', 'warrantyUntil', 'disposedOn']);
  for (const field of fields) if (field.type === 'date') dates.add(`fields.${field.id}`);
  const order = dateOrder(
    columns.flatMap(({ key }, i) =>
      dates.has(key) ? input.rows.map((row) => String(row[i] ?? '')) : [],
    ),
    settings.dateFormat,
  );

  const planned: Planned[] = [];
  const serials = new Map<string, number>();
  /** What rows with the same key have become. */
  const groups = new Map<string, { report: ReportRow; planned: Planned | null }>();

  function readRow(cells: ImportInput['rows'][number], index: number, group: string): ReportRow {
    const row = openRow(columns, cells);
    const fullName = String(row.cellOf('name'));
    const name = row.text('name') || fullName.slice(0, 120).trim();
    const report: ReportRow = {
      outcome: 'add',
      name,
      category: null,
      location: null,
      quantity: null,
      unit: '',
      purchaseDate: null,
      purchasePrice: null,
      currency: '',
      sameAs: null,
      sameAsRow: null,
      remarks: [],
    };
    if (!name) return { ...report, outcome: 'noName' };

    // "24 pcs" says both.
    const [, amount, word] =
      /^(\d[\d\s,]*)(\p{L}{1,20})$/u.exec(String(row.cellOf('quantity'))) ?? [];
    const unit = row.text('unit', 20) || (word ?? '');
    const quantity = row.read('quantity', (cell) => readWhole(amount?.trim() ?? cell));
    const minQuantity = row.read('minQuantity', readWhole);
    const counted = (quantity ?? 1) !== 1 || unit !== '' || minQuantity !== null;
    const readPlace = () => ({
      locationId: row.idOf('location', (text) => locations.find(text)),
      quantity: quantity ?? 1,
      spot: row.text('spot'),
    });

    const main = groups.get(group);
    if (main && !main.planned) return { ...main.report, remarks: [] };
    if (main?.planned) {
      const { asset, elsewhere } = main.planned;
      const place = readPlace();
      const there = [asset.stock, ...elsewhere].find((s) => s.locationId === place.locationId);
      if (there) there.quantity += place.quantity;
      else elsewhere.push(place);
      // One thing cannot be in two places, so there are more of them.
      asset.tracking = 'quantity';
      asset.homeLocationId = null;
      const location = locations.path(place.locationId).join(LEVEL) || null;
      const { quantity } = place;
      return { ...report, outcome: 'joined', location, quantity, unit, remarks: row.remarks() };
    }

    const make = {
      name,
      brand: row.text('brand'),
      model: row.text('model'),
      serialNumber: row.text('serialNumber'),
    };
    const serial = fold(make.serialNumber);
    report.sameAs = findSame(make);
    report.sameAsRow = serials.get(serial) ?? null;
    if (serial && !serials.has(serial)) serials.set(serial, index);
    if ((report.sameAs || report.sameAsRow !== null) && !input.addDuplicates) {
      report.outcome = 'duplicate';
      if (group) groups.set(group, { report, planned: null });
      return report;
    }

    const currency =
      row.read('currency', (cell) => {
        const code = String(cell).toUpperCase();
        return CURRENCIES.has(code) ? code : UNREADABLE;
      }) ??
      settings?.currency ??
      'USD';
    const money = (key: SheetColumn) => row.read(key, (cell) => readMoney(cell, currency));
    const day = (key: SheetColumn) => row.read(key, (cell) => readDay(cell, order) ?? UNREADABLE);
    const place = readPlace();
    const asset: CreateAsset = {
      ...make,
      description: row.text('description', 10_000),
      assetTag:
        row.read('assetTag', (cell) => {
          const tag = String(cell);
          if (tag.length > 60) return TOO_LONG;
          return assetTags.has(tag) ? { remark: 'taken' } : tag;
        }) ?? '',
      categoryId: row.idOf('categoryId', (text) => categories.find(text)),
      statusId: row.idOf('statusId', findStatus) ?? firstStatus,
      condition: row.read(
        'condition',
        (cell) => CONDITIONS.find((c) => c === fold(String(cell))) ?? UNREADABLE,
      ),
      manufacturer: row.text('manufacturer'),
      barcode: row.text('barcode'),
      tags:
        row.read('tags', (cell) => {
          const tags = [...new Set(splitList(String(cell)))];
          return tags.length <= 30 && tags.every((tag) => tag.length <= 40) ? tags : TOO_LONG;
        }) ?? [],
      tracking: counted ? 'quantity' : 'single',
      unit,
      minQuantity,
      ownerId: row.idOf('ownerId', findPerson),
      coOwnerIds:
        row.read('coOwnerIds', (cell) => {
          const found = splitList(String(cell)).map(findPerson);
          if (found.length > 20) return TOO_LONG;
          return found.find(isUnusable) ?? found.flatMap((f) => ('id' in f ? [f.id] : []));
        }) ?? [],
      homeLocationId: counted ? null : row.idOf('homeLocationId', (text) => locations.find(text)),
      currency,
      purchaseDate: day('purchaseDate'),
      purchasePrice: money('purchasePrice'),
      retailer: row.text('retailer'),
      currentValue: money('currentValue'),
      depreciation: row.read(
        'depreciation',
        (cell) => readDepreciation(cell, (text) => parseMoney(text, currency)) ?? UNREADABLE,
      ),
      replacementValue: money('replacementValue'),
      warrantyUntil: day('warrantyUntil'),
      disposedOn: day('disposedOn'),
      disposalValue: money('disposalValue'),
      fields: Object.fromEntries(
        fields.flatMap((field) => {
          const value = row.read(`fields.${field.id}`, (cell) => readField(field, cell, order));
          return value === null ? [] : [[field.id, value]];
        }),
      ),
      stock: place,
      // From an export of somebody who had it for themselves. It must not come back in the open.
      isPrivate:
        (row.read('isPrivate', (cell) => readYesNo(String(cell)) ?? UNREADABLE) ?? false) ||
        input.isPrivate,
      notes: '',
    };
    const number = row.read('number', (cell) => {
      const own = readNumber(cell);
      return typeof own === 'number' && numbers.has(own) ? { remark: 'taken' } : own;
    });
    const archived = row.read('archived', (cell) => readYesNo(String(cell)) ?? UNREADABLE) ?? false;
    asset.notes = row.notes();

    const entry = { asset: createAssetSchema.parse(asset), number, archived, elsewhere: [] };
    planned.push(entry);
    if (asset.assetTag) assetTags.add(asset.assetTag);
    if (number) numbers.add(number);
    if (group) groups.set(group, { report, planned: entry });
    return {
      ...report,
      category: categories.path(asset.categoryId).join(LEVEL) || null,
      location: locations.path(place.locationId).join(LEVEL) || null,
      quantity: counted ? place.quantity : null,
      unit,
      purchaseDate: asset.purchaseDate,
      purchasePrice: asset.purchasePrice,
      currency,
      remarks: row.remarks(),
    };
  }

  const rows: ReportRow[] = [];
  const keys = groupRows(columns, input.rows);
  input.rows.forEach((cells, index) => {
    const { group = '', main = index } = keys[index] ?? {};
    const first = input.rows[main];
    if (first && !rows[main]) rows[main] = readRow(first, main, group);
    if (!rows[index]) rows[index] = readRow(cells, index, group);
  });
  return { rows, planned, ...lists };
}

// Checking and importing -----------------------------------------------------

/** Says what an import would do, and changes nothing. */
export function checkImport(db: Tx, viewer: Viewer, input: ImportInput): ImportReport {
  const { rows, planned, newPeople, categories, locations } = plan(db, viewer, input);
  return {
    rows,
    assets: planned.length,
    locations: locations.added.map(({ id }) => locations.path(id).join(LEVEL)),
    categories: categories.added.map(({ id }) => categories.path(id).join(LEVEL)),
    people: newPeople.map((person) => person.name),
  };
}

/** Adds everything at once, or nothing if something goes wrong. */
export function importAssets(
  db: Db,
  actor: Actor,
  householdId: string,
  input: ImportInput,
): { assets: number } {
  return db.transaction((tx) => {
    const { planned, newPeople, categories, locations } = plan(
      tx,
      viewing(householdId, actor),
      input,
    );
    if (planned.length === 0) return { assets: 0 };
    for (const location of locations.added) {
      addLocation(tx, actor, householdId, { ...location, description: '' });
    }
    for (const category of categories.added) addCategory(tx, actor, householdId, category);
    for (const person of newPeople) {
      addPerson(tx, actor, householdId, { ...person, relationship: '', contact: '', notes: '' });
    }
    skipNumbers(tx, householdId, Math.max(...planned.map(({ number }) => number ?? 0)));
    const tags = tagIds(tx, householdId);
    for (const { asset: input, number, archived, elsewhere } of planned) {
      const to = locations.path(input.stock.locationId).join(LEVEL) || null;
      const detail = { to, imported: true };
      const assetId = insertAsset(tx, { householdId, actor }, input, detail, { tags, number });
      if (elsewhere.length > 0) {
        tx.insert(stock)
          .values(elsewhere.map((place) => ({ ...place, assetId, householdId })))
          .run();
      }
      if (archived) {
        tx.update(asset).set({ archivedAt: new Date() }).where(eq(asset.id, assetId)).run();
      }
    }
    const hidden = planned.filter(({ asset }) => asset.isPrivate).length;
    for (const [count, privateTo] of [
      [planned.length - hidden, null],
      [hidden, actor.id],
    ] as const) {
      const about = { householdId, actor, action: 'assets.imported', privateTo };
      if (count > 0) recordAudit(tx, { ...about, detail: { count } });
    }
    return { assets: planned.length };
  });
}
