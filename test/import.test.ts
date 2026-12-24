import { expect, test } from 'vitest';
import type { Asset, ImportReport, Location } from '../src/shared/schemas.ts';
import { TestServer } from './helpers.ts';

type Cell = string | number | null;

async function withHousehold() {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const base = `/households/${householdId}`;
  /** A spreadsheet as the browser sends it: what the columns hold, their headers, and the rows. */
  const sheet = (columns: Record<string, string>, rows: Cell[][], options = {}) => ({
    columns: Object.entries(columns).map(([header, key]) => ({ key, header })),
    rows,
    ...options,
  });
  type Sheet = ReturnType<typeof sheet>;
  const check = async (body: Sheet): Promise<ImportReport> => {
    const answer = await admin.post(`${base}/assets/import/check`, body);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer.body;
  };
  const add = async (body: Sheet): Promise<number> =>
    (await admin.post(`${base}/assets/import`, body)).body.assets;
  const all = async (query = 'sort=number'): Promise<Asset[]> =>
    (await admin.get(`${base}/assets/export?${query}&limit=200`)).body.assets;
  const names = async (list: string) =>
    (await admin.get(`${base}/${list}`)).body.map((item: { name: string }) => item.name);
  return { server, admin, base, sheet, check, add, all, names };
}

const reasons = (report: ImportReport, row = 0) =>
  report.rows[row]?.remarks.map(({ column, reason }) => `${column} ${reason}`);

test('a spreadsheet becomes assets, with everything they mention', async () => {
  const { base, admin, sheet, check, add, all, names } = await withHousehold();
  const field = await admin.post(`${base}/fields`, { type: 'number', name: 'Power', unit: 'W' });
  const colour = await admin.post(`${base}/fields`, {
    type: 'choice',
    name: 'Colour',
    choices: [{ name: 'Red' }],
  });
  const body = sheet(
    {
      Item: 'name',
      Kind: 'categoryId',
      Where: 'location',
      Status: 'statusId',
      Owner: 'ownerId',
      Others: 'coOwnerIds',
      Bought: 'purchaseDate',
      Price: 'purchasePrice',
      Labels: 'tags',
      Qty: 'quantity',
      Watt: `fields.${field.body.id}`,
      Colour: `fields.${colour.body.id}`,
      State: 'condition',
      Notes: 'notes',
      Shelf: 'keep',
    },
    [
      [
        'Drill',
        'power tools',
        'Home > Garage > Bench',
        'Stored away',
        'Robin',
        'Sam; Kim',
        '25/12/2024',
        '$1,299.50',
        'diy, metal',
        1,
        '450 W',
        'red',
        'Good',
        'Loud',
        'B2',
      ],
      [
        'AA batteries',
        'Consumables › Batteries',
        'Garage',
        '',
        '',
        '',
        '2025-01-02',
        12.5,
        '',
        '24 pcs',
        '',
        '',
        '',
        '',
        '',
      ],
      [
        'Kite',
        'Toys and games / Outside',
        'Beach house',
        '',
        'robin',
        '',
        45_725,
        '1.234,00 €',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
    ],
  );
  const report = await check(body);
  expect(report).toMatchObject({
    assets: 3,
    locations: ['Home', 'Home › Garage', 'Home › Garage › Bench', 'Beach house'],
    categories: ['Toys and games › Outside'],
    people: ['Robin', 'Sam', 'Kim'],
  });
  expect(report.rows.map((row) => row.outcome)).toEqual(['add', 'add', 'add']);
  expect(report.rows.flatMap((row) => row.remarks)).toEqual([]);
  expect(report.rows[1]).toMatchObject({
    category: 'Consumables › Batteries',
    location: 'Home › Garage',
    quantity: 24,
    unit: 'pcs',
    purchasePrice: 1250,
  });
  // Looking does nothing.
  expect(await all()).toEqual([]);
  expect(await names('locations')).toEqual([]);

  expect(await add(body)).toBe(3);
  const [drill, batteries, kite] = await all();
  expect(drill).toMatchObject({
    number: 1,
    name: 'Drill',
    condition: 'good',
    purchaseDate: '2024-12-25',
    purchasePrice: 129_950,
    currency: 'AUD',
    tags: ['diy', 'metal'],
    tracking: 'single',
    fields: { [field.body.id]: '450', [colour.body.id]: colour.body.choices[0].id },
    notes: 'Loud\nShelf: B2',
  });
  expect(drill?.coOwnerIds).toHaveLength(2);
  expect(drill?.homeLocationId).toBe(drill?.stock[0]?.locationId);
  expect(batteries).toMatchObject({
    tracking: 'quantity',
    unit: 'pcs',
    purchaseDate: '2025-01-02',
  });
  expect(batteries?.stock).toMatchObject([{ quantity: 24 }]);
  expect(kite).toMatchObject({ purchaseDate: '2025-03-09', purchasePrice: 123_400 });
  expect(kite?.ownerId).toBe(drill?.ownerId);
  const locations: Location[] = (await admin.get(`${base}/locations`)).body;
  expect(new Map(locations.map((l) => [l.name, l.type]))).toEqual(
    new Map([
      ['Home', 'property'],
      ['Garage', 'room'],
      ['Bench', 'furniture'],
      ['Beach house', 'room'],
    ]),
  );
  expect((await admin.get(`${base}/assets?q=450`)).body.total).toBe(1);

  // One line in the household's activity, and the rest in the history of each asset.
  const activity = (await admin.get(`${base}/activity`)).body.entries;
  expect(activity[0]).toMatchObject({ action: 'assets.imported', detail: { count: 3 } });
  expect(activity.map((e: { action: string }) => e.action)).not.toContain('asset.created');
  const history = (await admin.get(`${base}/assets/${drill?.id}/history`)).body.entries;
  expect(history).toMatchObject([
    { action: 'asset.created', detail: { to: 'Home › Garage › Bench' } },
  ]);
});

test('what cannot be used goes in the notes, and is pointed out', async () => {
  const { admin, base, sheet, check, add, all } = await withHousehold();
  await admin.post(`${base}/assets`, { name: 'Ladder', assetTag: 'A-1' });
  for (const name of ['House', 'Shed']) {
    const { id } = (await admin.post(`${base}/locations`, { name })).body;
    await admin.post(`${base}/locations`, { name: 'Shelf', parentId: id });
  }
  const body = sheet(
    {
      Name: 'name',
      Bought: 'purchaseDate',
      Price: 'purchasePrice',
      Status: 'statusId',
      Place: 'location',
      Tag: 'assetTag',
      Qty: 'quantity',
      Brand: 'brand',
      Notes: 'notes',
    },
    [
      ['Saw', '2019', 'a lot', 'Lovely', 'Shelf', 'A-1', 'a few', 'x'.repeat(121), 'Sharp'],
      ['Axe', '', '', '', 'Shed > Shelf', 'A-2', '', '', ''],
      ['Adze', '', '', '', '', 'A-2', '', '', ''],
      ['', '', '5', '', 'Attic', '', '', '', ''],
      ['y'.repeat(130), '', '', '', '', '', '', '', ''],
    ],
  );
  const report = await check(body);
  expect(reasons(report)).toEqual([
    '1 unreadable',
    '2 unreadable',
    '3 unknown',
    '4 several',
    '5 taken',
    '6 unreadable',
    '7 tooLong',
  ]);
  expect(report.rows[1]).toMatchObject({ location: 'Shed › Shelf', remarks: [] });
  expect(reasons(report, 2)).toEqual(['5 taken']);
  expect(report.rows[3]?.outcome).toBe('noName');
  // A row that is left out does not add the location it mentions.
  expect(report).toMatchObject({ assets: 4, locations: [] });
  expect(reasons(report, 4)).toEqual(['0 tooLong']);

  await add(body);
  const saw = (await all()).find((asset) => asset.name === 'Saw');
  expect(saw).toMatchObject({ purchaseDate: null, purchasePrice: null, assetTag: '', brand: '' });
  expect(saw?.notes.split('\n').slice(0, 3)).toEqual([
    'Sharp',
    expect.any(String),
    expect.any(String),
  ]);
  for (const line of [
    'Bought: 2019',
    'Price: a lot',
    'Status: Lovely',
    'Place: Shelf',
    'Qty: a few',
  ]) {
    expect(saw?.notes).toContain(line);
  }
});

test('what is there already is left out, unless somebody wants it twice', async () => {
  const { sheet, check, add, all } = await withHousehold();
  const columns = { Name: 'name', Brand: 'brand', Serial: 'serialNumber' };
  const rows = [
    ['Laptop', 'Acme', 'S1'],
    ['Alarm', 'Beep', ''],
    ['Alarm', 'Beep', ''],
    ['Laptop', 'Acme', 's1'],
  ];
  const first = await check(sheet(columns, rows));
  // Two alarms are two alarms, but one serial number is one laptop.
  expect(first.rows.map((row) => row.outcome)).toEqual(['add', 'add', 'add', 'duplicate']);
  expect(first.rows[3]).toMatchObject({ sameAs: null, sameAsRow: 0 });
  expect(await add(sheet(columns, rows))).toBe(3);

  const again = [...rows, ['Laptop', 'Acme', 'S2'], ['Laptop', 'Other', '']];
  const second = await check(sheet(columns, again));
  expect(second.rows.map((row) => row.outcome)).toEqual([
    ...Array.from({ length: 4 }, () => 'duplicate'),
    'add',
    'add',
  ]);
  expect(second.rows[0]?.sameAs).toMatchObject({ number: 1, name: 'Laptop' });
  expect(await add(sheet(columns, rows, { addDuplicates: true }))).toBe(4);
  expect(await all()).toHaveLength(7);
});

test('rows with the same number are one thing in several locations', async () => {
  const { sheet, check, add, all } = await withHousehold();
  const columns = {
    Number: 'number',
    Name: 'name',
    Location: 'location',
    Qty: 'quantity',
    Unit: 'unit',
    Archived: 'archived',
  };
  const rows = [
    [7, 'Batteries', 'Kitchen', 3, 'packs', 'no'],
    [7, 'Batteries', 'Garage', 5, 'packs', 'no'],
    [8, 'Bulbs', 'Garage', 1, 'pcs', 'yes'],
    [7, 'Batteries', 'Kitchen', 1, 'packs', 'no'],
  ];
  const report = await check(sheet(columns, rows));
  expect(report.rows.map((row) => row.outcome)).toEqual(['add', 'joined', 'add', 'joined']);
  expect(report.assets).toBe(2);
  await add(sheet(columns, rows));
  const [batteries, ...others] = await all();
  expect(batteries?.stock.map((s) => s.quantity)).toEqual([4, 5]);
  expect(others).toEqual([]);
  expect((await all('view=archived')).map((a) => a.name)).toEqual(['Bulbs']);
  // The whole thing is recognised the next time.
  const again = await check(sheet(columns, rows));
  expect(again.rows.map((row) => row.outcome)).toEqual(
    Array.from({ length: 4 }, () => 'duplicate'),
  );
});

test('the row that says the most about a thing decides, wherever it is', async () => {
  const { sheet, check, add, all } = await withHousehold();
  const body = sheet({ No: 'number', Name: 'name', Room: 'location', Price: 'purchasePrice' }, [
    ['3', 'Chair', 'Kitchen', null],
    ['4', 'Table', 'Kitchen', null],
    ['3', 'Chair', 'Study', 49.95],
  ]);
  const report = await check(body);
  expect(report.rows.map((row) => row.outcome)).toEqual(['joined', 'add', 'add']);
  await add(body);
  expect(await all()).toMatchObject([
    { name: 'Chair', tracking: 'quantity', purchasePrice: 4995, homeLocationId: null },
    { name: 'Table', tracking: 'single' },
  ]);
  expect((await all())[0]?.stock).toHaveLength(2);
});

test('assets keep their numbers, unless others have them', async () => {
  const { admin, base, sheet, check, add, all } = await withHousehold();
  const create = async (name: string) =>
    (await admin.post(`${base}/assets`, { name, stock: { locationId: null } })).body.number;
  expect(await create('Lamp')).toBe(1);
  const body = sheet({ ID: 'number', Name: 'name' }, [
    ['1', 'Taken'],
    ['000-042', 'From Homebox'],
    ['A-7', 'With letters'],
    ['9300601234567', 'A barcode'],
    [null, 'Without'],
  ]);
  const report = await check(body);
  expect(report.rows.map((_, i) => reasons(report, i)?.[0])).toEqual([
    '0 taken',
    undefined,
    '0 unreadable',
    '0 unreadable',
    undefined,
  ]);
  await add(body);
  expect((await all()).map((a) => [a.number, a.name, a.notes])).toEqual([
    [1, 'Lamp', ''],
    [42, 'From Homebox', ''],
    [43, 'Taken', 'ID: 1'],
    [44, 'With letters', 'ID: A-7'],
    [45, 'A barcode', 'ID: 9300601234567'],
    [46, 'Without', ''],
  ]);
  expect(await create('Later')).toBe(47);
});

test('people choose whether missing names are added, and where', async () => {
  const { admin, base, sheet, check, add, all } = await withHousehold();
  const home = (await admin.post(`${base}/locations`, { name: 'Home', type: 'property' })).body;
  const columns = { Name: 'name', Room: 'location', Owner: 'ownerId', Kind: 'categoryId' };
  const rows = [['Lamp', 'Study', 'Robin', 'Lighting']];
  const without = await check(sheet(columns, rows, { addMissing: false }));
  expect(reasons(without)).toEqual(['1 unknown', '2 unknown', '3 unknown']);
  expect(without).toMatchObject({ assets: 1, locations: [], categories: [], people: [] });

  const inside = sheet(columns, rows, { parentId: home.id });
  expect(await check(inside)).toMatchObject({
    locations: ['Home › Study'],
    categories: ['Lighting'],
    people: ['Robin'],
  });
  await add(inside);
  expect((await all())[0]?.notes).toBe('');
});

test('an import that makes no sense is refused', async () => {
  const { admin, base, sheet } = await withHousehold();
  const path = `${base}/assets/import`;
  const refused = async (body: object) => (await admin.post(path, body)).status;
  expect(await refused(sheet({ Room: 'location' }, [['Shed']]))).toBe(400);
  expect(await refused(sheet({ A: 'name', B: 'name' }, [['a', 'b']]))).toBe(400);
  expect(await refused(sheet({ A: 'nonsense' }, [['a']]))).toBe(400);
  expect(await refused(sheet({ A: 'name' }, []))).toBe(400);
  expect(
    await refused(
      sheet(
        { A: 'name' },
        Array.from({ length: 5001 }, () => ['a']),
      ),
    ),
  ).toBe(400);
  expect(await refused(sheet({ A: 'name' }, [['a']], { parentId: 'elsewhere' }))).toBe(400);
  // Cells beyond the last column, and columns without cells, do no harm.
  const odd = sheet({ A: 'name', B: 'brand' }, [['a'], ['b', null, 'more']]);
  expect((await admin.post(path, odd)).body).toEqual({ assets: 2 });
});

test('thousands of rows are added in one go', async () => {
  const { sheet, check, add, admin, base } = await withHousehold();
  const rows = Array.from({ length: 5000 }, (_, i) => [
    `Thing ${i}`,
    `Home > Room ${i % 40} > Shelf ${i % 200}`,
    'Tools',
    `SN-${i}`,
    i / 100,
    `tag ${i % 50}, all`,
    '2025-01-02',
  ]);
  const body = sheet(
    {
      Name: 'name',
      Where: 'location',
      Kind: 'categoryId',
      Serial: 'serialNumber',
      Price: 'purchasePrice',
      Tags: 'tags',
      Bought: 'purchaseDate',
    },
    rows,
  );
  expect((await check(body)).locations).toHaveLength(241);
  expect(await add(body)).toBe(5000);
  // One page of an export, with everything about each asset.
  const { body: page } = await admin.get(`${base}/assets/export?limit=200&sort=name`);
  expect(page.total).toBe(5000);
  expect(page.assets).toHaveLength(200);
  expect(page.assets[0]).toMatchObject({ name: 'Thing 0', tags: ['all', 'tag 0'] });
});

test('a column can say how things lose value, and what they are worth', async () => {
  const { sheet, check, add, all } = await withHousehold();
  const columns = { Name: 'name', Loses: 'depreciation', Worth: 'currentValue' };
  const rows = [
    ['Laptop', 'Over 5 years, down to $1,200.00', null],
    ['Car', '15% a year, down to 500', 12_000],
    ['Phone', 0.3, null],
    ['Chair', 'a bit', null],
  ];
  const report = await check(sheet(columns, rows));
  expect(reasons(report, 3)).toEqual(['1 unreadable']);
  await add(sheet(columns, rows));
  expect(await all()).toMatchObject([
    { depreciation: { method: 'straight', years: 5, residual: 120_000 }, valuations: [] },
    {
      depreciation: { method: 'declining', rate: 15, residual: 50_000 },
      currentValue: 1_200_000,
      valuations: [{ amount: 1_200_000 }],
    },
    { depreciation: { method: 'declining', rate: 30, residual: 0 } },
    { depreciation: null, notes: 'Loses: a bit' },
  ]);
});

test('what somebody imports can be private to them', async () => {
  const { server, admin, base, sheet, check, add, all } = await withHousehold();
  const kim = await server.addMember(admin, base.split('/')[2] ?? '', 'household_admin', 'Kim');
  const rows = [
    ['Drill', 'yes'],
    ['Lamp', 'No'],
    ['Kettle', null],
    ['Radio', 'perhaps'],
  ];
  const body = sheet({ Item: 'name', Secret: 'isPrivate' }, rows);
  expect(reasons(await check(body), 3)).toEqual(['1 unreadable']);
  expect(await add(body)).toBe(4);
  const privately = async () => (await all()).map(({ isPrivate }) => isPrivate);
  expect(await privately()).toEqual([true, false, false, false]);

  // For all of them, whatever the sheet says.
  expect(await add(sheet({ Item: 'name' }, [['Diary'], ['Letters']], { isPrivate: true }))).toBe(2);
  expect((await privately()).slice(4)).toEqual([true, true]);

  const names = (await kim.get(`${base}/assets/export?limit=200`)).body.assets.map(
    ({ name }: Asset) => name,
  );
  expect(names.toSorted()).toEqual(['Kettle', 'Lamp', 'Radio']);
  const imports = async (client: typeof admin) =>
    (await client.get(`${base}/activity`)).body.entries
      .filter(({ action }: { action: string }) => action === 'assets.imported')
      .map(({ detail }: { detail: { count: number } }) => detail.count);
  expect(await imports(kim)).toEqual([3]);
  expect((await imports(admin)).toSorted()).toEqual([1, 2, 3]);
});
