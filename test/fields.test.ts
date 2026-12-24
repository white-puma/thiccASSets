import { expect, test } from 'vitest';
import { readFieldValue } from '../src/shared/fields.ts';
import type { AuditEntry, CustomField, FieldType } from '../src/shared/schemas.ts';
import { type Client, TestServer } from './helpers.ts';

async function withHousehold() {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const base = `/households/${householdId}`;
  const add = async (type: FieldType, name: string, more = {}): Promise<CustomField> => {
    const { status, body } = await admin.post(`${base}/fields`, { type, name, ...more });
    expect(status, JSON.stringify(body)).toBe(201);
    return body;
  };
  const find = async (q: string) =>
    (await admin.get(`${base}/assets?q=${encodeURIComponent(q)}`)).body.assets.map(
      (a: { name: string }) => a.name,
    );
  return { server, admin, householdId, base, add, find };
}

const idOf = async (client: Client, path: string, name: string) =>
  (await client.get(path)).body.find((item: { name: string }) => item.name === name).id;

test('each type of field reads what people write, and refuses the rest', () => {
  const read = (type: FieldType, value: string) =>
    readFieldValue({ type, choices: [{ id: 'a', name: 'Red' }] }, value);
  expect(read('text', ' as it is ')).toBe('as it is');
  for (const [typed, stored] of [
    ['12.50', '12.5'],
    ['12,5', '12.5'],
    ['1,234', '1234'],
    ['1 234.5', '1234.5'],
    ['-3', '-3'],
    ['twelve', null],
    ['1.2.3', null],
    ['1e9', null],
  ] as const) {
    expect(read('number', typed), typed).toBe(stored);
  }
  expect(read('date', '2026-02-28')).toBe('2026-02-28');
  expect(read('date', '2026-02-30')).toBeNull();
  expect([read('yesNo', 'true'), read('yesNo', 'maybe')]).toEqual(['true', null]);
  expect([read('choice', 'a'), read('choice', 'Red')]).toEqual(['a', null]);
  expect(read('link', 'example.com/manual')).toBe('https://example.com/manual');
  expect(read('link', 'http://nas.local:8080/x')).toBe('http://nas.local:8080/x');
  for (const bad of ['javascript:alert(1)', 'ftp://example.com', 'mailto:a@example.com', 'a b']) {
    expect(read('link', bad), bad).toBeNull();
  }
});

test('assets keep what is filled in, and say what changed', async () => {
  const { admin, base, add } = await withHousehold();
  const power = await add('number', 'Power', { unit: 'W' });
  const colour = await add('choice', 'Colour', { choices: [{ name: 'Red' }, { name: 'Blue' }] });
  const [red, blue] = colour.choices;
  const drill = { name: 'Drill', fields: { [power.id]: '1,200', [colour.id]: red?.id, x: ' ' } };
  const made = (await admin.post(`${base}/assets`, drill)).body;
  expect(made.fields).toEqual({ [power.id]: '1200', [colour.id]: red?.id });

  const path = `${base}/assets/${made.id}`;
  const change = { name: 'Drill', version: made.version, fields: { [colour.id]: blue?.id } };
  expect((await admin.put(path, change)).body.fields).toEqual({ [colour.id]: blue?.id });
  const entries: AuditEntry[] = (await admin.get(`${path}/history`)).body.entries;
  expect(entries[0]?.detail.changes).toEqual({
    [`field:${power.id}`]: { name: 'Power', type: 'number', from: '1200 W', to: null },
    [`field:${colour.id}`]: { name: 'Colour', type: 'choice', from: 'Red', to: 'Blue' },
  });

  for (const [id, value] of [
    [power.id, 'a lot'],
    [colour.id, 'Red'],
    ['unknown', 'x'],
  ] as const) {
    const refused = await admin.post(`${base}/assets`, { name: 'Saw', fields: { [id]: value } });
    expect(refused.status).toBe(400);
    expect(Object.keys(refused.body.error.fields)).toEqual([`fields.${id}`]);
  }
});

test('search finds what is in the fields, also after they change', async () => {
  const { admin, base, add, find } = await withHousehold();
  const plate = await add('text', 'Number plate');
  const colour = await add('choice', 'Colour', { choices: [{ name: 'Crème' }, { name: 'Blue' }] });
  const fields = { [plate.id]: 'ÄBC 123', [colour.id]: colour.choices[0]?.id };
  await admin.post(`${base}/assets`, { name: 'Car', fields });
  await admin.post(`${base}/assets`, { name: 'Bike' });
  expect(await find('abc')).toEqual(['Car']);
  expect(await find('creme 123')).toEqual(['Car']);

  // Another name for a choice keeps it on its assets. A choice left out goes from them.
  const input = { name: 'Paint', version: colour.version };
  const renamed = (
    await admin.put(`${base}/fields/${colour.id}`, {
      ...input,
      choices: [{ id: colour.choices[0]?.id, name: 'Ivory' }],
    })
  ).body;
  expect(renamed).toMatchObject({ name: 'Paint', assetCount: 1 });
  expect(await find('ivory')).toEqual(['Car']);
  expect(await find('creme')).toEqual([]);
  const others = { ...input, version: renamed.version, choices: [{ name: 'Black' }] };
  expect((await admin.put(`${base}/fields/${colour.id}`, others)).body.assetCount).toBe(0);

  expect((await admin.delete(`${base}/fields/${plate.id}`)).status).toBe(204);
  expect(await find('abc')).toEqual([]);
  expect(await find('car')).toEqual(['Car']);
});

test('fields have an order, and can belong to some categories only', async () => {
  const { admin, base, add } = await withHousehold();
  const tools = await idOf(admin, `${base}/categories`, 'Tools');
  const power = await idOf(admin, `${base}/categories`, 'Power tools');
  const vehicles = await idOf(admin, `${base}/categories`, 'Vehicles');
  const volts = await add('number', 'Voltage', { categoryIds: [power, vehicles] });
  const colour = await add('text', 'Colour');
  const list = async (): Promise<CustomField[]> => (await admin.get(`${base}/fields`)).body;
  expect((await list()).map((f) => f.categoryIds?.length ?? null)).toEqual([2, null]);
  await admin.put(`${base}/fields/order`, { ids: [colour.id] });
  expect((await list()).map((f) => f.name)).toEqual(['Colour', 'Voltage']);

  const statuses = async () => (await admin.get(`${base}/statuses`)).body;
  const [first, second] = await statuses();
  await admin.put(`${base}/statuses/order`, { ids: [second.id] });
  expect((await statuses())[0].name).toBe(second.name);
  expect((await admin.put(`${base}/statuses/order`, { ids: [colour.id] })).status).toBe(400);
  expect((await admin.post(`${base}/assets`, { name: 'Saw' })).body.statusId).toBe(second.id);
  expect(first.id).not.toBe(second.id);

  // Its assets move up to the main category, so the field goes along. Without one it ends there,
  // and never turns into a field for everything.
  await admin.delete(`${base}/categories/${power}`);
  const now = async () => (await list()).find((f) => f.id === volts.id)?.categoryIds;
  expect(new Set(await now())).toEqual(new Set([tools, vehicles]));
  await admin.delete(`${base}/categories/${vehicles}`);
  await admin.delete(`${base}/categories/${tools}`);
  expect(await now()).toEqual([]);
});

test('a field needs sensible choices, and keeps its type', async () => {
  const { admin, base, add } = await withHousehold();
  const refused = async (body: object) => (await admin.post(`${base}/fields`, body)).body.error;
  expect((await refused({ type: 'choice', name: 'Size' })).fields).toHaveProperty('choices');
  const twice = [{ name: 'Big' }, { name: 'big' }];
  expect((await refused({ type: 'choice', name: 'Size', choices: twice })).code).toBe('validation');
  expect((await refused({ type: 'text', name: 'X', categoryIds: ['no'] })).fields).toHaveProperty(
    'categoryIds',
  );
  const size = await add('text', 'Size');
  const path = `${base}/fields/${size.id}`;
  const changed = await admin.put(path, { type: 'number', name: 'Size', version: 1 });
  expect(changed.body.type).toBe('text');
  expect((await admin.put(path, { name: 'Old', version: 1 })).body.error.code).toBe('conflict');
});

test('a template outlives what it mentions', async () => {
  const { admin, base, add } = await withHousehold();
  const size = await add('choice', 'Size', { choices: [{ name: 'AA' }, { name: 'AAA' }] });
  const categoryId = await idOf(admin, `${base}/categories`, 'Batteries');
  const input = {
    name: 'Batteries',
    categoryId,
    tracking: 'quantity',
    unit: 'pcs',
    minQuantity: 8,
    tags: ['power'],
    fields: { [size.id]: size.choices[0]?.id },
    serialNumber: 'left out',
  };
  const made = (await admin.post(`${base}/templates`, input)).body;
  expect(made).toMatchObject({ name: 'Batteries', categoryId, minQuantity: 8, tags: ['power'] });
  expect(made).not.toHaveProperty('serialNumber');

  const path = `${base}/templates/${made.id}`;
  const renamed = await admin.put(path, { ...made, name: 'AA batteries' });
  expect(renamed.body).toMatchObject({ name: 'AA batteries', version: 2 });
  expect((await admin.put(path, made)).body.error.code).toBe('conflict');
  const wrong = await admin.post(`${base}/templates`, { name: 'X', categoryId: 'elsewhere' });
  expect(wrong.status).toBe(400);

  await admin.delete(`${base}/categories/${categoryId}`);
  await admin.delete(`${base}/fields/${size.id}`);
  const [left] = (await admin.get(`${base}/templates`)).body;
  expect(left).toMatchObject({ categoryId: null, fields: {}, unit: 'pcs' });
  // What is left of it still makes an asset.
  const asset = await admin.post(`${base}/assets`, { ...left, name: 'Batteries for the clock' });
  expect(asset.status).toBe(201);
  expect((await admin.delete(path)).status).toBe(204);
  expect((await admin.get(`${base}/templates`)).body).toEqual([]);
});
