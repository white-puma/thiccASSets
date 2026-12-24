import { expect, test } from 'vitest';
import { type Kind, readSheets, type Table, writeSheets } from './spreadsheet.ts';

const table: Table = {
  name: 'Assets',
  columns: [
    { header: 'Name', width: 20 },
    { header: 'Bought on', width: 12 },
    { header: 'Price paid', width: 12 },
    { header: 'Barcode', width: 12 },
    { header: 'Condition', width: 12, choices: ['New', 'Good'] },
  ],
  rows: [
    ['=1+1', { day: '2025-03-09' }, { amount: 1299.5, decimals: 2 }, '00042', 'New'],
    ['Zoë\'s "drill", 18 V\nblue', null, { amount: 12_000, decimals: 0 }, '-5', null],
  ],
};
const file = async (kind: Kind, tables = [table]) =>
  new File([await writeSheets(kind, tables, 'dd/mm/yyyy')], `assets.${kind}`);

test('what is written to Excel comes back the same', async () => {
  const sheets = await readSheets(await file('xlsx', [table, { ...table, name: 'Second' }]));
  expect(sheets.map((sheet) => sheet.name)).toEqual(['Assets', 'Second']);
  expect(sheets[0]?.rows).toEqual([
    ['Name', 'Bought on', 'Price paid', 'Barcode', 'Condition'],
    ['=1+1', '2025-03-09', 1299.5, '00042', 'New'],
    ['Zoë\'s "drill", 18 V\nblue', null, 12_000, '-5', null],
  ]);
});

test('a CSV file is safe to open in Excel, and comes back the same', async () => {
  const written = await file('csv');
  const text = await written.text();
  // Without the mark in front, Excel would run this as a formula.
  expect(text).toContain("'=1+1,2025-03-09,1299.50,00042,New");
  expect((await readSheets(written))[0]?.rows).toEqual([
    ['Name', 'Bought on', 'Price paid', 'Barcode', 'Condition'],
    ['=1+1', '2025-03-09', '1299.50', '00042', 'New'],
    ['Zoë\'s "drill", 18 V\nblue', null, '12000', '-5', null],
  ]);
});

const toCode = (letter: string) => letter.charCodeAt(0);

test('CSV files from other places are read too', async () => {
  const read = async (...parts: BlobPart[]) =>
    (await readSheets(new File(parts, 'things.csv')))[0]?.rows;
  const rows = [
    ['Name', 'Prix'],
    ['Café', '1,50'],
  ];
  expect(await read('Name;Prix\r\nCafé;1,50\r\n;\r\n')).toEqual(rows);
  expect(await read('sep=;\r\nName;Prix\r\nCafé;1,50')).toEqual(rows);
  expect(await read('Name\tPrix\nCafé\t1,50')).toEqual(rows);
  // From an older Excel, which does not use UTF-8.
  const old = Uint8Array.from('Name;Prix\nCaf\xe9;1,50', toCode);
  expect(await read(old)).toEqual(rows);
  // "Unicode text" from Excel, with two bytes for each letter.
  const wide = new Uint8Array(
    new Uint16Array([...'\ufeffName\tPrix\nCafé\t1,50'].map(toCode)).buffer,
  );
  expect(await read(wide)).toEqual(rows);
});

test('files that are not spreadsheets are refused', async () => {
  for (const bytes of [
    [0x50, 0x4b, 3, 4, 0, 0, 0],
    [0xd0, 0xcf, 0x11, 0xe0, 0, 0],
    [0x89, 0x50, 0x4e, 0x47, 0, 0, 0],
  ]) {
    await expect(readSheets(new File([Uint8Array.from(bytes)], 'x'))).rejects.toThrow();
  }
  expect((await readSheets(new File([], 'empty.csv')))[0]?.rows).toEqual([]);
});
