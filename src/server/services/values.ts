import { and, desc, eq } from 'drizzle-orm';
import type { Valuation, ValuationInput } from '../../shared/schemas.ts';
import { dayIn } from '../../shared/value.ts';
import type { Db, Tx } from '../db/client.ts';
import { household, valuation } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { getEditableRow, targetOf, touch } from './assets.ts';
import { type Actor, recordAudit } from './audit.ts';
import { viewing } from './visibility.ts';

/** Today, where the household lives. */
export function today(tx: Tx, householdId: string): string {
  const row = tx
    .select({ timeZone: household.timeZone })
    .from(household)
    .where(eq(household.id, householdId))
    .get();
  return dayIn(row?.timeZone ?? 'UTC');
}

export function valuationsOf(db: Tx, assetId: string): Valuation[] {
  return db
    .select({
      id: valuation.id,
      day: valuation.day,
      amount: valuation.amount,
      note: valuation.note,
    })
    .from(valuation)
    .where(eq(valuation.assetId, assetId))
    .orderBy(desc(valuation.day))
    .all();
}

/** Writes down what an asset is worth on a day. A second value for the same day replaces it. */
export function saveValuation(tx: Tx, assetId: string, { day, amount, note }: ValuationInput) {
  tx.insert(valuation)
    .values({ assetId, day, amount, note })
    .onConflictDoUpdate({
      target: [valuation.assetId, valuation.day],
      set: { amount, note },
    })
    .run();
}

export function addValuation(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  input: ValuationInput,
): void {
  db.transaction((tx) => {
    const row = getEditableRow(tx, viewing(householdId, actor), assetId);
    if (input.day > today(tx, householdId)) {
      throw new AppError('validation', 'That day has not come yet.', { day: 'In the future' });
    }
    saveValuation(tx, assetId, input);
    const [latest] = valuationsOf(tx, assetId);
    touch(tx, assetId, latest?.day === input.day ? { currentValue: input.amount } : {});
    recordAudit(tx, {
      householdId,
      actor,
      action: 'asset.valued',
      target: targetOf(row),
      detail: { amount: input.amount, day: input.day, currency: row.currency },
    });
  });
}

/** After the latest value is deleted, the one before it counts again. */
export function deleteValuation(
  db: Db,
  actor: Actor,
  householdId: string,
  assetId: string,
  valuationId: string,
): void {
  db.transaction((tx) => {
    const row = getEditableRow(tx, viewing(householdId, actor), assetId);
    const [latest, before] = valuationsOf(tx, assetId);
    const deleted = tx
      .delete(valuation)
      .where(and(eq(valuation.assetId, assetId), eq(valuation.id, valuationId)))
      .returning()
      .get();
    if (!deleted) throw notFound('That value');
    const counted = latest?.id === valuationId && row.currentValue !== null;
    touch(tx, assetId, counted ? { currentValue: before?.amount ?? null } : {});
    recordAudit(tx, {
      householdId,
      actor,
      action: 'asset.value_deleted',
      target: targetOf(row),
      detail: { amount: deleted.amount, day: deleted.day, currency: row.currency },
    });
  });
}
