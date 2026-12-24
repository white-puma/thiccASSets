import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { type CellValue, parseCsv, readXlsx } from 'hucre';
import { checkPage, expect, householdPath, send, setUp, test } from './fixtures.ts';

type Exported = { assets: Record<string, unknown>[] };

/** Presses a button that opens the file chooser, and chooses a file with this in it. */
async function choose(page: Page, button: string, name: string, content: string | Buffer) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  const buffer = Buffer.from(content);
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer });
}

/** Presses a button that downloads a file, and gives the file. */
async function save(page: Page, button: Locator) {
  const arriving = page.waitForEvent('download');
  await button.click();
  const download = await arriving;
  return { name: download.suggestedFilename(), content: await readFile(await download.path()) };
}

const more = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

const everything = async (page: Page, query = 'sort=name') => {
  const path = `${await householdPath(page)}/assets/export?${query}`;
  return (await send<Exported>(page, 'GET', path)).assets;
};

const LIST = `My things,,,,,,
Item,Room,Bought,Price,Condition,Colour,Serial
Cordless drill,Home > Garage,25/12/2024,$199.00,good,blue,D-1
Kettle,Kitchen,sometime in May,45,Good,,

Kettle,Kitchen,,,,,
,Kitchen,,12,,,
Drill again,Garage,,,,,D-1
`;

test('importing a list that somebody kept', async ({ page }) => {
  await setUp(page);
  await page.goto('/assets');
  await page.getByRole('button', { name: 'Import from a spreadsheet' }).click();
  await expect(page.getByRole('heading', { name: 'Import from a spreadsheet' })).toBeVisible();
  await checkPage(page, 'import-start');

  await choose(page, 'Choose a file', 'my list.csv', LIST);
  // The title above the table is skipped, and the columns are recognised.
  await expect(page.getByLabel('Row with the column names')).toHaveValue('1');
  await expect(page.getByLabel('Item', { exact: true })).toHaveValue('name');
  await expect(page.getByLabel('Room', { exact: true })).toHaveValue('location');
  await expect(page.getByLabel('Colour', { exact: true })).toHaveValue('keep');
  await expect(page.getByText('3 assets will be added')).toBeVisible();
  await expect(page.getByText('3 new locations: Home, Home › Garage, Kitchen')).toBeVisible();
  await expect(page.getByText('1 row has no name, and is left out')).toBeVisible();
  await expect(page.getByText('Bought: “sometime in May” could not be read')).toBeVisible();
  await expect(page.getByText('Same serial number as row 3')).toBeVisible();
  await checkPage(page, 'import-preview');

  await page.getByLabel('Rows').selectOption('Left out because they have no name');
  await expect(page.getByText('Row 7', { exact: true })).toBeVisible();
  await expect(page.getByText('Row 3', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Add 3 assets' }).click();
  await expect(page.getByText('3 assets were added')).toBeVisible();
  await expect(page).toHaveURL(/\/assets\?sort=newest/);
  const [drill, kettle] = await everything(page, 'sort=number');
  expect(drill).toMatchObject({
    name: 'Cordless drill',
    purchaseDate: '2024-12-25',
    purchasePrice: 19_900,
    condition: 'good',
    notes: 'Colour: blue',
  });
  expect(kettle).toMatchObject({ notes: 'Bought: sometime in May', purchasePrice: 4500 });

  await page.goto('/settings/activity');
  await expect(page.getByText('added 3 assets from a spreadsheet')).toBeVisible();
});

test('what is exported can be imported again, and is the same', async ({ page }) => {
  await setUp(page);
  const base = await householdPath(page);
  const make = <T = { id: string }>(path: string, body: unknown) =>
    send<T>(page, 'POST', `${base}${path}`, body);
  const home = await make('/locations', { name: 'Home', type: 'property', parentId: null });
  const garage = await make('/locations', { name: 'Garage', type: 'room', parentId: home.id });
  const robin = await make('/people', { name: 'Robin' });
  const power = await make('/fields', { type: 'number', name: 'Power', unit: 'W' });
  const colour = await make<{ id: string; choices: { id: string }[] }>('/fields', {
    type: 'choice',
    name: 'Colour',
    choices: [{ name: 'Red' }, { name: 'Blue' }],
  });
  const until = await make('/fields', { type: 'date', name: 'Service due' });
  const safe = await make('/fields', { type: 'yesNo', name: 'Tested' });
  const [category] = await send<{ id: string }[]>(page, 'GET', `${base}/categories`);
  await make('/assets', {
    name: '=Drill "Pro", 18 V',
    description: 'First line\nSecond line',
    categoryId: category?.id,
    condition: 'fair',
    manufacturer: 'Peach Tools',
    brand: 'Zoë',
    model: '-42',
    serialNumber: '000123',
    barcode: '9300601234567',
    assetTag: 'A-7',
    tags: ['tools', 'loud'],
    ownerId: robin.id,
    purchaseDate: '2025-03-09',
    purchasePrice: 129_950,
    currentValue: 5,
    depreciation: { method: 'declining', rate: 12.5, residual: 1000 },
    currency: 'JPY',
    warrantyUntil: '2027-01-31',
    notes: '+61 is not a sum',
    fields: {
      [power.id]: '1200.5',
      [colour.id]: colour.choices[1]?.id,
      [until.id]: '2026-02-03',
      [safe.id]: 'false',
    },
    stock: { locationId: garage.id, spot: 'Second drawer' },
    isPrivate: true,
  });
  const batteries = await make('/assets', {
    name: 'Batteries',
    tracking: 'quantity',
    unit: 'packs',
    minQuantity: 2,
    purchasePrice: 1999,
    stock: { locationId: home.id, quantity: 3 },
  });
  await send(page, 'PUT', `${base}/assets/${batteries.id}/stock`, {
    version: 1,
    stock: [
      { locationId: home.id, quantity: 3, spot: '' },
      { locationId: garage.id, quantity: 8, spot: 'Left' },
    ],
  });
  await make('/assets/bulk', { ids: [batteries.id], change: { action: 'archive' } });

  const same = async () =>
    [...(await everything(page)), ...(await everything(page, 'view=archived'))].map(
      ({ id, version, createdAt, updatedAt, stock, valuations, ...rest }) => ({
        ...rest,
        values: (valuations as { amount: number }[]).map(({ amount }) => amount),
        // In which order the locations of something come does not matter.
        stock: (stock as { quantity: number }[]).toSorted((a, b) => a.quantity - b.quantity),
      }),
    );
  const before = await same();
  expect(before).toHaveLength(2);

  for (const [kind, option] of [
    ['xlsx', 'Excel (.xlsx)'],
    ['csv', 'CSV, for other apps'],
  ] as const) {
    await page.goto('/assets');
    await more(page, 'Export to a spreadsheet');
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('Which assets')
      .selectOption('Everything, also what is archived or gone');
    await dialog.getByLabel('Kind of file').selectOption(option);
    if (kind === 'xlsx') await checkPage(page, 'export');
    const file = await save(page, dialog.getByRole('button', { name: 'Download' }));
    expect(file.name).toMatch(new RegExp(`^assets-\\d{4}-\\d\\d-\\d\\d\\.${kind}$`));
    await expect(page.getByText('2 assets exported')).toBeVisible();

    // Importing it now would only make copies.
    await page.goto('/assets/import');
    await choose(page, 'Choose a file', file.name, file.content);
    await expect(page.getByText('Nothing will be added')).toBeVisible();
    await expect(page.getByText('3 rows look the same')).toBeVisible();

    const ids = [...(await everything(page)), ...(await everything(page, 'view=archived'))].map(
      (asset) => asset.id,
    );
    await make('/assets/bulk', { ids, change: { action: 'trash' } });
    await send(page, 'DELETE', `${base}/trash`);
    await page.goto('/assets/import');
    await choose(page, 'Choose a file', file.name, file.content);
    await expect(page.getByText('2 assets will be added')).toBeVisible();
    await expect(page.getByText('Another location of the same thing')).toBeVisible();
    await page.getByRole('button', { name: 'Add 2 assets' }).click();
    await expect(page.getByText('2 assets were added')).toBeVisible();
    expect(await same(), kind).toEqual(before);
  }
});

const cells = (rows: CellValue[][] | undefined, column: string) => {
  const at = rows?.[0]?.indexOf(column) ?? -1;
  return rows?.slice(1).map((row) => row[at]);
};

test('exporting only some assets', async ({ page }) => {
  await setUp(page);
  const base = await householdPath(page);
  for (const name of ['Lamp', 'Ladder', 'Kettle']) {
    await send(page, 'POST', `${base}/assets`, { name, stock: { locationId: null } });
  }
  await page.goto('/assets?q=la');
  await expect(page.getByText('2 assets', { exact: true })).toBeVisible();
  await more(page, 'Export to a spreadsheet');
  const download = page.getByRole('dialog').getByRole('button', { name: 'Download' });
  const shown = await readXlsx((await save(page, download)).content);
  expect(cells(shown.sheets[0]?.rows, 'Name')).toEqual(['Ladder', 'Lamp']);

  await page.goto('/assets');
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByLabel('Select Kettle').check();
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('menuitem', { name: 'Export to a spreadsheet' }).click();
  await expect(page.getByRole('heading', { name: 'Export 1 asset' })).toBeVisible();
  const chosen = await readXlsx((await save(page, download)).content);
  expect(cells(chosen.sheets[0]?.rows, 'Name')).toEqual(['Kettle']);

  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('link', { name: 'Lamp' }).click();
  await more(page, 'Export to a spreadsheet');
  await page.getByLabel('Kind of file').selectOption('CSV, for other apps');
  const one = (await save(page, download)).content.toString();
  expect(cells(parseCsv(one), 'Name')).toEqual(['Lamp']);
});

test('an empty sheet to fill in, and files that cannot be used', async ({ page }) => {
  await setUp(page);
  await page.goto('/assets/import');
  const excel = await save(page, page.getByRole('button', { name: 'Empty sheet for Excel' }));
  const [sheet, help] = (await readXlsx(excel.content)).sheets;
  expect(sheet?.rows[0]).toContain('Bought on');
  expect(cells(help?.rows, 'Column')).toContain('Name');
  const csv = await save(page, page.getByRole('button', { name: 'Empty sheet as CSV' }));
  expect(csv.name).toBe('assets-to-import.csv');

  await choose(page, 'Choose a file', excel.name, excel.content);
  await expect(page.getByText('There is nothing below the row')).toBeVisible();
  await choose(page, 'Choose another file', 'photo.png', Buffer.from([0x89, 0x50, 0, 0, 1]));
  await expect(page.getByText('This file could not be opened as a spreadsheet')).toBeVisible();
  await choose(page, 'Choose another file', 'odd.csv', 'Colour,Size\nblue,4\n');
  await expect(page.getByText('Say which column has the names')).toBeVisible();
  await checkPage(page, 'import-no-name');
  await page.getByLabel('Colour').selectOption('Name');
  await expect(page.getByRole('button', { name: 'Add 1 asset' })).toBeVisible();

  const long = Array.from({ length: 5001 }, (_, i) => `Thing ${i}`).join('\n');
  await choose(page, 'Choose another file', 'long.csv', `Name\n${long}\n`);
  await expect(page.getByText('This sheet has 5001 rows')).toBeVisible();
});
