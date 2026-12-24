import type { DateFormat } from './schemas.ts';
import { fold } from './text.ts';

/** What a column of a spreadsheet can hold, in the order an export has them. */
export const SHEET_COLUMNS = [
  'number',
  'name',
  'categoryId',
  'statusId',
  'location',
  'spot',
  'quantity',
  'unit',
  'minQuantity',
  'homeLocationId',
  'condition',
  'brand',
  'model',
  'manufacturer',
  'serialNumber',
  'barcode',
  'assetTag',
  'tags',
  'ownerId',
  'coOwnerIds',
  'purchaseDate',
  'purchasePrice',
  'retailer',
  'currentValue',
  'depreciation',
  'replacementValue',
  'currency',
  'warrantyUntil',
  'disposedOn',
  'disposalValue',
  'archived',
  'isPrivate',
  'description',
  'notes',
] as const;
export type SheetColumn = (typeof SHEET_COLUMNS)[number];

/** How many rows one import can have. All of them are added at once, or none is. */
export const MAX_IMPORT_ROWS = 5000;

/** Joins the levels of a location or category: "Home › Garage › Workbench". */
export const LEVEL = ' › ';
/** Reads that, and the ways other apps and people write it: "Home > Garage" and "Home / Garage". */
export const splitLevels = (text: string): string[] =>
  text
    .split(/[›>\\]|\s[/|]\s/)
    .map((part) => part.trim())
    .filter(Boolean);

/** "tools, garden; red" */
export const splitList = (text: string): string[] =>
  text
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);

// Dates -----------------------------------------------------------------------

type Order = 'dayFirst' | 'monthFirst';
const NUMBERS = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Whether "03/04/2025" is in April or March. One date such as "25/12/2025" anywhere in the
 * spreadsheet settles it. Without one, it is the way the household writes dates.
 */
export function dateOrder(texts: Iterable<string>, format: DateFormat): Order {
  const seen = new Set<Order>();
  for (const text of texts) {
    const [, first, second] = NUMBERS.exec(text.trim()) ?? [];
    if (Number(first) > 12) seen.add('dayFirst');
    else if (Number(second) > 12) seen.add('monthFirst');
  }
  const [only, other] = seen;
  if (only && !other) return only;
  return format === 'MM/dd/yyyy' ? 'monthFirst' : 'dayFirst';
}

function toDay(year: number, month: number, day: number): string | null {
  // Two digits are this century, unless that is still far away.
  const full =
    year < 100 ? year + (year > (new Date().getFullYear() % 100) + 20 ? 1900 : 2000) : year;
  const date = new Date(Date.UTC(full, month - 1, day));
  const exists = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return exists && full >= 1800 && full < 3000 ? date.toISOString().slice(0, 10) : null;
}

/** Reads a date as "2025-03-09", or gives null. A time after it is ignored. */
export function readDay(value: string | number, order: Order): string | null {
  // A spreadsheet that has lost the look of a date shows the days since 30 December 1899.
  if (typeof value === 'number') {
    if (value < 10_000 || value > 80_000) return null;
    return new Date((Math.floor(value) - 25_569) * 86_400_000).toISOString().slice(0, 10);
  }
  const text = value.trim();
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(text);
  if (iso) return toDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numbers = NUMBERS.exec(text);
  if (numbers) {
    const [first, second, year] = numbers.slice(1).map(Number) as [number, number, number];
    return order === 'dayFirst' ? toDay(year, second, first) : toDay(year, first, second);
  }
  const words =
    /^(?:[a-z]{3,9},?\s+)?(?:(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})|([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?)\.?,?[\s-]+(\d{4})\b/i.exec(
      text,
    );
  const month = MONTHS.indexOf((words?.[2] ?? words?.[3] ?? '').slice(0, 3).toLowerCase()) + 1;
  return words && month > 0 ? toDay(Number(words[5]), month, Number(words[1] ?? words[4])) : null;
}

/** "Yes", "x" and "1" are true. Gives null for anything that says neither. */
export function readYesNo(text: string): boolean | null {
  const word = fold(text.trim());
  if (['yes', 'y', 'true', '1', 'x', '✓', '✔'].includes(word)) return true;
  if (['no', 'n', 'false', '0', '-'].includes(word)) return false;
  return null;
}

// Matching columns -------------------------------------------------------------

/** What people and other apps call these columns. The app's own names are matched as well. */
const ALSO: Record<SheetColumn, string> = {
  number: 'number, no, id, asset id, asset number, item number',
  name: 'name, item, item name, asset, asset name, title, product, thing, what',
  categoryId: 'category, type, kind, group, asset type, class',
  statusId: 'status, state',
  location: 'location, room, place, where, storage, stored, stored in, current location, area',
  spot: 'exact spot, spot, position, shelf, bin',
  quantity: 'quantity, qty, amount, count, number of items, units, stock',
  unit: 'unit, unit of measure, uom',
  minQuantity: 'running low at, minimum, min, min qty, minimum quantity, reorder level, low stock',
  homeLocationId: 'belongs in, home, home location, default location, assigned location',
  condition: 'condition, quality',
  brand: 'brand, make',
  model: 'model, model number, model no, model name',
  manufacturer: 'manufacturer, maker, made by, vendor',
  serialNumber: 'serial number, serial, serial no, sn, s n',
  barcode: 'barcode, ean, upc, gtin, isbn',
  assetTag: 'asset tag, tag number, sticker, label number',
  tags: 'tags, labels, keywords, tag',
  ownerId: 'owner, belongs to, owned by, person, assigned to',
  coOwnerIds: 'also owned by, co owners, other owners',
  purchaseDate:
    'date, purchase date, purchased, date purchased, purchase time, bought, date bought, acquired, date acquired',
  purchasePrice: 'price, cost, purchase price, purchase cost, paid, amount paid, unit price',
  retailer: 'retailer, store, shop, supplier, seller, purchased from, purchase from, where bought',
  currentValue: 'value, current value, estimated value, market value, worth',
  depreciation: 'loses value, depreciation, depreciation rate',
  replacementValue: 'replacement value, replacement cost, insured value, insurance value',
  currency: 'currency, currency code',
  warrantyUntil:
    'warranty until, warranty, warranty expires, warranty expiry, warranty end, warranty expiration, warranty expiration date',
  disposedOn: 'gone since, sold on, date sold, sold time, disposal date',
  disposalValue: 'money received, sold for, sold price, sale price, disposal value',
  archived: 'archived, is archived',
  isPrivate: 'private, is private, secret, hidden',
  description: 'description, details, desc',
  notes: 'notes, note, comment, comments, remarks',
};

/** "Purchase_Price ($)" becomes "purchase price". */
const plain = (header: string) =>
  fold(header)
    // What Homebox puts in front of its own columns.
    .replace(/^hb\./, '')
    .replaceAll(/\(.*?\)/g, ' ')
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Guesses what each column holds from its header. `names` are the app's own words for them, with
 * the household's fields. Gives null for a column that nothing fits, and uses nothing twice.
 */
export function matchColumns(
  headers: string[],
  names: { key: string; name: string }[],
): (string | null)[] {
  const wanted = headers.map(plain);
  const found: (string | null)[] = headers.map(() => null);
  const take = (words: string[], key: string) => {
    if (found.includes(key)) return;
    const at = wanted.findIndex((word, index) => !found[index] && word && words.includes(word));
    if (at >= 0) found[at] = key;
  };
  // Exact names go first, so that "Name" wins from "Item" when a spreadsheet has both.
  for (const { key, name } of names) take([plain(name)], key);
  for (const key of SHEET_COLUMNS) for (const word of ALSO[key].split(', ')) take([word], key);
  return found;
}

/** Skips a title above the table: the header is the row that most names fit. */
export function findHeader(rows: string[][], names: { key: string; name: string }[]): number {
  const scores = rows
    .slice(0, 20)
    .map((row) => matchColumns(row, names).filter((key) => key !== null).length);
  const best = Math.max(...scores, 0);
  if (best > 0) return scores.indexOf(best);
  return Math.max(
    rows.findIndex((row) => row.filter(Boolean).length > 1),
    0,
  );
}
