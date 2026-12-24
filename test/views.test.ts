import { expect, test } from 'vitest';
import type { CustomField, SavedView } from '../src/shared/schemas.ts';
import { openHousehold } from './helpers.ts';

test('a view is for whoever saved it, or for the whole household', async () => {
  const { server, admin, householdId, base, get, send, as } = await openHousehold();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const rita = await server.addMember(admin, householdId, 'read_only', 'Rita');
  const own = as(sam);
  const [category] = await get('/categories');
  const filters = { q: 'drill', categoryId: category.id, inside: false, sort: 'value' };
  const mine: SavedView = await own.send('post', '/views', { name: 'Tools', filters });
  expect(mine).toMatchObject({ filters, shared: false, by: 'Sam', editable: true, version: 1 });
  expect(await get('/views')).toEqual([]);
  expect((await admin.delete(`${base}/views/${mine.id}`)).status).toBe(404);

  const change = { name: 'All tools', filters, shared: true, version: 1 };
  expect((await sam.put(`${base}/views/${mine.id}`, change)).body).toMatchObject({ version: 2 });
  expect((await sam.put(`${base}/views/${mine.id}`, change)).status).toBe(409);
  expect(await as(rita).get('/views')).toMatchObject([{ name: 'All tools', editable: false }]);
  expect(await get('/views')).toMatchObject([{ name: 'All tools', by: 'Sam', editable: true }]);
  const refused = await rita.put(`${base}/views/${mine.id}`, {
    ...change,
    version: 2,
    shared: false,
  });
  expect(refused.status).toBe(403);
  expect((await rita.delete(`${base}/views/${mine.id}`)).status).toBe(403);

  // Looking is enough to keep views, but not to give them to everybody.
  await as(rita).send('post', '/views', { name: 'Rita only', filters: {} });
  expect((await rita.post(`${base}/views`, { name: 'x', filters: {}, shared: true })).status).toBe(
    403,
  );
  const odd = { name: 'Odd', filters: { sort: 'anything' } };
  expect((await sam.post(`${base}/views`, odd)).status).toBe(400);

  // What they shared stays when they leave. The rest goes.
  await own.send('post', '/views', { name: 'Sam only', filters: {} });
  expect((await sam.delete(`${base}/membership`)).status).toBe(204);
  const rows = server.running.db.$client.prepare('select name from saved_view').pluck().all();
  expect(rows).toEqual(['All tools', 'Rita only']);
  expect((await admin.delete(`${base}/views/${mine.id}`)).status).toBe(204);
  expect(await send('post', '/views', { name: 'New', filters: {} })).toMatchObject({ by: 'Alex' });
});

test('assets can be found and sorted by the fields a household has added', async () => {
  const { get, add, send } = await openHousehold();
  const field = (name: string, type: string, more = {}): Promise<CustomField> =>
    send('post', '/fields', { name, type, ...more });
  const plate = await field('Number plate', 'text');
  const power = await field('Power', 'number', { unit: 'W' });
  const serviced = await field('Serviced', 'date');
  const working = await field('Working', 'yesNo');
  const size = await field('Size', 'choice', {
    choices: [{ name: 'Small' }, { name: 'Medium' }, { name: 'Large' }],
  });
  const [small, medium, large] = size.choices.map((choice) => choice.id);
  await add('Car', {
    fields: { [plate.id]: 'CAFÉ 12', [power.id]: '90000', [size.id]: large },
  });
  await add('Bike', {
    fields: { [power.id]: '250', [serviced.id]: '2026-03-01', [size.id]: medium },
  });
  await add('Drill', {
    fields: { [power.id]: '1200.5', [serviced.id]: '2025-11-20', [working.id]: 'true' },
  });
  await add('Fan', { fields: { [working.id]: 'false', [size.id]: small } });

  const find = async (query: Record<string, string>) =>
    (await get(`/assets?${new URLSearchParams(query)}`)).assets.map(
      (a: { name: string }) => a.name,
    );
  expect(await find({ fieldId: plate.id })).toEqual(['Car']);
  expect(await find({ fieldId: plate.id, fieldIs: 'cafe' })).toEqual(['Car']);
  expect(await find({ fieldId: plate.id, fieldIs: 'xyz' })).toEqual([]);
  expect(await find({ fieldId: plate.id, fieldIs: 'none' })).toEqual(['Bike', 'Drill', 'Fan']);
  expect(await find({ fieldId: power.id, fieldFrom: '1000' })).toEqual(['Car', 'Drill']);
  expect(await find({ fieldId: power.id, fieldFrom: '250', fieldTo: '1,200.5' })).toEqual([
    'Bike',
    'Drill',
  ]);
  expect(await find({ fieldId: serviced.id, fieldTo: '2025-12-31' })).toEqual(['Drill']);
  expect(await find({ fieldId: working.id, fieldIs: 'true' })).toEqual(['Drill']);
  expect(await find({ fieldId: size.id, fieldIs: medium ?? '' })).toEqual(['Bike']);
  // A field that is gone finds nothing, rather than everything.
  expect(await find({ fieldId: 'no-such-field' })).toEqual([]);

  expect(await find({ sort: `field:${power.id}` })).toEqual(['Bike', 'Drill', 'Car', 'Fan']);
  expect(await find({ sort: `field:${size.id}` })).toEqual(['Fan', 'Bike', 'Car', 'Drill']);
  expect(await find({ sort: `field:${working.id}` })).toEqual(['Drill', 'Fan', 'Bike', 'Car']);
  expect(await find({ sort: `field:${serviced.id}` })).toEqual(['Drill', 'Bike', 'Car', 'Fan']);
  expect(await find({ sort: 'field:no-such-field' })).toEqual(['Bike', 'Car', 'Drill', 'Fan']);
});
