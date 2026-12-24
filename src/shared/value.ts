import type { Depreciation } from './schemas.ts';

/** The date of a moment where somebody lives, such as "2026-12-24". */
export const dayIn = (timeZone: string, moment = new Date()): string =>
  moment.toLocaleDateString('en-CA', { timeZone });

interface Priced {
  purchaseDate: string | null;
  purchasePrice: number | null;
  currentValue: number | null;
  depreciation: Depreciation | null;
}

/** What is left of the price by then. Gives null without a price, a date and a way to lose value. */
export function estimate(asset: Omit<Priced, 'currentValue'>, day: string): number | null {
  const { purchaseDate, purchasePrice: price, depreciation } = asset;
  if (!depreciation || !purchaseDate || price === null) return null;
  const years = Math.max(0, (Date.parse(day) - Date.parse(purchaseDate)) / 86_400_000 / 365.25);
  const left =
    depreciation.method === 'straight'
      ? price - (price - depreciation.residual) * Math.min(1, years / depreciation.years)
      : price * (1 - depreciation.rate / 100) ** years;
  // Something that cost less than what it should keep does not get more expensive.
  return Math.round(Math.max(left, Math.min(depreciation.residual, price)));
}

/** What an asset is worth. What somebody said always wins from what the app works out. */
export function worth(asset: Priced, day: string): { amount: number; estimated: boolean } | null {
  if (asset.currentValue !== null) return { amount: asset.currentValue, estimated: false };
  const amount = estimate(asset, day);
  return amount === null ? null : { amount, estimated: true };
}

/**
 * Reads how something loses value from a spreadsheet. "20%" is a share of what is left each year,
 * and "5 years" the time until nothing is left. An amount after it, as in "5 years, then 100",
 * is what it keeps. Words do not matter, so this works in every language.
 */
export function readDepreciation(
  cell: string | number,
  readAmount: (text: string) => number | null,
): Depreciation | null {
  // Excel keeps "20%" as 0.2.
  const text = typeof cell === 'number' && cell > 0 && cell < 1 ? `${cell * 100}%` : String(cell);
  const [found, digits = '', percent] = /(\d+(?:[.,]\d+)?)\s*(%)?/.exec(text) ?? [];
  if (!found) return null;
  const number = Number(digits.replace(',', '.'));
  const [rest] = /\d[\d.,\s]*/.exec(text.slice(text.indexOf(found) + found.length)) ?? [];
  const residual = rest ? readAmount(rest.trim()) : 0;
  if (residual === null || Number.isNaN(residual)) return null;
  if (percent) {
    const rate = Math.round(number * 10_000) / 10_000;
    return rate >= 0.1 && rate <= 99 ? { method: 'declining', rate, residual } : null;
  }
  return Number.isInteger(number) && number >= 1 && number <= 100
    ? { method: 'straight', years: number, residual }
    : null;
}
