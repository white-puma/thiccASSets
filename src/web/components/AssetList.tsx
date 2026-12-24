import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Lock, Package } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssetFilters, AssetSummary, BulkChange } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { errorText } from '../lib/form.ts';
import { ASSETS_PER_PAGE, type AssetPage, assetsPath, queries, refresh } from '../lib/queries.ts';
import { useCatalog } from './Catalog.tsx';
import { CategorySelect, PersonSelect, StatusSelect } from './choices.tsx';
import { ExportDialog, type ExportSource } from './ExportDialog.tsx';
import { Thumb } from './Files.tsx';
import { LocationPicker } from './LocationPicker.tsx';
import { useHousehold } from './Shell.tsx';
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
  SelectField,
  useToast,
} from './ui.tsx';

export const quantityOf = (asset: Pick<AssetSummary, 'stock'>) =>
  asset.stock.reduce((sum, place) => sum + place.quantity, 0);

export const isLow = (asset: AssetSummary) =>
  asset.tracking === 'quantity' &&
  asset.minQuantity !== null &&
  quantityOf(asset) <= asset.minQuantity;

/** Whether one item is somewhere else than where it belongs. */
export const isAway = (asset: AssetSummary) =>
  asset.tracking === 'single' &&
  asset.homeLocationId !== null &&
  asset.stock[0]?.locationId !== asset.homeLocationId;

export function PrivateBadge() {
  const { t } = useTranslation();
  return (
    <Badge>
      <Lock aria-hidden className="mr-1 inline size-3.5 align-[-0.1em]" />
      {t('privacy.badge')}
    </Badge>
  );
}

/** Assets that match the filters, with a way to change many of them at once. */
export function AssetList({
  filters,
  empty,
  action,
  policyId,
}: {
  filters: AssetFilters;
  empty: ReactNode;
  /** The insurance policy that these can be taken off. */
  policyId?: string | undefined;
  /** Shown above the list, unless it is empty. */
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const [selected, setSelected] = useState<ReadonlyMap<string, AssetSummary> | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['household', household.id, 'assets', 'list', filters],
    queryFn: ({ pageParam }) => api.get<AssetPage>(assetsPath(household.id, filters, pageParam)),
    initialPageParam: 0,
    getNextPageParam: (page, _pages, offset) =>
      offset + page.assets.length < page.total && page.assets.length > 0
        ? offset + ASSETS_PER_PAGE
        : null,
    // The old results stay on screen while somebody is still typing.
    placeholderData: keepPreviousData,
  });
  if (list.isPending) return <Loading />;
  if (list.error) return <LoadFailed error={list.error} retry={list.refetch} />;
  const assets = list.data.pages.flatMap((page) => page.assets);
  const total = list.data.pages.at(-1)?.total ?? 0;
  if (assets.length === 0) return empty;

  const toggle = (asset: AssetSummary) =>
    setSelected((old) => {
      const next = new Map(old);
      if (!next.delete(asset.id)) next.set(asset.id, asset);
      return next;
    });
  return (
    <div className="grid gap-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <p role="status" className="font-semibold">
          {t('assets.total', { count: total })}
        </p>
        <div className="flex flex-wrap gap-2">
          {action}
          {can('assets.write') && (
            <Button look="quiet" onClick={() => setSelected(selected ? null : new Map())}>
              {selected ? t('assets.selectDone') : t('assets.select')}
            </Button>
          )}
        </div>
      </div>
      {selected && (
        <BulkBar
          selected={[...selected.values()]}
          filters={filters}
          policyId={policyId}
          onSelectAll={() => setSelected(new Map(assets.map((a) => [a.id, a])))}
          onDone={() => setSelected(new Map())}
        />
      )}
      <ul className="divide-y divide-line">
        {assets.map((asset) => (
          <AssetRow
            key={asset.id}
            asset={asset}
            {...(selected && {
              selected: selected.has(asset.id),
              onToggle: () => toggle(asset),
            })}
          />
        ))}
      </ul>
      {list.hasNextPage && (
        <Button
          look="secondary"
          className="justify-self-start"
          busy={list.isFetchingNextPage}
          onClick={() => list.fetchNextPage()}
        >
          {t('assets.more')}
        </Button>
      )}
    </div>
  );
}

export function AssetRow({
  asset,
  selected,
  onToggle,
  action,
}: {
  asset: AssetSummary;
  selected?: boolean;
  onToggle?: () => void;
  /** Something to do with this one, at the end of the row. */
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  const { path, statuses } = useCatalog();
  const status = statuses.find((s) => s.id === asset.statusId);
  const make = [asset.brand, asset.model].filter(Boolean).join(' ');
  const [place, ...more] = asset.stock;
  const where =
    more.length > 0
      ? t('assets.places', { count: asset.stock.length })
      : path(place?.locationId ?? null);
  return (
    <li className="relative -mx-2 flex items-center gap-3 px-2 py-3 hover:bg-sunken">
      {onToggle && (
        <input
          type="checkbox"
          checked={selected ?? false}
          onChange={onToggle}
          aria-label={t('assets.selectOne', { name: asset.name })}
          // Stretched over the row, so that anywhere on it can be tapped.
          className="size-5 shrink-0 cursor-pointer accent-brand after:absolute after:inset-0"
        />
      )}
      <Thumb fileId={asset.photoId}>
        <Package aria-hidden className="size-6" />
      </Thumb>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {onToggle ? (
            <span className="font-semibold wrap-anywhere">{asset.name}</span>
          ) : (
            <Link
              to="/assets/$assetId"
              params={{ assetId: asset.id }}
              className="font-semibold wrap-anywhere after:absolute after:inset-0"
            >
              {asset.name}
            </Link>
          )}
          {isLow(asset) && <Badge tone="danger">{t('assets.low')}</Badge>}
          {asset.isPrivate && <PrivateBadge />}
          {asset.archived && <Badge>{t('assets.archived')}</Badge>}
          {status && status.id !== statuses[0]?.id && <Badge>{status.name}</Badge>}
        </span>
        <span className="text-sm text-muted wrap-anywhere">
          {[t('assets.number', { number: asset.number }), make, where].filter(Boolean).join(' · ')}
        </span>
      </div>
      {asset.tracking === 'quantity' && (
        <span className="shrink-0 font-semibold">
          {t('assets.quantityOf', { count: quantityOf(asset), unit: asset.unit }).trim()}
        </span>
      )}
      {action && <span className="relative shrink-0">{action}</span>}
    </li>
  );
}

// Changing many at once -------------------------------------------------------

type Kind = 'move' | 'status' | 'category' | 'owner' | 'insure';

function BulkBar({
  selected,
  filters,
  policyId,
  onSelectAll,
  onDone,
}: {
  selected: AssetSummary[];
  filters: AssetFilters;
  policyId: string | undefined;
  onSelectAll: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const [asking, setAsking] = useState<Kind | null>(null);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [exporting, setExporting] = useState<ExportSource | null>(null);
  const count = selected.length;
  const policies = useOpenPolicies();
  const view = filters.view ?? 'current';

  const apply = async (change: BulkChange) => {
    const ids = selected.map((a) => a.id);
    await api.post(`/households/${household.id}/assets/bulk`, { ids, change });
    await refresh(['household', household.id]);
    toast(t('assets.bulk.done', { count }));
    onDone();
  };
  const now = (change: BulkChange) =>
    apply(change).catch((error: unknown) => toast(errorText(error), 'danger'));

  // Whoever looks only at what is private can hardly want to hide it again.
  const privacy = filters.isPrivate ? 'show' : 'hide';
  const askPrivacy = () =>
    setConfirming({
      title: t(`assets.bulk.${privacy}Title`, { count }),
      text: t(`assets.bulk.${privacy}Text`),
      action: t(`assets.bulk.${privacy}`),
      run: () => apply({ action: 'privacy', isPrivate: privacy === 'hide' }),
    });

  const actions =
    view === 'trash'
      ? [{ label: t('assets.bulk.restore'), run: () => now({ action: 'restore' }) }]
      : [
          { label: t('assets.bulk.status'), run: () => setAsking('status') },
          { label: t('assets.bulk.category'), run: () => setAsking('category') },
          { label: t('assets.bulk.owner'), run: () => setAsking('owner') },
          ...(policyId
            ? [
                {
                  label: t('assets.bulk.uninsure'),
                  run: () => now({ action: 'insure', policyId, insured: false }),
                },
              ]
            : policies.length > 0
              ? [{ label: t('assets.bulk.insure'), run: () => setAsking('insure') }]
              : []),
          { label: t(`assets.bulk.${privacy}`), run: askPrivacy },
          view === 'archived'
            ? { label: t('assets.bulk.unarchive'), run: () => now({ action: 'unarchive' }) }
            : { label: t('assets.bulk.archive'), run: () => now({ action: 'archive' }) },
          {
            label: t('sheets.export'),
            run: () => setExporting({ filters, ids: new Set(selected.map((a) => a.id)) }),
          },
          {
            label: t('assets.bulk.trash'),
            run: () =>
              setConfirming({
                title: t('assets.bulk.trashTitle', { count }),
                text: t('assets.trashText'),
                action: t('assets.bulk.trash'),
                danger: true,
                run: () => apply({ action: 'trash' }),
              }),
          },
        ];
  return (
    <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-2 shadow-lg">
      <span role="status" className="px-2 font-semibold">
        {t('assets.selected', { count })}
      </span>
      <Button look="quiet" onClick={onSelectAll}>
        {t('assets.selectAll')}
      </Button>
      {count > 0 && (
        <div className="ml-auto flex gap-2">
          {view !== 'trash' && (
            <Button look="secondary" onClick={() => setAsking('move')}>
              {t('assets.bulk.move')}
            </Button>
          )}
          <Menu items={actions} className={buttonClass('secondary')}>
            {t('assets.bulk.change')}
          </Menu>
        </div>
      )}
      <Dialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={
          asking === 'move' || asking === null
            ? t('assets.bulk.moveTitle', { count })
            : t(`assets.bulk.${asking}`)
        }
      >
        {asking && (
          <BulkForm
            kind={asking}
            split={selected.some((a) => a.stock.length > 1)}
            apply={async (change) => {
              await apply(change);
              setAsking(null);
            }}
          />
        )}
      </Dialog>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
      <ExportDialog source={exporting} onClose={() => setExporting(null)} />
    </div>
  );
}

/** The insurance policies that cover only what somebody adds to them. */
function useOpenPolicies() {
  const { household } = useHousehold();
  const policies = useQuery(queries.policies(household.id));
  return policies.data?.filter((policy) => policy.covers === 'chosen') ?? [];
}

function BulkForm({
  kind,
  split,
  apply,
}: {
  kind: Kind;
  split: boolean;
  apply: (change: BulkChange) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { statuses } = useCatalog();
  const policies = useOpenPolicies();
  const [value, setValue] = useState<string | null>(() => {
    if (kind === 'status') return statuses[0]?.id ?? null;
    return kind === 'insure' ? (policies[0]?.id ?? null) : null;
  });
  const [makeHome, setMakeHome] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const change = (): BulkChange => {
    if (kind === 'move') return { action: 'move', to: value, makeHome };
    if (kind === 'status') return { action: 'status', statusId: value ?? '' };
    if (kind === 'category') return { action: 'category', categoryId: value };
    if (kind === 'insure') return { action: 'insure', policyId: value ?? '', insured: true };
    return { action: 'owner', ownerId: value };
  };
  const id = 'bulk-value';
  return (
    <form
      className="grid gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setFailure(null);
        try {
          await apply(change());
        } catch (error) {
          setFailure(errorText(error));
          setBusy(false);
        }
      }}
    >
      {failure && <Notice tone="danger">{failure}</Notice>}
      {kind === 'move' && (
        <>
          <LocationPicker
            id={id}
            label={t('assets.moveTo')}
            none={t('locations.none')}
            value={value}
            onChange={setValue}
          />
          <CheckField
            label={t('assets.makeHome')}
            help={t('assets.makeHomeHelp')}
            checked={makeHome}
            onChange={setMakeHome}
          />
          {split && <Notice>{t('assets.bulk.splitNote')}</Notice>}
        </>
      )}
      {kind === 'status' && <StatusSelect id={id} value={value} onChange={setValue} />}
      {kind === 'category' && (
        <CategorySelect id={id} none={t('app.none')} value={value} onChange={setValue} />
      )}
      {kind === 'owner' && (
        <PersonSelect
          id={id}
          label={t('assets.fields.ownerId')}
          none={t('app.none')}
          value={value}
          onChange={setValue}
        />
      )}
      {kind === 'insure' && (
        <SelectField
          id={id}
          label={t('insurance.details')}
          value={value ?? ''}
          onChange={(event) => setValue(event.target.value)}
        >
          {policies.map((policy) => (
            <option key={policy.id} value={policy.id}>
              {policy.name}
            </option>
          ))}
        </SelectField>
      )}
      <Button type="submit" busy={busy} className="justify-self-end">
        {kind === 'move' ? t('assets.bulk.move') : t('app.change')}
      </Button>
    </form>
  );
}
