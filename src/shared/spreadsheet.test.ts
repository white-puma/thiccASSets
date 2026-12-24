import { expect, test } from 'vitest';
import {
  dateOrder,
  findHeader,
  matchColumns,
  readDay,
  readYesNo,
  splitLevels,
} from './spreadsheet.ts';

test('dates are read the way people and spreadsheets write them', () => {
  for (const [written, day] of [
    ['2025-03-09', '2025-03-09'],
    ['2025-03-09 00:00:00', '2025-03-09'],
    ['2025/3/9', '2025-03-09'],
    ['09/03/2025', '2025-03-09'],
    ['9.3.2025', '2025-03-09'],
    ['9-3-25', '2025-03-09'],
    ['9/3/99', '1999-03-09'],
    ['9 Mar 2025', '2025-03-09'],
    ['9th March 2025', '2025-03-09'],
    ['09-Mar-2025', '2025-03-09'],
    ['March 9, 2025', '2025-03-09'],
    ['Sunday, 9 March 2025', '2025-03-09'],
    ['31/02/2025', null],
    ['2025', null],
    ['last summer', null],
    ['9 Foo 2025', null],
  ] as const) {
    expect(readDay(written, 'dayFirst'), written).toBe(day);
  }
  expect(readDay('03/09/2025', 'monthFirst')).toBe('2025-03-09');
  expect(readDay(45_725, 'dayFirst')).toBe('2025-03-09');
  expect(readDay(2025, 'dayFirst')).toBeNull();
});

test('one clear date decides how all of them are read', () => {
  expect(dateOrder(['01/02/2025', '12/25/2025'], 'dd/MM/yyyy')).toBe('monthFirst');
  expect(dateOrder(['01/02/2025', '25/12/2025'], 'MM/dd/yyyy')).toBe('dayFirst');
  expect(dateOrder(['01/02/2025'], 'MM/dd/yyyy')).toBe('monthFirst');
  expect(dateOrder(['01/02/2025', 'soon'], 'd MMM yyyy')).toBe('dayFirst');
  expect(dateOrder(['25/12/2025', '12/25/2025'], 'dd/MM/yyyy')).toBe('dayFirst');
});

test('yes, no and levels', () => {
  expect(['Yes', 'x', 'TRUE', 'no', '0', 'maybe'].map(readYesNo)).toEqual([
    true,
    true,
    true,
    false,
    false,
    null,
  ]);
  for (const text of [
    'Home › Garage',
    'Home > Garage',
    'Home / Garage',
    'Home\\Garage',
    'Home>Garage',
  ]) {
    expect(splitLevels(text), text).toEqual(['Home', 'Garage']);
  }
  expect(splitLevels('Audio/video')).toEqual(['Audio/video']);
});

const names = [
  { key: 'name', name: 'Name' },
  { key: 'purchaseDate', name: 'Bought on' },
  { key: 'location', name: 'Location' },
  { key: 'fields.f1', name: 'Number plate' },
];

test('columns are matched by the names of the app, of people and of other apps', () => {
  expect(matchColumns(['Item', 'Room', 'Bought on', 'Price ($)', 'Colour'], names)).toEqual([
    'name',
    'location',
    'purchaseDate',
    'purchasePrice',
    null,
  ]);
  // The exact name wins, and nothing is used twice.
  expect(matchColumns(['Item', 'Name', 'number plate', ''], names)).toEqual([
    null,
    'name',
    'fields.f1',
    null,
  ]);
  const homebox = [
    'HB.location',
    'HB.labels',
    'HB.name',
    'HB.quantity',
    'HB.serial_number',
    'HB.purchase_price',
    'HB.purchase_from',
    'HB.purchase_time',
  ];
  expect(matchColumns(homebox, names)).toEqual([
    'location',
    'tags',
    'name',
    'quantity',
    'serialNumber',
    'purchasePrice',
    'retailer',
    'purchaseDate',
  ]);
});

test('a title above the table is not its header', () => {
  expect(
    findHeader(
      [
        ['Our things', ''],
        ['', ''],
        ['Item', 'Room'],
        ['Drill', 'Shed'],
      ],
      names,
    ),
  ).toBe(2);
  expect(
    findHeader(
      [
        ['Foo', 'Bar'],
        ['a', 'b'],
      ],
      names,
    ),
  ).toBe(0);
  expect(findHeader([], names)).toBe(0);
});
