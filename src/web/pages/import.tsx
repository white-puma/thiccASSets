import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoney } from '../../shared/money.ts';
import { CONDITIONS, type ImportReport } from '../../shared/schemas.ts';
import {
  findHeader,
  MAX_IMPORT_ROWS,
  matchColumns,
  type SheetColumn,
} from '../../shared/spreadsheet.ts';
import { fold } from '../../shared/text.ts';
import { useCatalog } from '../components/Catalog.tsx';
import { excelDates, useSheetColumns, widthOf } from '../components/ExportDialog.tsx';
import { LocationPicker } from '../components/LocationPicker.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Badge,
  Button,
  CheckField,
  CONTROL,
  LoadFailed,
  Loading,
  Notice,
  Panel,
  SelectField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { errorText } from '../lib/form.ts';
import { refresh } from '../lib/queries.ts';
import { formatBytes, formatDate } from '../lib/regional.ts';
import {
  type Cell,
  type Column,
  download,
  type Kind,
  letterOf,
  MAX_FILE_BYTES,
  readSheets,
  type Sheet,
  type Table,
  writeSheets,
} from '../lib/spreadsheet.ts';

const MAX_COLUMNS = 200;
interface OpenFile {
  /** Tells apart two files with the same name. */
  id: number;
  name: string;
  sheets: Sheet[];
}

export function ImportPage() {
  const { t } = useTranslation();
  const [file, setFile] = useState<OpenFile | null>(null);
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);

  async function open(chosen: File) {
    setFailure(null);
    if (chosen.size > MAX_FILE_BYTES) {
      setFailure(t('sheets.tooLarge', { size: formatBytes(MAX_FILE_BYTES) }));
      return;
    }
    setOpening(true);
    try {
      const sheets = await readSheets(chosen);
      nextId.current += 1;
      setFile({ id: nextId.current, name: chosen.name, sheets });
    } catch {
      setFailure(t('sheets.notASheet'));
    } finally {
      setOpening(false);
    }
  }

  return (
    <>
      <PageTitle title={t('sheets.import')} />
      <div className="grid gap-6">
        <Panel intro={file ? undefined : t('sheets.importIntro')} title={t('sheets.file')}>
          <div className="grid justify-items-start gap-4">
            {failure && <Notice tone="danger">{failure}</Notice>}
            {file && <p className="font-semibold wrap-anywhere">{file.name}</p>}
            <input
              ref={chooser}
              type="file"
              hidden
              accept=".xlsx,.xlsm,.xls,.xlsb,.ods,.csv,.tsv,.txt,text/csv"
              onChange={({ target }) => {
                const [chosen] = target.files ?? [];
                // So that choosing the same file again, after a change, counts as a choice too.
                target.value = '';
                if (chosen) void open(chosen);
              }}
            />
            <Button
              look={file ? 'secondary' : 'primary'}
              busy={opening}
              onClick={() => chooser.current?.click()}
            >
              {file ? t('sheets.chooseOther') : t('sheets.choose')}
            </Button>
            {!file && <p className="max-w-prose text-muted">{t('sheets.chooseHelp')}</p>}
          </div>
        </Panel>
        {file ? <Workbook key={file.id} file={file} /> : <EmptySheets />}
      </div>
    </>
  );
}

// An empty sheet to fill in ---------------------------------------------------

const NOT_IN_EMPTY = new Set(['number', 'archived', 'isPrivate']);

function EmptySheets() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { categories, statuses, fields } = useCatalog();
  const columns = useSheetColumns().filter(({ key }) => !NOT_IN_EMPTY.has(key));

  const lists: Record<string, string[]> = {
    statusId: statuses.map((s) => s.name),
    condition: CONDITIONS.map((c) => t(`assets.conditions.${c}`)),
  };
  for (const { id, type, choices } of fields) {
    if (type === 'choice') lists[`fields.${id}`] = choices.map((c) => c.name);
    if (type === 'yesNo') lists[`fields.${id}`] = [t('app.yes'), t('app.no')];
  }
  const example = formatDate('2025-12-31T00:00:00Z', household.dateFormat, 'UTC');
  const listed = (key: string) => ({ list: lists[key]?.join(', ') ?? '' });
  const hints: Record<string, string> = {
    name: t('sheets.hints.name'),
    categoryId: t('sheets.hints.categoryId', { example: categories[0]?.name ?? '' }),
    statusId: t('sheets.hints.statusId', listed('statusId')),
    location: t('sheets.hints.location'),
    quantity: t('sheets.hints.quantity'),
    unit: t('sheets.hints.unit'),
    homeLocationId: t('sheets.hints.homeLocationId'),
    condition: t('sheets.hints.condition', listed('condition')),
    tags: t('sheets.hints.tags'),
    coOwnerIds: t('sheets.hints.coOwnerIds'),
    purchaseDate: t('sheets.hints.purchaseDate', { example }),
    purchasePrice: t('sheets.hints.purchasePrice'),
    currency: t('sheets.hints.currency', { example: household.currency }),
  };
  const hintFor = (key: string) =>
    hints[key] ?? (lists[key] ? t('sheets.hints.choice', listed(key)) : null);

  async function make(kind: Kind) {
    const table: Table = {
      name: t('sheets.sheetName'),
      columns: columns.map(({ key, name }): Column => {
        const choices = lists[key];
        // Excel cannot have longer lists than this, or commas in them.
        const fits = choices?.every((c) => !c.includes(',')) && choices.join(',').length <= 255;
        return { header: name, width: widthOf(key, name), ...(fits && { choices }) };
      }),
      rows: [],
    };
    const help: Table = {
      name: t('sheets.help'),
      columns: [
        { header: t('sheets.helpColumn'), width: 28 },
        { header: t('sheets.helpText'), width: 90 },
      ],
      rows: columns.flatMap(({ key, name }) => {
        const hint = hintFor(key);
        return hint ? [[name, hint]] : [];
      }),
    };
    const file = await writeSheets(kind, [table, help], excelDates(household.dateFormat));
    download(file, `${t('sheets.emptyName')}.${kind}`);
  }
  return (
    <Panel title={t('sheets.noFile')} intro={t('sheets.noFileText')}>
      <div className="flex flex-wrap gap-3">
        <Button look="secondary" onClick={() => make('xlsx')}>
          {t('sheets.emptyExcel')}
        </Button>
        <Button look="secondary" onClick={() => make('csv')}>
          {t('sheets.emptyCsv')}
        </Button>
      </div>
    </Panel>
  );
}

// Matching columns ------------------------------------------------------------

function Workbook({ file }: { file: OpenFile }) {
  const { t } = useTranslation();
  const names = useSheetColumns();
  const id = useId();
  const headerOf = ({ rows }: Sheet) => findHeader(rows.slice(0, 20).map(asText), names);
  const [index, setIndex] = useState(() => {
    // The first sheet with names in it. Others often explain something.
    const hasNames = (sheet: Sheet) =>
      matchColumns(asText(sheet.rows[headerOf(sheet)] ?? []), names).includes('name');
    const found = file.sheets.findIndex(hasNames);
    return Math.max(found >= 0 ? found : file.sheets.findIndex((s) => s.rows.length > 1), 0);
  });
  const [chosen, setChosen] = useState<number | null>(null);
  const sheet = file.sheets[index] ?? { name: '', rows: [] };
  const { rows } = sheet;
  const header = chosen ?? headerOf(sheet);
  // Empty rows between others are skipped, but still count for the numbers that people see.
  const body = rows.flatMap((cells, row) =>
    row > header && cells.some((cell) => cell !== null) ? [{ number: row + 1, cells }] : [],
  );
  const width = rows[0]?.length ?? 0;
  return (
    <>
      {(file.sheets.length > 1 || rows.length > 1) && (
        <Panel>
          <div className="grid gap-4 sm:grid-cols-2">
            {file.sheets.length > 1 && (
              <SelectField
                id={`${id}-sheet`}
                label={t('sheets.sheet')}
                value={index}
                onChange={(event) => {
                  setIndex(Number(event.target.value));
                  setChosen(null);
                }}
              >
                {file.sheets.map((sheet, i) => (
                  <option key={sheet.name} value={i}>
                    {sheet.name}
                  </option>
                ))}
              </SelectField>
            )}
            {rows.length > 1 && (
              <SelectField
                id={`${id}-header`}
                label={t('sheets.headerRow')}
                value={header}
                onChange={(event) => setChosen(Number(event.target.value))}
              >
                {rows.slice(0, 20).map((cells, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows have nothing else, and stay in place
                  <option key={i} value={i}>
                    {t('sheets.rowNumber', {
                      number: i + 1,
                      text: asText(cells).filter(Boolean).join(', ').slice(0, 60),
                    })}
                  </option>
                ))}
              </SelectField>
            )}
          </div>
        </Panel>
      )}
      {body.length === 0 ? (
        <Notice tone="danger">{t('sheets.noRows')}</Notice>
      ) : body.length > MAX_IMPORT_ROWS ? (
        <Notice tone="danger">
          {t('sheets.tooManyRows', { count: body.length, max: MAX_IMPORT_ROWS })}
        </Notice>
      ) : width > MAX_COLUMNS ? (
        <Notice tone="danger">
          {t('sheets.tooManyColumns', { count: width, max: MAX_COLUMNS })}
        </Notice>
      ) : (
        <Columns
          key={`${index} ${header}`}
          name={`${file.id} ${index} ${header}`}
          headers={asText(rows[header] ?? [])}
          rows={body}
        />
      )}
    </>
  );
}

const asText = (cells: Cell[]) => cells.map((cell) => String(cell ?? ''));

interface SheetRow {
  number: number;
  cells: Cell[];
}
type Key = SheetColumn | `fields.${string}` | 'keep' | 'skip';

function Columns({ name, headers, rows }: { name: string; headers: string[]; rows: SheetRow[] }) {
  const { t } = useTranslation();
  const { fields } = useCatalog();
  const names = useSheetColumns();
  const id = useId();
  // Columns that hold nothing at all are not worth asking about.
  const columns = useMemo(
    () =>
      headers.flatMap((header, index) => {
        const samples = new Set<string>();
        for (const { cells } of rows) {
          const text = String(cells[index] ?? '');
          if (text) samples.add(text);
          if (samples.size === 3) break;
        }
        const name = header || t('sheets.column', { letter: letterOf(index) });
        return samples.size > 0 ? [{ index, name, header, samples: [...samples] }] : [];
      }),
    [headers, rows, t],
  );
  const [keys, setKeys] = useState<Key[]>(() =>
    matchColumns(
      columns.map((column) => column.header),
      names,
    ).map((key) => (key as Key | null) ?? 'keep'),
  );
  const option = (key: Key, label: string, own: Key | undefined) => {
    // A thing has one name and one price, but the notes can come from anywhere.
    const used = key !== own && key !== 'notes' && keys.includes(key);
    return (
      <option key={key} value={key} disabled={used}>
        {used ? t('sheets.used', { name: label }) : label}
      </option>
    );
  };
  const chosen = columns.flatMap((column, i) => {
    const key = keys[i] ?? 'skip';
    return key === 'skip' ? [] : [{ ...column, key }];
  });
  return (
    <>
      <Panel title={t('sheets.columns')} intro={t('sheets.columnsText')}>
        <ul className="divide-y divide-line">
          {columns.map((column, i) => (
            <li
              key={column.index}
              className="grid items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-2"
            >
              <div className="grid min-w-0 gap-0.5">
                <label htmlFor={`${id}-${column.index}`} className="font-semibold wrap-anywhere">
                  {column.name}
                </label>
                <p
                  id={`${id}-${column.index}-help`}
                  className="line-clamp-2 text-sm text-muted wrap-anywhere"
                >
                  {column.samples.join(' · ')}
                </p>
              </div>
              <select
                id={`${id}-${column.index}`}
                aria-describedby={`${id}-${column.index}-help`}
                className={CONTROL}
                value={keys[i]}
                onChange={(event) =>
                  setKeys(keys.map((key, at) => (at === i ? (event.target.value as Key) : key)))
                }
              >
                <option value="keep">{t('sheets.keep')}</option>
                <option value="skip">{t('sheets.skip')}</option>
                <optgroup label={t('sheets.details')}>
                  {names
                    .filter(({ key }) => !key.startsWith('fields.'))
                    .map(({ key, name }) => option(key, name, keys[i]))}
                </optgroup>
                {fields.length > 0 && (
                  <optgroup label={t('sheets.own')}>
                    {names
                      .filter(({ key }) => key.startsWith('fields.'))
                      .map(({ key, name }) => option(key, name, keys[i]))}
                  </optgroup>
                )}
              </select>
            </li>
          ))}
        </ul>
      </Panel>
      {keys.includes('name') ? (
        <Preview name={`${name} ${keys.join()}`} columns={chosen} rows={rows} />
      ) : (
        <Notice tone="danger">{t('sheets.needsName')}</Notice>
      )}
    </>
  );
}

// What happens ----------------------------------------------------------------

interface ChosenColumn {
  index: number;
  name: string;
  header: string;
  key: Exclude<Key, 'skip'>;
}

const SHOW = ['all', 'remarks', 'duplicate', 'noName'] as const;
type Show = (typeof SHOW)[number];
const PER_PAGE = 50;

function Preview({
  name,
  columns,
  rows,
}: {
  /** Changes when the columns or rows do. */
  name: string;
  columns: ChosenColumn[];
  rows: SheetRow[];
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { locations } = useCatalog();
  const navigate = useNavigate();
  const toast = useToast();
  const [addMissing, setAddMissing] = useState(true);
  const [parentId, setParentId] = useState<string | null>(null);
  const [addDuplicates, setAddDuplicates] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [adding, setAdding] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const base = `/households/${household.id}/assets/import`;

  const body = () => {
    const conditions = new Map(CONDITIONS.map((c) => [fold(t(`assets.conditions.${c}`)), c]));
    return {
      columns: columns.map(({ key, name }) => ({ key, header: name.slice(0, 200) })),
      rows: rows.map(({ cells }) =>
        columns.map(({ index, key }) => {
          const cell = cells[index] ?? null;
          return key === 'condition' ? (conditions.get(fold(String(cell))) ?? cell) : cell;
        }),
      ),
      addMissing,
      parentId: addMissing ? parentId : null,
      addDuplicates,
      isPrivate,
    };
  };
  const check = useQuery({
    queryKey: ['household', household.id, 'import', name, addMissing, parentId, addDuplicates],
    queryFn: () => api.post<ImportReport>(`${base}/check`, body()),
    placeholderData: keepPreviousData,
    // Thousands of rows are too much to keep for every choice somebody tries.
    gcTime: 0,
  });

  async function add() {
    setAdding(true);
    setFailure(null);
    try {
      const { assets } = await api.post<{ assets: number }>(base, body());
      await navigate({ to: '/assets', search: { sort: 'newest' } });
      toast(t('sheets.added', { count: assets }));
      await refresh(['household', household.id]);
    } catch (error) {
      setFailure(errorText(error));
      setAdding(false);
    }
  }

  const report = check.data;
  return (
    <>
      <Panel title={t('sheets.options')}>
        <div className="grid gap-2">
          <CheckField
            label={t('sheets.addMissing')}
            help={t('sheets.addMissingHelp')}
            checked={addMissing}
            onChange={setAddMissing}
          />
          {addMissing && locations.length > 0 && columns.some((c) => c.key === 'location') && (
            <div className="pb-2 sm:max-w-sm sm:pl-8">
              <LocationPicker
                id="import-parent"
                label={t('sheets.parent')}
                none={t('app.none')}
                value={parentId}
                onChange={setParentId}
              />
            </div>
          )}
          <CheckField
            label={t('sheets.addDuplicates')}
            help={t('sheets.addDuplicatesHelp')}
            checked={addDuplicates}
            onChange={setAddDuplicates}
          />
          <CheckField
            label={t('sheets.isPrivate')}
            help={t('sheets.isPrivateHelp')}
            checked={isPrivate}
            onChange={setIsPrivate}
          />
        </div>
      </Panel>
      <Panel title={t('sheets.preview')}>
        {check.error ? (
          <LoadFailed error={check.error} retry={check.refetch} />
        ) : report ? (
          <div className="grid gap-6">
            <Summary report={report} />
            <div className="grid justify-items-start gap-2">
              {failure && <Notice tone="danger">{failure}</Notice>}
              {report.assets > 0 && (
                <Button busy={adding || check.isPlaceholderData} onClick={add}>
                  {t('sheets.add', { count: report.assets })}
                </Button>
              )}
              {adding && rows.length > 500 && (
                <p role="status" className="text-muted">
                  {t('sheets.adding')}
                </p>
              )}
            </div>
            <Rows report={report} columns={columns} rows={rows} />
          </div>
        ) : (
          <Loading />
        )}
      </Panel>
    </>
  );
}

function Summary({ report }: { report: ImportReport }) {
  const { t } = useTranslation();
  const count = (outcome: ImportReport['rows'][number]['outcome']) =>
    report.rows.filter((row) => row.outcome === outcome).length;
  const duplicates = count('duplicate');
  const noNames = count('noName');
  const toNotes = report.rows.reduce((sum, row) => sum + row.remarks.length, 0);
  const some = (names: string[]) => {
    const shown = names.slice(0, 8).join(', ');
    return names.length > 8
      ? t('sheets.andMore', { names: shown, count: names.length - 8 })
      : shown;
  };
  const about = (names: string[]) => ({ count: names.length, names: some(names) });
  const { locations, categories, people } = report;
  const lines = [
    locations.length > 0 && t('sheets.newLocations', about(locations)),
    categories.length > 0 && t('sheets.newCategories', about(categories)),
    people.length > 0 && t('sheets.newPeople', about(people)),
    duplicates > 0 && t('sheets.duplicates', { count: duplicates }),
    noNames > 0 && t('sheets.noNames', { count: noNames }),
    toNotes > 0 && t('sheets.toNotes', { count: toNotes }),
  ].filter((line) => line !== false);
  return (
    <div role="status" className="grid gap-2">
      <p className="text-lg font-bold">
        {report.assets > 0 ? t('sheets.ready', { count: report.assets }) : t('sheets.nothing')}
      </p>
      {lines.length > 0 && (
        <ul className="grid list-disc gap-1 pl-5 wrap-anywhere">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Rows({
  report,
  columns,
  rows,
}: {
  report: ImportReport;
  columns: ChosenColumn[];
  rows: SheetRow[];
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const [show, setShow] = useState<Show>('all');
  const [shown, setShown] = useState(PER_PAGE);
  const matches = report.rows.flatMap((row, index) => {
    const match =
      show === 'all' || (show === 'remarks' ? row.remarks.length > 0 : row.outcome === show);
    return match ? [{ ...row, index }] : [];
  });
  return (
    <div className="grid gap-3">
      <SelectField
        id="import-show"
        label={t('sheets.rows')}
        value={show}
        onChange={(event) => {
          setShow(event.target.value as Show);
          setShown(PER_PAGE);
        }}
      >
        {SHOW.map((value) => (
          <option key={value} value={value}>
            {t(`sheets.show.${value}`)}
          </option>
        ))}
      </SelectField>
      {matches.length === 0 && <p className="text-muted">{t('sheets.noneLikeThat')}</p>}
      <ul className="divide-y divide-line">
        {matches.slice(0, shown).map(({ index, ...row }) => {
          const { outcome, sameAs, sameAsRow } = row;
          const details = [
            row.category,
            row.location,
            row.quantity !== null &&
              (row.unit
                ? `${row.quantity} ${row.unit}`
                : `${t('assets.fields.quantity')}: ${row.quantity}`),
            row.purchaseDate &&
              formatDate(`${row.purchaseDate}T00:00:00Z`, household.dateFormat, 'UTC'),
            row.purchasePrice !== null &&
              formatMoney(row.purchasePrice, row.currency, household.currency),
          ].filter(Boolean);
          return (
            <li key={index} className="grid gap-0.5 py-3">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm text-muted">
                  {t('sheets.row', { number: rows[index]?.number })}
                </span>
                <span className="font-semibold wrap-anywhere">
                  {row.name || t('sheets.noName')}
                </span>
                {(outcome === 'duplicate' || outcome === 'noName') && (
                  <Badge tone="danger">{t('sheets.leftOut')}</Badge>
                )}
              </span>
              <span className="text-sm text-muted wrap-anywhere">
                {[
                  outcome === 'joined' && t('sheets.joined'),
                  sameAs
                    ? t('sheets.same', { number: sameAs.number, name: sameAs.name })
                    : sameAsRow !== null &&
                      t('sheets.sameRow', { number: rows[sameAsRow]?.number }),
                  ...details,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {row.remarks.map(({ column, reason }) => {
                const at = columns[column];
                const value = String(rows[index]?.cells[at?.index ?? -1] ?? '');
                return (
                  <span key={column} className="text-sm text-danger wrap-anywhere">
                    {t(`sheets.remarks.${reason}`, {
                      column: at?.name,
                      value: value.length > 60 ? `${value.slice(0, 60)}…` : value,
                    })}
                  </span>
                );
              })}
            </li>
          );
        })}
      </ul>
      {matches.length > shown && (
        <Button
          look="secondary"
          className="justify-self-start"
          onClick={() => setShown(shown + PER_PAGE)}
        >
          {t('assets.more')}
        </Button>
      )}
    </div>
  );
}
