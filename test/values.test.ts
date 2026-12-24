import { expect, test } from 'vitest';
import type { Asset, AssetSummary, AuditEntry } from '../src/shared/schemas.ts';
import { dayIn } from '../src/shared/value.ts';
import { openHousehold, SETTINGS } from './helpers.ts';

const TODAY = dayIn(SETTINGS.timeZone);
const values = (asset: Asset) => asset.valuations.map(({ day, amount }) => [day, amount]);

test('what an asset is worth is remembered day by day', async () => {
  const { admin, base, send, add } = await openHousehold();
  const { id } = await add('Painting', { currentValue: 50_000 });
  const path = `/assets/${id}/valuations`;
  const old = await send('post', path, { day: '2020-05-01', amount: 10_000, note: 'Auction' });
  expect(values(old)).toEqual([
    [TODAY, 50_000],
    ['2020-05-01', 10_000],
  ]);
  // Remembering an old value says nothing about now.
  expect(old.currentValue).toBe(50_000);

  // A second value for the same day replaces the first, wherever it is entered.
  const today = await send('post', path, { day: TODAY, amount: 60_000 });
  expect(today.currentValue).toBe(60_000);
  const { stock: _, ...details } = today;
  const edited = await send('put', `/assets/${id}`, { ...details, currentValue: 70_000 });
  expect(values(edited)).toEqual([
    [TODAY, 70_000],
    ['2020-05-01', 10_000],
  ]);

  // Without the latest value, the one before it counts again.
  const [latest, first] = edited.valuations;
  const without = await admin.delete(`${base}${path}/${latest.id}`);
  expect(without.body.currentValue).toBe(10_000);
  expect((await admin.delete(`${base}${path}/${latest.id}`)).status).toBe(404);
  const none = await admin.delete(`${base}${path}/${first.id}`);
  expect(none.body).toMatchObject({ currentValue: null, valuations: [] });

  const history = await admin.get(`${base}/assets/${id}/history`);
  expect(history.body.entries.map((entry: AuditEntry) => entry.action)).toEqual([
    'asset.value_deleted',
    'asset.value_deleted',
    'asset.updated',
    'asset.valued',
    'asset.valued',
    'asset.created',
  ]);
});

test('a value cannot be from the future, or on something in the trash', async () => {
  const { admin, base, add } = await openHousehold();
  const { id } = await add('Painting');
  const say = (day: string) =>
    admin.post(`${base}/assets/${id}/valuations`, { day, amount: 1 }).then((r) => r.status);
  expect(await say('2999-01-01')).toBe(400);
  expect(await say('soon')).toBe(400);
  expect(await say(TODAY)).toBe(200);
  await admin.delete(`${base}/assets/${id}`);
  expect(await say(TODAY)).toBeGreaterThanOrEqual(400);
});

test('emptying the value keeps the list, and a new currency keeps the figures', async () => {
  const { send, add } = await openHousehold();
  const { stock: _, ...lamp } = await add('Lamp', { currency: 'AUD', currentValue: 12_300 });
  const yen = await send('put', `/assets/${lamp.id}`, {
    ...lamp,
    currency: 'JPY',
    currentValue: null,
  });
  // 123 dollars were meant to be 123 yen, which has no cents.
  expect(yen).toMatchObject({ currentValue: null, valuations: [{ day: TODAY, amount: 123 }] });
});

test('assets sort by what they are worth, estimated or not', async () => {
  const { add, get, send } = await openHousehold();
  const year = 365.25 * 86_400_000;
  const ago = (years: number) => new Date(Date.now() - years * year).toISOString().slice(0, 10);
  const straight = { method: 'straight', years: 10, residual: 0 };
  await add('500 by hand', { currentValue: 50_000, purchasePrice: 1 });
  await add('750 after a quarter', {
    purchasePrice: 100_000,
    purchaseDate: ago(2.5),
    depreciation: straight,
  });
  await add('250 at the end', {
    purchasePrice: 900_000,
    purchaseDate: ago(30),
    depreciation: { ...straight, residual: 25_000 },
  });
  await add('640 after two years', {
    purchasePrice: 100_000,
    purchaseDate: ago(2),
    depreciation: { method: 'declining', rate: 20, residual: 0 },
  });
  await add('600 as bought', { purchasePrice: 60_000 });
  await add('700 without a date', { purchasePrice: 70_000, depreciation: straight });
  await add('Nothing known');
  const names = (await get('/assets?sort=value')).assets.map((a: AssetSummary) => a.name);
  expect(names).toEqual([
    '750 after a quarter',
    '700 without a date',
    '640 after two years',
    '600 as bought',
    '500 by hand',
    '250 at the end',
    'Nothing known',
  ]);
  await expect(add('Wrong', { depreciation: { method: 'straight', years: 0 } })).rejects.toThrow();
  await expect(
    send('post', '/templates', { name: 'Laptop', depreciation: straight }),
  ).resolves.toMatchObject({ depreciation: straight });
});
