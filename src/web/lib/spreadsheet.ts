import type { Cell as StyledCell, WriteSheet } from 'hucre';

/*
 * Reads and writes spreadsheet files in the browser, so that the server never has to open a file
 * that somebody made elsewhere. The library for it is only loaded when somebody needs it.
 */
const library = () => import('hucre');

export type Cell = string | number | null;
export interface Sheet {
  name: string;
  rows: Cell[][];
}

/** An Excel file of a few hundred thousand cells is still far below this. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** What Excel can have in one cell. */
const MAX_TEXT = 32_767;

const day = (date: Date) => (Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10));

function toCell(value: unknown): Cell {
  if (value instanceof Date) return day(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return null;
  return value.trim().slice(0, MAX_TEXT) || null;
}

/** Leaves out the empty rows and columns around a table, which spreadsheets often have a lot of. */
export function trim(rows: Cell[][]): Cell[][] {
  const isEmpty = (row: Cell[] | undefined) => !row?.some((cell) => cell !== null);
  const end = rows.findLastIndex((row) => !isEmpty(row)) + 1;
  const width = Math.max(0, ...rows.map((row) => row.findLastIndex((cell) => cell !== null) + 1));
  return rows
    .slice(0, end)
    .map((row) => Array.from({ length: width }, (_, column) => row[column] ?? null));
}

/** Files from older versions of Excel do not say which alphabet they use. This is the usual one. */
function decode(bytes: Uint8Array): string {
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The sheets in an Excel, OpenDocument or CSV file. Fails if it is something else. */
export async function readSheets(file: File): Promise<Sheet[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { read, parseCsv, detectDelimiter } = await library();
  // Every kind of spreadsheet file starts with one of these: "PK" for a zip, or an older Office.
  const isBook =
    (bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf);
  if (isBook) {
    const book = await read(bytes, { sheets: (sheet) => !sheet.hidden && !sheet.veryHidden });
    return book.sheets.map(({ name, rows }) => ({
      name,
      rows: trim(rows.map((row) => row.map(toCell))),
    }));
  }
  const text = decode(bytes);
  if (text.includes('\0')) throw new Error('This is not a spreadsheet.');
  // Excel writes "sep=;" on the first line in some countries.
  const [hint, separator] = /^sep=(.)\r?\n/i.exec(text) ?? [];
  const table = hint ? text.slice(hint.length) : text;
  const rows = parseCsv(table, {
    delimiter: separator ?? detectDelimiter(table),
    unescapeFormulae: true,
  });
  return [{ name: file.name, rows: trim(rows.map((row) => row.map(toCell))) }];
}

// Writing ---------------------------------------------------------------------

export type Kind = 'xlsx' | 'csv';
/** A date is given as "2025-03-09". An amount says how many decimals its currency has. */
export type Value = string | number | null | { day: string } | { amount: number; decimals: number };

export interface Column {
  header: string;
  width: number;
  /** The only values Excel lets people choose for it. */
  choices?: string[];
}
export interface Table {
  name: string;
  columns: Column[];
  rows: Value[][];
}

const HEADER = { font: { bold: true }, alignment: { wrapText: true, vertical: 'center' } } as const;

function toExcel(value: Value, dateFormat: string): StyledCell['value'] | Partial<StyledCell> {
  if (value === null || typeof value !== 'object') return value;
  if ('day' in value) {
    return { value: new Date(`${value.day}T00:00:00Z`), style: { numFmt: dateFormat } };
  }
  const zeros = '0'.repeat(value.decimals);
  return { value: value.amount, style: { numFmt: zeros ? `#,##0.${zeros}` : '#,##0' } };
}

function toText(value: Value): string | number | null {
  if (value === null || typeof value !== 'object') return value;
  return 'day' in value ? value.day : value.amount.toFixed(value.decimals);
}

/** What spreadsheets call a column: "A" for the first, "AA" for the 27th. */
export const letterOf = (index: number): string =>
  (index >= 26 ? letterOf(Math.floor(index / 26) - 1) : '') +
  String.fromCharCode(65 + (index % 26));

/** Makes a spreadsheet file. A CSV file has only the first table. */
export async function writeSheets(kind: Kind, tables: Table[], dateFormat: string): Promise<Blob> {
  const { write, writeCsv } = await library();
  if (kind === 'csv') {
    const [table] = tables;
    const rows = [table?.columns.map((c) => c.header) ?? [], ...(table?.rows ?? [])];
    // The mark at the start tells Excel that names such as "Zoë" are in UTF-8.
    const text = writeCsv(
      rows.map((row) => row.map(toText)),
      { bom: true, escapeFormulae: true },
    );
    return new Blob([text], { type: 'text/csv;charset=utf-8' });
  }
  const sheets = tables.map(({ name, columns, rows }): WriteSheet => {
    const last = letterOf(columns.length - 1);
    return {
      name,
      columns: columns.map(({ width }) => ({ width })),
      rows: [
        columns.map(({ header }) => ({ value: header, style: HEADER })),
        ...rows.map((row) => row.map((value) => toExcel(value, dateFormat))),
      ],
      freezePane: { rows: 1 },
      ...(rows.length > 0 && { autoFilter: { range: `A1:${last}${rows.length + 1}` } }),
      dataValidations: columns.flatMap(({ choices }, i) =>
        choices?.length
          ? [
              {
                type: 'list' as const,
                values: choices,
                allowBlank: true,
                showErrorMessage: false,
                range: `${letterOf(i)}2:${letterOf(i)}5001`,
              },
            ]
          : [],
      ),
    };
  });
  const bytes = await write({ sheets });
  return new Blob([bytes as Uint8Array<ArrayBuffer>], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** Gives a file to the browser to save. */
export function download(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
