import { expect, test } from 'vitest';
import { parseMoney } from './money.ts';
import { dayIn, estimate, readDepreciation, worth } from './value.ts';

const bought = { purchaseDate: '2024-01-01', purchasePrice: 100_000 };

test('the same amount every year, until only the rest is left', () => {
  const laptop = {
    ...bought,
    depreciation: { method: 'straight', years: 4, residual: 20_000 } as const,
  };
  expect(estimate(laptop, '2023-06-01')).toBe(100_000);
  expect(estimate(laptop, '2024-01-01')).toBe(100_000);
  expect(estimate(laptop, '2026-01-01')).toBeCloseTo(60_000, -2);
  expect(estimate(laptop, '2028-06-01')).toBe(20_000);
  expect(estimate(laptop, '2099-01-01')).toBe(20_000);
});

test('the same share every year, but never less than the rest', () => {
  const car = {
    ...bought,
    depreciation: { method: 'declining', rate: 20, residual: 30_000 } as const,
  };
  expect(estimate(car, '2025-01-01')).toBeCloseTo(80_000, -2);
  expect(estimate(car, '2026-01-01')).toBeCloseTo(64_000, -2);
  expect(estimate(car, '2040-01-01')).toBe(30_000);
  // Bought for less than that, it does not get more expensive.
  expect(estimate({ ...car, purchasePrice: 10_000 }, '2025-01-01')).toBe(10_000);
});

test('what somebody says always wins, and nothing is made up', () => {
  const asset = {
    ...bought,
    currentValue: null,
    depreciation: { method: 'straight', years: 4, residual: 0 } as const,
  };
  expect(worth(asset, '2028-06-01')).toEqual({ amount: 0, estimated: true });
  expect(worth({ ...asset, currentValue: 5 }, '2028-06-01')).toEqual({
    amount: 5,
    estimated: false,
  });
  expect(worth({ ...asset, depreciation: null }, '2025-01-01')).toBeNull();
  expect(worth({ ...asset, purchaseDate: null }, '2025-01-01')).toBeNull();
  expect(worth({ ...asset, purchasePrice: null }, '2025-01-01')).toBeNull();
});

test('a spreadsheet can say it in many ways', () => {
  const read = (cell: string | number) => readDepreciation(cell, (text) => parseMoney(text, 'AUD'));
  expect(read('5 years')).toEqual({ method: 'straight', years: 5, residual: 0 });
  expect(read('5 years, then $1,100.00')).toEqual({
    method: 'straight',
    years: 5,
    residual: 110_000,
  });
  expect(read('5 Jahre, danach 100')).toEqual({ method: 'straight', years: 5, residual: 10_000 });
  expect(read(5)).toEqual({ method: 'straight', years: 5, residual: 0 });
  expect(read('20%')).toEqual({ method: 'declining', rate: 20, residual: 0 });
  expect(read('12.5 % a year, at least $50')).toEqual({
    method: 'declining',
    rate: 12.5,
    residual: 5000,
  });
  expect(read(0.2)).toEqual({ method: 'declining', rate: 20, residual: 0 });
  expect(read(0.07)).toEqual({ method: 'declining', rate: 7, residual: 0 });
  for (const cell of ['no', '', '0%', '100%', '2.5 years', '500 years', 0]) {
    expect(read(cell)).toBeNull();
  }
});

test('a day starts where the household is', () => {
  const moment = new Date('2026-12-24T14:30:00Z');
  expect(dayIn('Australia/Sydney', moment)).toBe('2026-12-25');
  expect(dayIn('America/New_York', moment)).toBe('2026-12-24');
});
