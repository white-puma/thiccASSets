import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { decimals } from '../../shared/money.ts';
import type { Asset, AssetFilters, CustomField, Stock } from '../../shared/schemas.ts';
import { LEVEL, SHEET_COLUMNS, type SheetColumn } from '../../shared/spreadsheet.ts';
import { dayIn } from '../../shared/value.ts';
import { api } from '../lib/api.ts';
import { errorText } from '../lib/form.ts';
import { type AssetExport, exportPath } from '../lib/queries.ts';
import { download, type Kind, type Table, type Value, writeSheets } from '../lib/spreadsheet.ts';
import { useCatalog } from './Catalog.tsx';
import { useHousehold } from './Shell.tsx';
import { Button, Dialog, Notice, SelectField, useToast } from './ui.tsx';
import { useDepreciationText } from './Worth.tsx';

/** Every column a spreadsheet of assets can have, with what it is called there. */
export function useSheetColumns(): { key: SheetColumn | `fields.${string}`; name: string }[] {
  const { t } = useTranslation();
  const { fields } = useCatalog();
  return [
    ...SHEET_COLUMNS.map((key) => ({ key, name: t(`assets.fields.${key}`) })),
    ...fields.map(({ id, name, unit }) => ({
      key: `fields.${id}` as const,
      name: unit ? `${name} (${unit})` : name,
    })),
  ];
}

const WIDE = new Set(['name', 'location', 'homeLocationId', 'description', 'notes']);
export const widthOf = (key: string, header: string) =>
  WIDE.has(key) ? 32 : Math.max(14, Math.min(header.length + 4, 28));

/** The dates of a household, the way Excel writes them down. */
export const excelDates = (format: string) => format.toLowerCase();

/** Turns assets into rows, in words that can be read again when somebody imports them. */
function useAssetTable(): (assets: Asset[]) => Table {
  const { t } = useTranslation();
  const { categories, statuses, people, fields, path } = useCatalog();
  const columns = useSheetColumns();
  const depreciation = useDepreciationText();
  const category = (id: string | null): string | null => {
    const found = categories.find((c) => c.id === id);
    if (!found) return null;
    return [category(found.parentId), found.name].filter(Boolean).join(LEVEL);
  };
  const person = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  const yesNo = (yes: boolean) => t(yes ? 'app.yes' : 'app.no');
  const own = ({ id, type, choices }: CustomField, asset: Asset): Value => {
    const value = asset.fields[id];
    if (!value) return null;
    if (type === 'number') return Number(value);
    if (type === 'date') return { day: value };
    if (type === 'yesNo') return yesNo(value === 'true');
    return type === 'choice' ? (choices.find((c) => c.id === value)?.name ?? null) : value;
  };

  const toRow = (asset: Asset, place: Stock | undefined, isFirst: boolean): Value[] => {
    // Only on the first row, so that adding up a column gives the right answer.
    const money = (amount: number | null): Value => {
      const digits = decimals(asset.currency);
      return amount === null || !isFirst
        ? null
        : { amount: amount / 10 ** digits, decimals: digits };
    };
    const day = (value: string | null): Value => (value ? { day: value } : null);
    const values: Record<SheetColumn, Value> = {
      number: asset.number,
      name: asset.name,
      categoryId: category(asset.categoryId),
      statusId: statuses.find((s) => s.id === asset.statusId)?.name ?? null,
      location: path(place?.locationId ?? null),
      spot: place?.spot ?? null,
      quantity: place?.quantity ?? 0,
      unit: asset.unit,
      minQuantity: asset.minQuantity,
      homeLocationId: path(asset.homeLocationId),
      condition: asset.condition && t(`assets.conditions.${asset.condition}`),
      brand: asset.brand,
      model: asset.model,
      manufacturer: asset.manufacturer,
      serialNumber: asset.serialNumber,
      barcode: asset.barcode,
      assetTag: asset.assetTag,
      tags: asset.tags.join(', '),
      ownerId: person(asset.ownerId),
      coOwnerIds: asset.coOwnerIds.map(person).filter(Boolean).join(', '),
      purchaseDate: day(asset.purchaseDate),
      purchasePrice: money(asset.purchasePrice),
      retailer: asset.retailer,
      currentValue: money(asset.currentValue),
      depreciation: asset.depreciation && depreciation(asset.depreciation, asset.currency),
      replacementValue: money(asset.replacementValue),
      currency: asset.currency,
      warrantyUntil: day(asset.warrantyUntil),
      disposedOn: day(asset.disposedOn),
      disposalValue: money(asset.disposalValue),
      archived: yesNo(asset.archived),
      isPrivate: yesNo(asset.isPrivate),
      description: asset.description,
      notes: asset.notes,
    };
    return [...SHEET_COLUMNS.map((key) => values[key]), ...fields.map((f) => own(f, asset))].map(
      (value) => (value === '' ? null : value),
    );
  };
  return (assets) => ({
    name: t('sheets.sheetName'),
    columns: columns.map(({ key, name }) => ({ header: name, width: widthOf(key, name) })),
    rows: assets.flatMap((asset) => {
      const places = asset.stock.length > 0 ? asset.stock : [undefined];
      return places.map((place, i) => toRow(asset, place, i === 0));
    }),
  });
}

/** Where the assets for an export come from. */
export type ExportSource =
  { assets: Asset[]; name: string } | { filters: AssetFilters; ids?: Set<string> };

const PER_PAGE = 200;
const EVERYTHING: AssetFilters[] = [
  { view: 'current', sort: 'number' },
  { view: 'gone', sort: 'number' },
  { view: 'archived', sort: 'number' },
];

/** Asks what somebody wants in the file, and makes it. Give it `null` to keep it closed. */
export function ExportDialog({
  source,
  onClose,
}: {
  source: ExportSource | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  // Keeps the words on screen while the dialog closes.
  const last = useRef(source);
  if (source) last.current = source;
  const shown = last.current;
  const title =
    shown && 'assets' in shown
      ? t('sheets.exportOne', { name: shown.name })
      : shown?.ids
        ? t('sheets.exportSelected', { count: shown.ids.size })
        : t('sheets.export');
  return (
    <Dialog open={source !== null} onClose={onClose} title={title} text={t('sheets.exportText')}>
      {shown && <ExportForm source={shown} onDone={onClose} />}
    </Dialog>
  );
}

function ExportForm({ source, onDone }: { source: ExportSource; onDone: () => void }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toTable = useAssetTable();
  const toast = useToast();
  const id = useId();
  const [everything, setEverything] = useState(false);
  const [kind, setKind] = useState<Kind>('xlsx');
  const [reading, setReading] = useState<{ number: number; count: number } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  /** Reads page after page, until there is nothing left to find. */
  async function collect(): Promise<Asset[]> {
    if ('assets' in source) return source.assets;
    const { filters, ids } = source;
    const found = new Map<string, Asset>();
    for (const search of everything ? EVERYTHING : [filters]) {
      for (let offset = 0; ; offset += PER_PAGE) {
        const path = exportPath(household.id, search, offset, PER_PAGE);
        const page = await api.get<AssetExport>(path);
        for (const asset of page.assets) {
          if (!ids || ids.has(asset.id)) found.set(asset.id, asset);
        }
        if (page.assets.length < PER_PAGE || found.size === ids?.size) break;
        setReading({ number: Math.min(offset + PER_PAGE, page.total), count: page.total });
      }
    }
    return [...found.values()];
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        setFailure(null);
        setReading({ number: 0, count: 0 });
        try {
          const assets = await collect();
          const today = dayIn(household.timeZone);
          download(
            await writeSheets(kind, [toTable(assets)], excelDates(household.dateFormat)),
            `${t('sheets.fileName')}-${today}.${kind}`,
          );
          toast(t('sheets.exported', { count: assets.length }));
          onDone();
        } catch (error) {
          setFailure(errorText(error));
          setReading(null);
        }
      }}
    >
      {failure && <Notice tone="danger">{failure}</Notice>}
      {'filters' in source && !source.ids && (
        <SelectField
          id={`${id}-what`}
          label={t('sheets.exportWhat')}
          value={everything ? 'all' : 'shown'}
          onChange={(event) => setEverything(event.target.value === 'all')}
        >
          <option value="shown">{t('sheets.exportShown')}</option>
          <option value="all">{t('sheets.exportAll')}</option>
        </SelectField>
      )}
      <SelectField
        id={`${id}-kind`}
        label={t('sheets.exportFormat')}
        help={t('sheets.exportPlaces')}
        value={kind}
        onChange={(event) => setKind(event.target.value as Kind)}
      >
        <option value="xlsx">{t('sheets.excel')}</option>
        <option value="csv">{t('sheets.csv')}</option>
      </SelectField>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span role="status" className="text-muted">
          {reading !== null && reading.count > 0 && t('sheets.reading', reading)}
        </span>
        <Button type="submit" busy={reading !== null}>
          {t('sheets.download')}
        </Button>
      </div>
    </form>
  );
}
