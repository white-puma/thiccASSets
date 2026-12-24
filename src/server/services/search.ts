import { and, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import { fold } from '../../shared/text.ts';
import type { Db, Tx } from '../db/client.ts';
import {
  asset,
  category,
  coOwner,
  customField,
  fieldValue,
  location,
  person,
  status,
  stock,
  tag,
  tagging,
} from '../db/schema.ts';
import { insideOf } from './locations.ts';

export const inList = (column: SQL, ids: string[]) =>
  sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;

/** Sold, given away or thrown away. */
export const isGone = sql`${asset.statusId} in (select ${status.id} from ${status} where ${status.isGone} = 1)`;

type Row = typeof asset.$inferSelect;
const WORDS = [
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
] as const satisfies (keyof Row)[];

/** An asset's own words, and what is in the household's own fields, the way `matches` wants them. */
export const searchText = (
  row: Pick<Row, 'number' | (typeof WORDS)[number]>,
  values: string[],
): string => fold([`#${row.number}`, ...WORDS.map((key) => row[key]), ...values].join('\n'));

/** Writes those words down again. Every change of them ends with this. */
export function indexAsset(tx: Tx, assetId: string): void {
  const row = tx.select().from(asset).where(eq(asset.id, assetId)).get();
  if (!row) return;
  const values = tx
    .select({ value: fieldValue.value })
    .from(fieldValue)
    .innerJoin(customField, eq(customField.id, fieldValue.fieldId))
    .where(
      and(
        eq(fieldValue.assetId, assetId),
        inArray(customField.type, ['text', 'number', 'date', 'link']),
      ),
    )
    .all();
  const words = values.map(({ value }) => value);
  tx.update(asset)
    // Not a change that anybody made, so it does not count as one.
    .set({ searchText: searchText(row, words), updatedAt: row.updatedAt })
    .where(eq(asset.id, assetId))
    .run();
}

interface Named {
  id: string;
  name: string;
}

/**
 * Every word has to be somewhere: in the asset's own details, or in the name of its category,
 * owner, tag, status or location, or of a choice in one of the household's own fields. The names
 * are looked up now, so renaming one needs no reindexing.
 */
export function matches(db: Tx | Db, householdId: string, text: string): SQL[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const folded = (list: Named[]) => list.map(({ id, name }) => ({ id, name: fold(name) }));
  const named = (
    table: typeof location | typeof category | typeof person | typeof status | typeof tag,
  ) =>
    folded(
      db
        .select({ id: table.id, name: table.name })
        .from(table)
        .where(eq(table.householdId, householdId))
        .all(),
    );
  const [locations, categories, people, statuses, tags] = [
    named(location),
    named(category),
    named(person),
    named(status),
    named(tag),
  ];
  const choices = folded(
    db
      .select({ choices: customField.choices })
      .from(customField)
      .where(eq(customField.householdId, householdId))
      .all()
      .flatMap((field) => field.choices),
  );
  return words.map((word) => {
    if (/^#\d+$/.test(word)) return eq(asset.number, Number(word.slice(1)));
    const having = (list: Named[], condition: (ids: string[]) => SQL) => {
      const ids = list.filter((item) => item.name.includes(word)).map((item) => item.id);
      return ids.length > 0 ? condition(ids) : undefined;
    };
    return or(
      sql`instr(${asset.searchText}, ${word}) > 0`,
      having(
        categories,
        (ids) =>
          sql`${asset.categoryId} in (select ${category.id} from ${category} where ${inList(sql`${category.id}`, ids)} or ${inList(sql`${category.parentId}`, ids)})`,
      ),
      having(statuses, (ids) => inList(sql`${asset.statusId}`, ids)),
      having(
        people,
        (ids) =>
          sql`(${inList(sql`${asset.ownerId}`, ids)} or ${asset.id} in (select ${coOwner.assetId} from ${coOwner} where ${inList(sql`${coOwner.personId}`, ids)}))`,
      ),
      having(
        locations,
        (ids) =>
          sql`${asset.id} in (select ${stock.assetId} from ${stock} where ${stock.locationId} in ${insideOf(ids)})`,
      ),
      having(
        tags,
        (ids) =>
          sql`${asset.id} in (select ${tagging.assetId} from ${tagging} where ${inList(sql`${tagging.tagId}`, ids)})`,
      ),
      having(
        choices,
        (ids) =>
          sql`${asset.id} in (select ${fieldValue.assetId} from ${fieldValue} where ${inList(sql`${fieldValue.value}`, ids)})`,
      ),
    ) as SQL;
  });
}
