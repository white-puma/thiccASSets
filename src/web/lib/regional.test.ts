import { expect, test } from 'vitest';
import { formatBytes, formatDate, formatDateTime } from './regional.ts';

test.each([
  ['dd/MM/yyyy', '05/03/2026'],
  ['MM/dd/yyyy', '03/05/2026'],
  ['yyyy-MM-dd', '2026-03-05'],
  ['d MMM yyyy', '5 Mar 2026'],
] as const)('dates follow the household format %s', (format, expected) => {
  expect(formatDate('2026-03-04T20:00:00Z', format, 'Australia/Sydney')).toBe(expected);
});

test('times follow the household clock and time zone', () => {
  const clock = { dateFormat: 'dd/MM/yyyy', timeZone: 'Australia/Perth' } as const;
  const at = '2026-03-04T16:05:00Z';
  expect(formatDateTime(at, { ...clock, timeFormat: '24h' })).toBe('05/03/2026, 00:05');
  expect(formatDateTime(at, { ...clock, timeFormat: '12h' })).toMatch(/^05\/03\/2026, 12:05\sam$/);
});

test('file sizes are readable', () => {
  const sizes = [0, 10, 2048, 5_400_000, 3 * 1024 ** 3, 2.5 * 1024 ** 4];
  expect(sizes.map(formatBytes)).toEqual(['0 KB', '1 KB', '2 KB', '5.1 MB', '3 GB', '2.5 TB']);
});
