import type { DateFormat, Household, HouseholdSettings } from '../../shared/schemas.ts';

const CURRENCY_BY_REGION: Record<string, string> = {
  AU: 'AUD',
  NZ: 'NZD',
  US: 'USD',
  CA: 'CAD',
  GB: 'GBP',
  IN: 'INR',
  JP: 'JPY',
  CH: 'CHF',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
  CZ: 'CZK',
  ZA: 'ZAR',
  SG: 'SGD',
  BR: 'BRL',
  MX: 'MXN',
};
const EURO = new Set('AT BE HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES'.split(' '));

/** A sensible starting point from the browser, so most people only confirm it. */
export function guessSettings(): Omit<HouseholdSettings, 'name'> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  // Many Australian browsers are set to US English, so the time zone is the better clue.
  const region = timeZone.startsWith('Australia/')
    ? 'AU'
    : timeZone === 'Pacific/Auckland'
      ? 'NZ'
      : (new Intl.Locale(navigator.language).maximize().region ?? 'AU');
  const american = region === 'US';
  return {
    timeZone,
    currency: CURRENCY_BY_REGION[region] ?? (EURO.has(region) ? 'EUR' : 'USD'),
    dateFormat: american ? 'MM/dd/yyyy' : 'dd/MM/yyyy',
    timeFormat: ['AU', 'NZ', 'US', 'CA', 'IN'].includes(region) ? '12h' : '24h',
    measurementSystem: american ? 'imperial' : 'metric',
  };
}

export const timeZones = (): string[] =>
  [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])].toSorted();

export function currencies(): { code: string; label: string }[] {
  const names = new Intl.DisplayNames('en', { type: 'currency' });
  return Intl.supportedValuesOf('currency').map((code) => ({
    code,
    label: `${code} · ${names.of(code)}`,
  }));
}

export function formatDate(iso: string | Date, format: DateFormat, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: format === 'd MMM yyyy' ? 'short' : '2-digit',
    day: format === 'd MMM yyyy' ? 'numeric' : '2-digit',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return format
    .replace('yyyy', get('year'))
    .replace(/MMM|MM/, get('month'))
    .replace(/dd|\bd\b/, get('day'));
}

type Clock = Pick<Household, 'dateFormat' | 'timeFormat' | 'timeZone'>;

export function formatDateTime(iso: string, clock: Clock): string {
  const time = new Intl.DateTimeFormat('en', {
    timeZone: clock.timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: clock.timeFormat === '12h' ? 'h12' : 'h23',
  }).format(new Date(iso));
  return `${formatDate(iso, clock.dateFormat, clock.timeZone)}, ${time.toLowerCase()}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 ** 2) return `${Math.ceil(bytes / 1024)} KB`;
  const [power, unit] =
    bytes < 1024 ** 3 ? [2, 'MB'] : bytes < 1024 ** 4 ? [3, 'GB'] : ([4, 'TB'] as const);
  return `${Number((bytes / 1024 ** power).toFixed(1))} ${unit}`;
}
