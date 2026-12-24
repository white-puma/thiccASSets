import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { EllipsisVertical, Minus, Plus, Trash2 } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoney } from '../../shared/money.ts';
import {
  type Asset,
  type AuditEntry,
  type BulkChange,
  type FieldType,
  type FileKind,
  moveAssetSchema,
  type Stock,
  setStockSchema,
  TRASH_DAYS,
} from '../../shared/schemas.ts';
import { isAway, isLow, quantityOf } from '../components/AssetList.tsx';
import { useCatalog } from '../components/Catalog.tsx';
import { ExportDialog, type ExportSource } from '../components/ExportDialog.tsx';
import { Documents, Photos } from '../components/Files.tsx';
import { LocationPicker } from '../components/LocationPicker.tsx';
import { useFieldsFor, useShowField } from '../components/OwnFields.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Badge,
  Button,
  buttonClass,
  CheckField,
  type Confirmation,
  ConfirmDialog,
  Dialog,
  LoadFailed,
  Loading,
  Menu,
  Notice,
  Panel,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { ApiError, api } from '../lib/api.ts';
import { useClock } from '../lib/clock.ts';
import { errorText, useForm } from '../lib/form.ts';
import { type AuditPage, queries, refresh } from '../lib/queries.ts';
import { formatDate } from '../lib/regional.ts';
import en from '../locales/en.json';
import { LocationTrail } from './locations.tsx';

const route = getRouteApi('/inside/catalog/assets/$assetId');
const FIELDS = en.assets.fields;

export function AssetPage() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { assetId } = route.useParams();
  const asset = useQuery(queries.asset(household.id, assetId));
  if (asset.isPending) return <Loading />;
  if (asset.error instanceof ApiError && asset.error.code === 'not_found') {
    return (
      <>
        <PageTitle title={t('assets.notFound')} />
        <Link to="/assets" className={buttonClass()}>
          {t('assets.title')}
        </Link>
      </>
    );
  }
  if (asset.error) return <LoadFailed error={asset.error} retry={asset.refetch} />;
  return <AssetView key={assetId} asset={asset.data} />;
}

/** Dates without a time, such as the day something was bought. */
function useDay() {
  const { household } = useHousehold();
  return (day: string) => formatDate(`${day}T00:00:00Z`, household.dateFormat, 'UTC');
}

function AssetView({ asset }: { asset: Asset }) {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const { statuses } = useCatalog();
  const navigate = useNavigate();
  const toast = useToast();
  const clock = useClock();
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [exporting, setExporting] = useState<ExportSource | null>(null);
  const { id, name } = asset;
  const base = `/households/${household.id}`;
  const status = statuses.find((s) => s.id === asset.statusId);
  const inTrash = asset.deletedAt !== null;
  const editable = can('assets.write') && !inTrash;

  const apply = async (change: BulkChange, message: string) => {
    await api.post(`${base}/assets/bulk`, { ids: [id], change });
    await refresh(['household', household.id]);
    toast(message);
  };
  const now = (change: BulkChange, message: string) =>
    apply(change, message).catch((error: unknown) => toast(errorText(error), 'danger'));

  const askTrash = () =>
    setConfirming({
      title: t('assets.trashTitle', { name }),
      text: t('assets.trashText'),
      action: t('assets.trash'),
      danger: true,
      run: async () => {
        await apply({ action: 'trash' }, t('assets.trashed', { name }));
        await navigate({ to: '/assets' });
      },
    });
  const askDelete = () =>
    setConfirming({
      title: t('assets.deleteTitle', { name }),
      text: t('assets.deleteText'),
      action: t('assets.deleteForGood'),
      danger: true,
      run: async () => {
        await api.delete(`${base}/trash/${id}`);
        await navigate({ to: '/assets', search: { view: 'trash' } });
        await refresh(['household', household.id]);
        toast(t('assets.deleted', { name }));
      },
    });

  return (
    <>
      <PageTitle title={name}>
        {editable && (
          <div className="flex gap-2">
            <Link to="/assets/$assetId/edit" params={{ assetId: id }} className={buttonClass()}>
              {t('assets.edit')}
            </Link>
            <Menu
              label={t('app.moreActions')}
              className={buttonClass('secondary', 'px-3')}
              items={[
                {
                  label: t('assets.copy'),
                  run: () => navigate({ to: '/assets/new', search: { copy: id } }),
                },
                {
                  label: t('templates.save'),
                  run: () => navigate({ to: '/templates/new', search: { from: id } }),
                },
                asset.archived
                  ? {
                      label: t('assets.unarchive'),
                      run: () => now({ action: 'unarchive' }, t('assets.unarchivedDone', { name })),
                    }
                  : {
                      label: t('assets.archive'),
                      run: () => now({ action: 'archive' }, t('assets.archivedDone', { name })),
                    },
                {
                  label: t('sheets.export'),
                  run: () => setExporting({ assets: [asset], name }),
                },
                { label: t('assets.trash'), run: askTrash },
              ]}
            >
              <EllipsisVertical aria-hidden className="size-5" />
            </Menu>
          </div>
        )}
      </PageTitle>
      <div className="grid gap-6">
        <p className="-mt-3 flex flex-wrap items-center gap-2">
          <span className="text-muted">{t('assets.number', { number: asset.number })}</span>
          {status && <Badge tone={status.isGone ? undefined : 'good'}>{status.name}</Badge>}
          {asset.archived && <Badge>{t('assets.archived')}</Badge>}
          {isLow(asset) && <Badge tone="danger">{t('assets.low')}</Badge>}
        </p>
        {asset.deletedAt && (
          <Notice tone="danger">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {t('assets.inTrash', {
                  date: clock(
                    new Date(Date.parse(asset.deletedAt) + TRASH_DAYS * 86_400_000).toISOString(),
                  ),
                })}
              </span>
              <span className="flex flex-wrap gap-3">
                {can('assets.write') && (
                  <Button
                    look="secondary"
                    onClick={() => now({ action: 'restore' }, t('assets.restored', { name }))}
                  >
                    {t('assets.restore')}
                  </Button>
                )}
                {can('trash.empty') && (
                  <Button look="danger" onClick={askDelete}>
                    {t('assets.deleteForGood')}
                  </Button>
                )}
              </span>
            </div>
          </Notice>
        )}
        <Photos asset={asset} editable={editable} />
        <Where asset={asset} editable={editable} />
        <Facts asset={asset} />
        <Documents asset={asset} editable={editable} />
        <History asset={asset} />
      </div>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
      <ExportDialog source={exporting} onClose={() => setExporting(null)} />
    </>
  );
}

// Where it is -----------------------------------------------------------------

function Where({ asset, editable }: { asset: Asset; editable: boolean }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { trail, path } = useCatalog();
  const toast = useToast();
  const [moving, setMoving] = useState<Stock | null>(null);
  const [counting, setCounting] = useState(false);
  const [busy, setBusy] = useState(false);
  const counted = asset.tracking === 'quantity';
  const base = `/households/${household.id}/assets/${asset.id}`;
  const nameOf = (place: Stock) => path(place.locationId) ?? t('locations.none');

  const save = async (work: () => Promise<unknown>, message?: string) => {
    setBusy(true);
    try {
      await work();
      if (message) toast(message);
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await refresh(['household', household.id]);
    setBusy(false);
  };
  const adjust = (place: Stock, by: number) =>
    save(() =>
      api.put(`${base}/stock`, {
        version: asset.version,
        stock: asset.stock.map((s) =>
          s === place ? { ...s, quantity: Math.max(0, s.quantity + by) } : s,
        ),
      }),
    );
  const round =
    'grid size-11 cursor-pointer place-items-center rounded-lg border border-field hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <Panel
      title={t('assets.sections.where')}
      action={
        editable &&
        counted && (
          <Button look="secondary" onClick={() => setCounting(true)}>
            {t('assets.amounts')}
          </Button>
        )
      }
    >
      <ul className="divide-y divide-line">
        {asset.stock.map((place) => (
          <li
            key={place.locationId}
            className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-48 flex-1">
              {place.locationId ? (
                <LocationTrail locations={trail(place.locationId)} />
              ) : (
                <p className="font-semibold">{t('locations.none')}</p>
              )}
              {place.spot && <p className="text-muted">{place.spot}</p>}
            </div>
            {counted && (
              <div className="flex items-center gap-2">
                {editable && (
                  <button
                    type="button"
                    className={round}
                    disabled={busy || place.quantity === 0}
                    aria-label={t('assets.oneLess', { location: nameOf(place) })}
                    onClick={() => adjust(place, -1)}
                  >
                    <Minus aria-hidden className="size-4" />
                  </button>
                )}
                <span className="min-w-12 text-center font-semibold">
                  {t('assets.quantityOf', { count: place.quantity, unit: asset.unit }).trim()}
                </span>
                {editable && (
                  <button
                    type="button"
                    className={round}
                    disabled={busy}
                    aria-label={t('assets.oneMore', { location: nameOf(place) })}
                    onClick={() => adjust(place, 1)}
                  >
                    <Plus aria-hidden className="size-4" />
                  </button>
                )}
              </div>
            )}
            {editable && (!counted || place.quantity > 0) && (
              <Button
                look="secondary"
                {...(asset.stock.length > 1 && {
                  'aria-label': `${t('assets.move')}: ${nameOf(place)}`,
                })}
                onClick={() => setMoving(place)}
              >
                {t('assets.move')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {asset.stock.length > 1 && (
        <p className="mt-3 border-t border-line pt-3 font-semibold">
          {t('assets.inAll', { count: quantityOf(asset) })}
        </p>
      )}
      {isAway(asset) && (
        <div className="mt-3">
          <Notice>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('assets.belongsIn', { location: path(asset.homeLocationId) ?? '' })}</span>
              {editable && (
                <Button
                  look="secondary"
                  busy={busy}
                  onClick={() =>
                    save(
                      () => api.post(`${base}/move`, { to: asset.homeLocationId }),
                      t('assets.moved', { name: asset.name }),
                    )
                  }
                >
                  {t('assets.putBack')}
                </Button>
              )}
            </div>
          </Notice>
        </div>
      )}
      <Dialog
        open={moving !== null}
        onClose={() => setMoving(null)}
        title={t('assets.moveTitle', { name: asset.name })}
      >
        {moving && <MoveForm asset={asset} from={moving} onDone={() => setMoving(null)} />}
      </Dialog>
      <Dialog
        open={counting}
        onClose={() => setCounting(false)}
        title={t('assets.amountsTitle', { name: asset.name })}
      >
        <AmountsForm asset={asset} onDone={() => setCounting(false)} />
      </Dialog>
    </Panel>
  );
}

function MoveForm({ asset, from, onDone }: { asset: Asset; from: Stock; onDone: () => void }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const counted = asset.tracking === 'quantity';
  const form = useForm({
    schema: moveAssetSchema,
    initial: {
      to: from.locationId,
      quantity: String(from.quantity),
      spot: '',
      makeHome: !isAway(asset),
    },
    prepare: (values) => ({
      ...values,
      from: from.locationId,
      quantity: counted ? (values.quantity.trim() ? Number(values.quantity) : Number.NaN) : null,
    }),
    onSubmit: async (values) => {
      await api.post(`/households/${household.id}/assets/${asset.id}/move`, values);
      await refresh(['household', household.id]);
      toast(t('assets.moved', { name: asset.name }));
      onDone();
    },
  });
  const to = form.field('to');
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <LocationPicker
        id={to.id}
        label={t('assets.moveTo')}
        none={t('locations.none')}
        value={form.values.to}
        error={to.error}
        onChange={(next) => form.set({ to: next })}
      />
      {counted && (
        <TextField
          inputMode="numeric"
          autoComplete="off"
          label={t('assets.moveHowMany')}
          help={t('assets.moveHowManyHelp', { count: from.quantity })}
          {...form.field('quantity')}
        />
      )}
      <TextField
        autoComplete="off"
        label={t('assets.fields.spot')}
        placeholder={t('assets.fields.spotPlaceholder')}
        {...form.field('spot')}
      />
      {!counted && (
        <CheckField
          label={t('assets.makeHome')}
          help={t('assets.makeHomeHelp')}
          checked={form.values.makeHome}
          onChange={(makeHome) => form.set({ makeHome })}
        />
      )}
      <Button type="submit" busy={form.busy} className="justify-self-end">
        {t('assets.move')}
      </Button>
    </form>
  );
}

function AmountsForm({ asset, onDone }: { asset: Asset; onDone: () => void }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { path } = useCatalog();
  const id = useId();
  // The version these numbers come from, even if somebody else changes them meanwhile.
  const [version] = useState(asset.version);
  const [rows, setRows] = useState(
    asset.stock.map((place) => ({ ...place, quantity: String(place.quantity) })),
  );
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    const parsed = setStockSchema.safeParse({
      version,
      stock: rows.map((row) => ({
        ...row,
        quantity: row.quantity.trim() ? Number(row.quantity) : Number.NaN,
      })),
    });
    if (!parsed.success) {
      const index = parsed.error.issues[0]?.path[1];
      setFailure(t('errors.validation'));
      document.getElementById(`${id}-${String(index)}`)?.focus();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await api.put(`/households/${household.id}/assets/${asset.id}/stock`, parsed.data);
      await refresh(['household', household.id]);
      onDone();
    } catch (error) {
      setFailure(errorText(error));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      {failure && <Notice tone="danger">{failure}</Notice>}
      <ul className="grid gap-3">
        {rows.map((row, index) => {
          const location = path(row.locationId) ?? t('locations.none');
          return (
            <li key={row.locationId} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <TextField
                  id={`${id}-${index}`}
                  inputMode="numeric"
                  autoComplete="off"
                  label={location}
                  aria-label={t('assets.amountIn', { location })}
                  value={row.quantity}
                  onChange={(event) => {
                    const quantity = event.target.value;
                    setRows(rows.map((r) => (r === row ? { ...r, quantity } : r)));
                  }}
                />
              </div>
              {rows.length > 1 && (
                <button
                  type="button"
                  aria-label={t('assets.removePlace', { location })}
                  onClick={() => setRows(rows.filter((r) => r !== row))}
                  className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
                >
                  <Trash2 aria-hidden className="size-5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {adding ? (
        <LocationPicker
          id={`${id}-new`}
          label={t('assets.addPlace')}
          none={t('app.choose')}
          value={null}
          onChange={(locationId) => {
            if (locationId && !rows.some((row) => row.locationId === locationId)) {
              setRows([...rows, { locationId, quantity: '1', spot: '' }]);
            }
            setAdding(false);
          }}
        />
      ) : (
        <Button look="quiet" className="justify-self-start" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          {t('assets.addPlace')}
        </Button>
      )}
      <Button type="submit" busy={busy} className="justify-self-end">
        {t('app.save')}
      </Button>
    </form>
  );
}

// Details ---------------------------------------------------------------------

function Facts({ asset }: { asset: Asset }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { categories, people } = useCatalog();
  const showField = useShowField();
  const own = useFieldsFor()(null, (id) => id in asset.fields).map((field): [string, ReactNode] => [
    field.name,
    showField(field, asset.fields[field.id]),
  ]);
  const day = useDay();
  const clock = useClock();
  const price = (amount: number | null) =>
    amount === null ? null : formatMoney(amount, asset.currency, household.currency);
  const person = (id: string | null) => people.find((p) => p.id === id)?.name;
  const category = categories.find((c) => c.id === asset.categoryId);
  const main = categories.find((c) => c.id === category?.parentId);
  const over =
    asset.warrantyUntil !== null &&
    asset.warrantyUntil < new Date().toLocaleDateString('en-CA', { timeZone: household.timeZone });

  const details: [keyof typeof FIELDS, ReactNode][] = [
    ['categoryId', [main?.name, category?.name].filter(Boolean).join(' › ')],
    ['brand', asset.brand],
    ['model', asset.model],
    ['serialNumber', asset.serialNumber],
    ['manufacturer', asset.manufacturer],
    ['barcode', asset.barcode],
    ['assetTag', asset.assetTag],
    ['condition', asset.condition && t(`assets.conditions.${asset.condition}`)],
    [
      'tags',
      asset.tags.length > 0 && (
        <span className="flex flex-wrap gap-2">
          {asset.tags.map((tag) => (
            <Link
              key={tag}
              to="/assets"
              search={{ tag }}
              className="rounded-full bg-sunken px-3 py-1 text-sm font-semibold hover:bg-brand-soft"
            >
              {tag}
            </Link>
          ))}
        </span>
      ),
    ],
    ['minQuantity', asset.minQuantity],
    ['ownerId', person(asset.ownerId)],
    ['coOwnerIds', asset.coOwnerIds.map(person).filter(Boolean).join(', ')],
    ['createdAt', clock(asset.createdAt)],
  ];
  const money: [keyof typeof FIELDS, ReactNode][] = [
    ['purchaseDate', asset.purchaseDate && day(asset.purchaseDate)],
    ['purchasePrice', price(asset.purchasePrice)],
    ['retailer', asset.retailer],
    ['currentValue', price(asset.currentValue)],
    ['replacementValue', price(asset.replacementValue)],
    [
      'warrantyUntil',
      asset.warrantyUntil &&
        `${day(asset.warrantyUntil)}${over ? ` (${t('assets.warrantyOver')})` : ''}`,
    ],
    ['disposedOn', asset.disposedOn && day(asset.disposedOn)],
    ['disposalValue', price(asset.disposalValue)],
  ];
  const named = (facts: [keyof typeof FIELDS, ReactNode][]) =>
    facts.map(([key, value]): [string, ReactNode] => [t(`assets.fields.${key}`), value]);
  return (
    <>
      <FactPanel title={t('assets.sections.details')} facts={[...named(details), ...own]} />
      <FactPanel title={t('assets.sections.money')} facts={named(money)} />
      {(asset.description || asset.notes) && (
        <Panel title={t('assets.sections.notes')}>
          <div className="grid max-w-prose gap-4 whitespace-pre-line wrap-anywhere">
            {asset.description && <p>{asset.description}</p>}
            {asset.notes && <p>{asset.notes}</p>}
          </div>
        </Panel>
      )}
    </>
  );
}

/** Only what somebody filled in. */
function FactPanel({ title, facts }: { title: string; facts: [string, ReactNode][] }) {
  const known = facts.filter(([, value]) => value || value === 0);
  if (known.length === 0) return null;
  return (
    <Panel title={title}>
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        {known.map(([label, value], index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two fields can have the same name
          <div key={index} className="grid content-start gap-0.5">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="font-semibold wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

// History ---------------------------------------------------------------------

function History({ asset }: { asset: Asset }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const clock = useClock();
  const path = `/households/${household.id}/assets/${asset.id}/history`;
  const history = useInfiniteQuery({
    queryKey: ['household', household.id, 'asset', asset.id, 'history'],
    queryFn: ({ pageParam }) =>
      api.get<AuditPage>(`${path}?limit=20${pageParam ? `&before=${pageParam}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextBefore,
  });
  const describe = useDescribe();
  return (
    <Panel title={t('assets.sections.history')}>
      {history.isPending && <Loading />}
      {history.error && <LoadFailed error={history.error} retry={history.refetch} />}
      <ol className="divide-y divide-line">
        {history.data?.pages
          .flatMap((page) => page.entries)
          .map((entry) => (
            <li key={entry.id} className="grid gap-1 py-3 sm:flex sm:justify-between sm:gap-6">
              <div className="min-w-0 wrap-anywhere">
                {describe(entry).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
              <p className="shrink-0 text-sm text-muted sm:text-right">
                {entry.actorName}
                <br className="hidden sm:block" />
                <span className="sm:hidden"> · </span>
                <time dateTime={entry.createdAt}>{clock(entry.createdAt)}</time>
              </p>
            </li>
          ))}
      </ol>
      {history.hasNextPage && (
        <Button
          look="secondary"
          className="mt-4"
          busy={history.isFetchingNextPage}
          onClick={() => history.fetchNextPage()}
        >
          {t('activity.more')}
        </Button>
      )}
    </Panel>
  );
}

const MONEY = new Set(['purchasePrice', 'currentValue', 'replacementValue', 'disposalValue']);
const DAYS = new Set(['purchaseDate', 'warrantyUntil', 'disposedOn']);

/** Turns an entry of the history into a line for each thing that changed. */
function useDescribe(): (entry: AuditEntry) => string[] {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const day = useDay();
  return ({ action, detail }) => {
    const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
    const show = (key: string, value: unknown, type?: FieldType): string => {
      if (value === null || value === undefined || value === '') return t('assets.history.nothing');
      if (Array.isArray(value)) return value.join(', ') || t('assets.history.nothing');
      if (MONEY.has(key)) {
        const currency = text(detail.currency) ?? household.currency;
        return formatMoney(Number(value), currency, household.currency);
      }
      if (type === 'yesNo') return t(value === 'true' ? 'app.yes' : 'app.no');
      if (DAYS.has(key) || type === 'date') return day(String(value));
      if (key === 'condition') {
        return t(`assets.conditions.${value as NonNullable<Asset['condition']>}`);
      }
      if (key === 'tracking') return t(`assets.tracking.${value as Asset['tracking']}`);
      return String(value);
    };
    const from = text(detail.from) ?? t('assets.history.nowhere');
    const to = text(detail.to) ?? t('assets.history.nowhere');
    switch (action) {
      case 'asset.created':
        return [detail.to ? t('assets.history.createdIn', { to }) : t('assets.history.created')];
      case 'asset.moved':
        return typeof detail.quantity === 'number' && 'unit' in detail
          ? [t('assets.history.movedSome', { quantity: detail.quantity, from, to })]
          : [t('assets.history.moved', { from, to })];
      case 'asset.stock_changed':
        return [t('assets.history.stock', { from: String(detail.from), to: String(detail.to) })];
      case 'asset.updated': {
        const changes = (detail.changes ?? {}) as Record<
          string,
          { from?: unknown; to?: unknown; name?: string; type?: FieldType }
        >;
        return Object.entries(changes).map(([key, change]) => {
          const field =
            key in FIELDS ? t(`assets.fields.${key as keyof typeof FIELDS}`) : (change.name ?? key);
          return 'to' in change
            ? t('assets.history.change', {
                field,
                from: show(key, change.from, change.type),
                to: show(key, change.to, change.type),
              })
            : t('assets.history.changed', { field });
        });
      }
      case 'asset.file_added':
      case 'asset.file_changed':
      case 'asset.file_deleted': {
        const kind = t(`files.kinds.${detail.kind as FileKind}`);
        const what = action.slice('asset.file_'.length) as 'added' | 'changed' | 'deleted';
        return [t(`files.history.${what}`, { kind, name: String(detail.file) })];
      }
      case 'asset.archived':
        return [t('assets.history.archived')];
      case 'asset.unarchived':
        return [t('assets.history.unarchived')];
      case 'asset.trashed':
        return [t('assets.history.trashed')];
      case 'asset.restored':
        return [t('assets.history.restored')];
      default:
        return [action];
    }
  };
}
