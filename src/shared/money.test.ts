import { expect, test } from 'vitest';
import { formatMoney, moneyText, parseMoney } from './money.ts';

test('prices are read the way people type them', () => {
  const aud = (text: string) => parseMoney(text, 'AUD');
  expect(aud('')).toBeNull();
  expect(aud('  ')).toBeNull();
  expect(aud('12')).toBe(1200);
  expect(aud('12.5')).toBe(1250);
  expect(aud('$1,234.50')).toBe(123_450);
  expect(aud('1.234,50 €')).toBe(123_450);
  expect(aud('1,234')).toBe(123_400);
  expect(aud('1.234.567')).toBe(123_456_700);
  expect(aud('1 234,5')).toBe(123_450);
  expect(aud('.99')).toBe(99);
  expect(aud('0')).toBe(0);
  for (const wrong of ['abc', '-5', '1.2345', '12..5', '1,2,3', '12 dollars']) {
    expect(aud(wrong), wrong).toBeNaN();
  }
  expect(parseMoney('1500', 'JPY')).toBe(1500);
  expect(parseMoney('1.5', 'JPY')).toBeNaN();
  expect(parseMoney('1.250', 'KWD')).toBe(1250);
});

test('prices are written in the household’s way', () => {
  expect(moneyText(1250, 'AUD')).toBe('12.50');
  expect(moneyText(1500, 'JPY')).toBe('1500');
  expect(moneyText(null, 'AUD')).toBe('');
  expect(formatMoney(123_450, 'AUD', 'AUD')).toBe('$1,234.50');
  expect(formatMoney(123_450, 'USD', 'AUD').replace(/\s/, ' ')).toBe('USD 1,234.50');
});
