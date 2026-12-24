/** How many digits a currency has after the point: 2 for dollars, 0 for yen. */
export function decimals(currency: string): number {
  const format = new Intl.NumberFormat('en', { style: 'currency', currency });
  return format.resolvedOptions().maximumFractionDigits ?? 2;
}

/**
 * Reads what somebody typed as a price, in the currency's smallest unit. Accepts both "1,234.50"
 * and "1.234,50". Gives null for nothing, and NaN for something that is not a price.
 */
export function parseMoney(text: string, currency: string): number | null {
  const clean = text.replaceAll(/[\s'\p{Sc}]/gu, '');
  if (clean === '') return null;
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(clean)) return Number.NaN;
  const digits = decimals(currency);
  const last = Math.max(clean.lastIndexOf('.'), clean.lastIndexOf(','));
  const after = clean.length - last - 1;
  const separators = clean.replaceAll(/\d/g, '');
  // "1,234" and "1.234.567" group thousands. "1,5" and "1,234.5" end in a fraction.
  const grouped =
    after === 3 && (digits < 3 || clean[last] === ',') && new Set(separators).size < 2;
  const isFraction =
    last >= 0 && !grouped && separators.indexOf(clean[last] ?? '') === separators.length - 1;
  if (last >= 0 && !grouped && !isFraction) return Number.NaN;
  if (isFraction && after > digits) return Number.NaN;
  const whole = (isFraction ? clean.slice(0, last) : clean).replaceAll(/[.,]/g, '');
  const fraction = isFraction ? clean.slice(last + 1) : '';
  return Number((whole || '0') + fraction.padEnd(digits, '0'));
}

/** For putting a stored amount back into a text box. */
export function moneyText(amount: number | null, currency: string): string {
  return amount === null ? '' : (amount / 10 ** decimals(currency)).toFixed(decimals(currency));
}

/** "$12.50" in the household's own currency, and "USD 12.50" in any other. */
export function formatMoney(amount: number, currency: string, own: string): string {
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    currencyDisplay: currency === own ? 'narrowSymbol' : 'code',
  }).format(amount / 10 ** decimals(currency));
}
