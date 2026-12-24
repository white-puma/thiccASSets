import { expect, test } from 'vitest';
import { emptyOldTrash } from '../src/server/services/assets.ts';
import type { Asset, AssetSummary, Location } from '../src/shared/schemas.ts';
import { type Client, SETTINGS, TestServer } from './helpers.ts';

/** A household with a few nested locations: Home › Garage › Workbench › Drawer 4, and Home › Study. */
async function furnished() {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const base = `/households/${householdId}`;
  const place = async (name: string, parentId: string | null = null): Promise<string> =>
    (await admin.post(`${base}/locations`, { name, parentId })).body.id;
  const home = await place('Home');
  const garage = await place('Garage', home);
  const workbench = await place('Workbench', garage);
  const drawer = await place('Drawer 4', workbench);
  const study = await place('Study', home);
  const add = async (body: Record<string, unknown>): Promise<Asset> => {
    const response = await admin.post(`${base}/assets`, body);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body;
  };
  const find = async (query: string): Promise<string[]> => {
    const response = await admin.get(`${base}/assets?${query}`);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body.total).toBe(response.body.assets.length);
    return response.body.assets.map((a: AssetSummary) => a.name);
  };
  return { server, admin, householdId, base, home, garage, workbench, drawer, study, add, find };
}

const idOf = async (client: Client, path: string, name: string): Promise<string> =>
  (await client.get(path)).body.find((x: { name: string }) => x.name === name).id;

test('locations nest without a limit, and moving one takes everything along', async () => {
  const { admin, base, garage, workbench, drawer, study, add, find } = await furnished();
  let parentId = drawer;
  for (let depth = 0; depth < 60; depth++) {
    parentId = (await admin.post(`${base}/locations`, { name: `Box ${depth}`, parentId })).body.id;
  }
  await add({ name: 'Tiny screw', stock: { locationId: parentId } });
  expect(await find(`locationId=${garage}`)).toEqual(['Tiny screw']);
  expect(await find(`locationId=${garage}&inside=false`)).toEqual([]);

  const move = { name: 'Workbench', type: 'furniture', parentId: study, version: 1 };
  expect((await admin.put(`${base}/locations/${workbench}`, move)).status).toBe(200);
  expect(await find(`locationId=${garage}`)).toEqual([]);
  expect(await find(`locationId=${study}`)).toEqual(['Tiny screw']);
});

test('a location cannot end up inside itself', async () => {
  const { admin, base, garage, drawer } = await furnished();
  for (const parentId of [garage, drawer]) {
    const loop = { name: 'Garage', parentId, version: 1 };
    const refused = await admin.put(`${base}/locations/${garage}`, loop);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({
      code: 'inside_itself',
      fields: { parentId: 'inside_itself' },
    });
  }
  const missing = { name: 'Garage', parentId: 'missing', version: 1 };
  expect((await admin.put(`${base}/locations/${garage}`, missing)).status).toBe(400);
  const old = { name: 'Garage', version: 7 };
  expect((await admin.put(`${base}/locations/${garage}`, old)).body.error.code).toBe('conflict');
});

test('deleting a location moves what is inside up one level', async () => {
  const { admin, base, home, garage, workbench, drawer, add } = await furnished();
  const drill = await add({ name: 'Drill', stock: { locationId: workbench } });
  const screws = await add({
    name: 'Screws',
    tracking: 'quantity',
    stock: { locationId: workbench, quantity: 30 },
  });
  await admin.post(`${base}/assets/${screws.id}/move`, { to: garage, quantity: 10 });

  expect((await admin.delete(`${base}/locations/${workbench}`)).status).toBe(204);
  const read = async (id: string): Promise<Asset> => (await admin.get(`${base}/assets/${id}`)).body;
  expect(await read(drill.id)).toMatchObject({
    homeLocationId: garage,
    stock: [{ locationId: garage, quantity: 1 }],
  });
  // The two heaps of screws are now in the same place, so they are one.
  expect((await read(screws.id)).stock).toEqual([{ locationId: garage, quantity: 30, spot: '' }]);
  const locations: Location[] = (await admin.get(`${base}/locations`)).body;
  expect(locations.find((l) => l.id === drawer)?.parentId).toBe(garage);
  expect(locations.find((l) => l.id === garage)?.assetCount).toBe(2);

  await admin.delete(`${base}/locations/${garage}`);
  await admin.delete(`${base}/locations/${home}`);
  expect((await read(drill.id)).stock).toEqual([{ locationId: null, quantity: 1, spot: '' }]);
});

test('an asset keeps every detail, and says what changed', async () => {
  const { admin, base, drawer, study, add } = await furnished();
  const sam = (
    await admin.post(`${base}/people`, {
      name: 'Sam',
    })
  ).body.id;
  const alex = await idOf(admin, `${base}/people`, 'Alex');
  const tools = await idOf(admin, `${base}/categories`, 'Power tools');
  const details = {
    name: 'Cordless drill',
    description: '18 V',
    assetTag: 'HOME-7',
    categoryId: tools,
    condition: 'good',
    manufacturer: 'Makita Corporation',
    brand: 'Makita',
    model: 'DHP482',
    serialNumber: 'SN-0042',
    barcode: '0088381654890',
    tags: ['DIY', 'battery'],
    ownerId: alex,
    coOwnerIds: [sam, alex],
    purchaseDate: '2024-02-29',
    purchasePrice: 19_900,
    retailer: 'Hardware shop',
    currentValue: 12_000,
    replacementValue: 24_950,
    warrantyUntil: '2027-02-28',
    notes: 'Lent to nobody, ever.',
  };
  const made = await add({ ...details, stock: { locationId: drawer, spot: 'Left side' } });
  expect(made).toMatchObject({
    ...details,
    tags: ['DIY', 'battery'],
    // The main owner is not listed twice.
    coOwnerIds: [sam],
    number: 1,
    currency: 'AUD',
    homeLocationId: drawer,
    stock: [{ locationId: drawer, quantity: 1, spot: 'Left side' }],
  });
  expect((await add({ name: 'Second' })).number).toBe(2);

  const change = {
    ...details,
    name: 'Drill',
    ownerId: sam,
    coOwnerIds: [],
    tags: ['diy'],
    purchasePrice: 18_000,
    notes: 'Changed',
    homeLocationId: study,
    version: made.version,
  };
  const changed = await admin.put(`${base}/assets/${made.id}`, change);
  expect(changed.status).toBe(200);
  expect(changed.body).toMatchObject({ name: 'Drill', ownerId: sam, tags: ['DIY'], version: 2 });
  expect((await admin.put(`${base}/assets/${made.id}`, change)).body.error.code).toBe('conflict');
  // "battery" went away with the last asset that had it.
  expect((await admin.get(`${base}/tags`)).body).toMatchObject([{ name: 'DIY', assetCount: 1 }]);

  const history = (await admin.get(`${base}/assets/${made.id}/history`)).body.entries;
  expect(history).toMatchObject([
    {
      action: 'asset.updated',
      actorName: 'Alex',
      detail: {
        changes: {
          name: { from: 'Cordless drill', to: 'Drill' },
          ownerId: { from: 'Alex', to: 'Sam' },
          coOwnerIds: { from: ['Sam'], to: [] },
          purchasePrice: { from: 19_900, to: 18_000 },
          homeLocationId: { from: 'Home › Garage › Workbench › Drawer 4', to: 'Home › Study' },
          notes: {},
        },
      },
    },
    { action: 'asset.created', detail: { to: 'Home › Garage › Workbench › Drawer 4' } },
  ]);
});

test('an asset can be away from where it belongs', async () => {
  const { admin, base, drawer, study, add } = await furnished();
  const { id } = await add({ name: 'Drill', stock: { locationId: drawer } });
  const move = (body: object) => admin.post(`${base}/assets/${id}/move`, body);

  const away = (await move({ to: study, makeHome: false, spot: 'On the desk' })).body;
  expect(away).toMatchObject({
    homeLocationId: drawer,
    stock: [{ locationId: study, spot: 'On the desk' }],
  });
  expect((await move({ to: study })).body.homeLocationId).toBe(study);
  // Somebody who still sees it in the drawer is told, and nothing moves.
  expect((await move({ from: drawer, to: null })).body.error.code).toBe('conflict');
  expect((await move({ to: 'missing' })).body.error.fields).toHaveProperty('to');
});

test('a quantity is split, joined and counted across locations', async () => {
  const { admin, base, garage, study, add, find } = await furnished();
  const { id } = await add({
    name: 'Chairs',
    tracking: 'quantity',
    unit: 'pcs',
    minQuantity: 4,
    stock: { locationId: garage, quantity: 12 },
  });
  const move = (body: object) => admin.post(`${base}/assets/${id}/move`, body);
  const split = (await move({ from: garage, to: study, quantity: 4 })).body;
  expect(split.stock).toEqual([
    { locationId: garage, quantity: 8, spot: '' },
    { locationId: study, quantity: 4, spot: '' },
  ]);
  expect((await move({ from: study, to: garage, quantity: 5 })).body.error.code).toBe('validation');
  expect(await find(`locationId=${study}`)).toEqual(['Chairs']);
  expect((await move({ from: study, to: garage })).body.stock).toEqual([
    { locationId: garage, quantity: 12, spot: '' },
  ]);

  const asset: Asset = (await admin.get(`${base}/assets/${id}`)).body;
  const set = (stock: object[], version = asset.version) =>
    admin.put(`${base}/assets/${id}/stock`, { stock, version });
  expect(await find('low=true')).toEqual([]);
  const twice = [{ locationId: garage, quantity: 1 }, { locationId: garage }];
  expect((await set(twice)).body.error.code).toBe('validation');
  // Empty, but it still says where the chairs are kept.
  expect((await set([{ locationId: garage, quantity: 0 }])).body.stock).toHaveLength(1);
  expect((await set([{ locationId: garage, quantity: 9 }])).body.error.code).toBe('conflict');
  expect(await find('low=true')).toEqual(['Chairs']);

  const { tracking: _, ...rest } = asset;
  const one = { ...rest, tracking: 'single', version: asset.version + 1 };
  expect((await admin.put(`${base}/assets/${id}`, one)).body.error.fields).toHaveProperty(
    'tracking',
  );
});

test('search finds words in the details and in the names around an asset', async () => {
  const { admin, base, drawer, study, add, find } = await furnished();
  const sam = (await admin.post(`${base}/people`, { name: 'Zoë' })).body.id;
  const kitchen = await idOf(admin, `${base}/categories`, 'Kitchen appliances');
  await add({
    name: 'Café crème machine',
    serialNumber: 'XK-99_100%',
    categoryId: kitchen,
    ownerId: sam,
    tags: ['Breakfast'],
    stock: { locationId: study },
  });
  await add({ name: 'Drill', brand: 'Makita', stock: { locationId: drawer } });

  for (const q of [
    'cafe',
    'CREME machine',
    'k-99',
    '99_100%',
    'zoe',
    'breakfast',
    'kitchen',
    'appliances study',
    '#1',
    'in use cafe',
  ]) {
    expect(await find(`q=${encodeURIComponent(q)}`), q).toEqual(['Café crème machine']);
  }
  // Something in a drawer of the workbench is also something in the garage.
  expect(await find('q=garage')).toEqual(['Drill']);
  expect(await find('q=home&sort=newest')).toEqual(['Drill', 'Café crème machine']);
  expect(await find('q=makita%20cafe')).toEqual([]);
  expect(await find('q=99%25')).toEqual([]);
});

test('filters, special groups and sorting', async () => {
  const { admin, base, garage, add, find } = await furnished();
  const tools = await idOf(admin, `${base}/categories`, 'Tools');
  const power = await idOf(admin, `${base}/categories`, 'Power tools');
  const sold = await idOf(admin, `${base}/statuses`, 'Sold');
  const alex = await idOf(admin, `${base}/people`, 'Alex');
  await add({ name: 'b saw', categoryId: power, currentValue: 100, tags: ['Loud'] });
  await add({ name: 'A hammer', categoryId: tools, ownerId: alex, purchasePrice: 900 });
  await add({ name: 'Old car', statusId: sold, stock: { locationId: garage } });

  expect(await find('')).toEqual(['A hammer', 'b saw']);
  expect(await find('sort=value')).toEqual(['A hammer', 'b saw']);
  expect(await find('sort=newest')).toEqual(['A hammer', 'b saw']);
  expect(await find('sort=number')).toEqual(['b saw', 'A hammer']);
  expect(await find('view=gone')).toEqual(['Old car']);
  expect(await find(`statusId=${sold}`)).toEqual(['Old car']);
  expect(await find(`categoryId=${tools}`)).toEqual(['A hammer', 'b saw']);
  expect(await find(`categoryId=${power}`)).toEqual(['b saw']);
  expect(await find('categoryId=none&view=gone')).toEqual(['Old car']);
  expect(await find(`ownerId=${alex}`)).toEqual(['A hammer']);
  expect(await find('ownerId=none')).toEqual(['b saw']);
  expect(await find('locationId=none')).toEqual(['A hammer', 'b saw']);
  expect(await find('tag=loud')).toEqual(['b saw']);
  const page = (await admin.get(`${base}/assets?limit=1&offset=1`)).body;
  expect(page).toMatchObject({ total: 2, assets: [{ name: 'b saw' }] });
});

test('one change for many assets happens to all of them or to none', async () => {
  const { admin, base, garage, study, add, find } = await furnished();
  const drill = await add({ name: 'Drill', stock: { locationId: garage } });
  const chairs = await add({
    name: 'Chairs',
    tracking: 'quantity',
    stock: { locationId: garage, quantity: 6 },
  });
  await admin.post(`${base}/assets/${chairs.id}/move`, { to: null, quantity: 2 });
  const ids = [drill.id, chairs.id];
  const bulk = (change: object, some = ids) =>
    admin.post(`${base}/assets/bulk`, { ids: some, change });

  expect((await bulk({ action: 'move', to: study }, [...ids, 'missing'])).status).toBe(404);
  expect(await find(`locationId=${study}`)).toEqual([]);
  expect((await bulk({ action: 'move', to: study })).status).toBe(204);
  expect(await find(`locationId=${study}`)).toEqual(['Chairs', 'Drill']);
  expect((await admin.get(`${base}/assets/${chairs.id}`)).body.stock).toEqual([
    { locationId: study, quantity: 6, spot: '' },
  ]);

  const missing = await idOf(admin, `${base}/statuses`, 'Missing');
  await bulk({ action: 'status', statusId: missing });
  expect(await find(`statusId=${missing}`)).toEqual(['Chairs', 'Drill']);
  expect((await bulk({ action: 'owner', ownerId: 'nobody' })).status).toBe(400);
  await bulk({ action: 'archive' }, [drill.id]);
  expect(await find('')).toEqual(['Chairs']);
  expect(await find('view=archived')).toEqual(['Drill']);
  await bulk({ action: 'unarchive' }, [drill.id]);
  expect(await find('')).toEqual(['Chairs', 'Drill']);
});

test('the trash gives assets back, and empties itself after 30 days', async () => {
  const { server, admin, householdId, base, drawer, add, find } = await furnished();
  const { id } = await add({
    name: 'Drill',
    assetTag: 'T-1',
    tags: ['DIY'],
    stock: { locationId: drawer },
  });
  expect((await admin.delete(`${base}/trash/${id}`)).status).toBe(404);
  expect((await admin.delete(`${base}/assets/${id}`)).status).toBe(204);
  expect(await find('')).toEqual([]);
  expect(await find('view=trash')).toEqual(['Drill']);
  expect((await admin.post(`${base}/assets/${id}/move`, { to: null })).status).toBe(404);
  const clash = await admin.post(`${base}/assets`, { name: 'Other', assetTag: 'T-1' });
  expect(clash.body.error).toMatchObject({ code: 'tag_taken', fields: { assetTag: 'tag_taken' } });

  await admin.post(`${base}/assets/bulk`, { ids: [id], change: { action: 'restore' } });
  expect(await find(`locationId=${drawer}`)).toEqual(['Drill']);

  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  expect((await sam.delete(`${base}/assets/${id}`)).status).toBe(204);
  expect((await sam.delete(`${base}/trash/${id}`)).status).toBe(403);

  const { db } = server.running;
  const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  emptyOldTrash(db, inDays(29));
  expect(await find('view=trash')).toEqual(['Drill']);
  emptyOldTrash(db, inDays(31));
  expect(await find('view=trash')).toEqual([]);
  expect((await admin.get(`${base}/tags`)).body).toEqual([]);
  expect((await admin.get(`${base}/activity`)).body.entries[0]).toMatchObject({
    action: 'asset.deleted',
    actorName: 'ThiccASSets',
    targetName: 'Drill',
  });
  // Its number is not given to anything else.
  expect((await add({ name: 'Next' })).number).toBe(2);
});

test('emptying the trash leaves everything else alone', async () => {
  const { server, admin, base, add, find } = await furnished();
  const other = (await admin.post('/households', { ...SETTINGS, name: 'Next Door' })).body.id;
  const theirs = (await admin.post(`/households/${other}/assets`, { name: 'Theirs' })).body.id;
  await admin.delete(`/households/${other}/assets/${theirs}`);
  await add({ name: 'Kept' });
  for (const name of ['One', 'Two']) {
    await admin.delete(`${base}/assets/${(await add({ name })).id}`);
  }
  expect((await admin.delete(`${base}/trash`)).status).toBe(204);
  expect(await find('view=trash')).toEqual([]);
  expect(await find('')).toEqual(['Kept']);
  expect((await admin.get(`/households/${other}/assets?view=trash`)).body.total).toBe(1);
  const rows = server.running.db.$client.prepare('select count(*) from stock').pluck().get();
  expect(rows).toBe(2);
});

test('categories and statuses can be changed without losing assets', async () => {
  const { admin, base, add } = await furnished();
  const tools = await idOf(admin, `${base}/categories`, 'Tools');
  const power = await idOf(admin, `${base}/categories`, 'Power tools');
  const saw = await add({ name: 'Saw', categoryId: power });
  const read = async (): Promise<Asset> => (await admin.get(`${base}/assets/${saw.id}`)).body;

  const third = await admin.post(`${base}/categories`, { name: 'Saws', parentId: power });
  expect(third.body.error.fields).toHaveProperty('parentId');
  const vehicles = await idOf(admin, `${base}/categories`, 'Vehicles');
  const under = { name: 'Tools', parentId: vehicles, version: 1 };
  expect((await admin.put(`${base}/categories/${tools}`, under)).body.error.code).toBe(
    'inside_itself',
  );
  await admin.delete(`${base}/categories/${power}`);
  expect((await read()).categoryId).toBe(tools);
  await admin.delete(`${base}/categories/${tools}`);
  expect((await read()).categoryId).toBeNull();
  const left = (await admin.get(`${base}/categories`)).body;
  expect(left.find((c: { name: string }) => c.name === 'Hand tools').parentId).toBeNull();

  const statuses = (await admin.get(`${base}/statuses`)).body;
  expect(statuses[0]).toMatchObject({ id: saw.statusId, name: 'In use', assetCount: 1 });
  const stored = await idOf(admin, `${base}/statuses`, 'Stored away');
  await admin.delete(`${base}/statuses/${saw.statusId}?replaceWith=${stored}`);
  expect((await read()).statusId).toBe(stored);
  for (const { id } of statuses.slice(1)) await admin.delete(`${base}/statuses/${id}`);
  const last = (await admin.get(`${base}/statuses`)).body;
  expect(last).toHaveLength(1);
  const refused = await admin.delete(`${base}/statuses/${last[0].id}`);
  expect(refused.body.error.code).toBe('last_status');
});

test('nothing of another household can be used or reached', async () => {
  const { server, admin, base, garage, add } = await furnished();
  const drill = await add({ name: 'Drill', stock: { locationId: garage } });
  const other = (await admin.post('/households', { ...SETTINGS, name: 'Next Door' })).body.id;
  const nat = await server.addMember(admin, other, 'household_admin', 'Nat');
  const theirs = `/households/${other}`;

  const [category, status, person] = await Promise.all(
    ['categories', 'statuses', 'people'].map(
      async (list) => (await admin.get(`${base}/${list}`)).body[0].id as string,
    ),
  );
  for (const stolen of [
    { categoryId: category },
    { statusId: status },
    { ownerId: person },
    { coOwnerIds: [person] },
    { homeLocationId: garage },
    { stock: { locationId: garage } },
  ]) {
    const refused = await nat.post(`${theirs}/assets`, { name: 'Trick', ...stolen });
    expect(refused.status, JSON.stringify(stolen)).toBe(400);
  }
  expect((await nat.post(`${theirs}/locations`, { name: 'x', parentId: garage })).status).toBe(400);
  expect((await nat.get(`${theirs}/assets/${drill.id}`)).status).toBe(404);
  expect((await nat.get(`${theirs}/assets/${drill.id}/history`)).status).toBe(404);
  expect((await nat.delete(`${theirs}/assets/${drill.id}`)).status).toBe(404);
  expect((await nat.post(`${theirs}/assets/${drill.id}/move`, { to: null })).status).toBe(404);
  const bulk = { ids: [drill.id], change: { action: 'archive' } };
  expect((await nat.post(`${theirs}/assets/bulk`, bulk)).status).toBe(404);
  expect((await nat.delete(`${theirs}/locations/${garage}`)).status).toBe(404);
  expect((await nat.delete(`${theirs}/categories/${category}`)).status).toBe(404);
  expect((await nat.delete(`${theirs}/statuses/${status}`)).status).toBe(404);

  const own = (await nat.post(`${theirs}/assets`, { name: 'Own' })).body;
  expect(own.number).toBe(1);
  const away = await nat.post(`${theirs}/assets/${own.id}/move`, { to: garage });
  expect(away.status).toBe(400);
  expect((await nat.get(`${theirs}/assets?locationId=${garage}`)).body.total).toBe(0);
  expect((await nat.get(`${theirs}/assets?q=drill`)).body.total).toBe(0);
  expect((await admin.get(`${base}/assets/${drill.id}`)).body.version).toBe(drill.version);
});

test('ten thousand assets in deep locations are found and moved quickly', async () => {
  const { server, admin, householdId, base, home, study } = await furnished();
  const { $client } = server.running.db;
  const statusId = (await admin.get(`${base}/statuses`)).body[0].id;
  // Written straight into the database, because it is the reading that is measured.
  $client.exec(`
    with recursive n(i) as (select 1 union all select i + 1 from n where i < 2000)
    insert into location (id, household_id, parent_id, type, name, created_at, updated_at)
    select 'loc-' || i, '${householdId}',
      case when i % 60 = 1 then '${home}' else 'loc-' || (i - 1) end, 'other', 'Place ' || i, 0, 0
    from n;
    with recursive n(i) as (select 1 union all select i + 1 from n where i < 10000)
    insert into asset (id, household_id, number, name, status_id, currency, search_text, created_at, updated_at)
    select 'asset-' || i, '${householdId}', i, 'Thing ' || i, '${statusId}', 'AUD',
      '#' || i || ' thing ' || i || ' serial-' || (i * 7919), 0, 0 from n;
    insert into stock (id, household_id, asset_id, location_id, quantity)
    select 'stock-' || number, '${householdId}', id, 'loc-' || (1 + number % 2000), 1 from asset;
  `);
  const timed = async (work: () => Promise<{ status: number; body: { total: number } }>) => {
    const start = performance.now();
    const { status, body } = await work();
    expect(status).toBeLessThan(300);
    return { total: body?.total, ms: performance.now() - start };
  };
  const inside = await timed(() => admin.get(`${base}/assets?locationId=${home}`));
  const search = await timed(() => admin.get(`${base}/assets?q=place%20serial-79190`));
  const tree = await timed(() => admin.get(`${base}/locations`));
  const ids = Array.from({ length: 1000 }, (_, i) => `asset-${i + 1}`);
  const change = { action: 'move', to: study };
  const moved = await timed(() => admin.post(`${base}/assets/bulk`, { ids, change }));
  expect(inside.total).toBe(10_000);
  expect(search.total).toBeGreaterThan(0);
  // Far above what it takes, so that a slow test machine does not fail. It catches runaway queries.
  for (const { ms } of [inside, search, tree]) expect(ms).toBeLessThan(2000);
  expect(moved.ms).toBeLessThan(10_000);
});
