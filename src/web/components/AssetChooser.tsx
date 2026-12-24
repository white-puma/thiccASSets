import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, Package, Plus } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssetFilters, AssetSummary } from '../../shared/schemas.ts';
import { errorText } from '../lib/form.ts';
import { queries } from '../lib/queries.ts';
import { useCatalog } from './Catalog.tsx';
import { Thumb } from './Files.tsx';
import { useHousehold } from './Shell.tsx';
import { Button, cx, Dialog, LoadFailed, Loading, TextField, useToast } from './ui.tsx';

/** What was typed, once somebody stops typing for a moment. */
export function useSettled<T>(value: T, wait: number): T {
  const [settled, setSettled] = useState(value);
  const text = JSON.stringify(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(JSON.parse(text)), wait);
    return () => clearTimeout(timer);
  }, [text, wait]);
  return settled;
}

interface ChooserProps {
  /** Leaves out this one, which cannot belong to itself. */
  without?: string;
  /** Which assets are in already: a list of them, or the filters that find them. */
  chosen: Pick<AssetSummary, 'id'>[] | AssetFilters;
  onToggle: (asset: AssetSummary, chosen: boolean) => Promise<unknown>;
  /** Shown above the search box. */
  children?: ReactNode;
}

/** A dialog to find assets in. Each one is added with a tap, and taken out with another. */
export function AssetChooser({
  open,
  onClose,
  title,
  ...props
}: ChooserProps & { open: boolean; onClose: () => void; title: string }) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <Choices {...props} onClose={onClose} />
    </Dialog>
  );
}

function Choices({
  without,
  chosen,
  onToggle,
  children,
  onClose,
}: ChooserProps & { onClose: () => void }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { path } = useCatalog();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const q = useSettled(text.trim(), 250);
  const found = useQuery({
    ...queries.someAssets(household.id, { q }),
    placeholderData: keepPreviousData,
  });
  const [listed, filters] = Array.isArray(chosen) ? [chosen, {}] : [null, chosen];
  // The first few of these that match include every one of them that is shown.
  const filtered = useQuery({
    ...queries.someAssets(household.id, { ...filters, q }),
    enabled: !listed,
    placeholderData: keepPreviousData,
  });
  const isChosen = ({ id }: AssetSummary) =>
    (listed ?? filtered.data?.assets ?? []).some((asset) => asset.id === id);
  const assets = found.data?.assets.filter((asset) => asset.id !== without) ?? [];
  const toggle = async (asset: AssetSummary) => {
    if (busy) return;
    setBusy(asset.id);
    try {
      await onToggle(asset, !isChosen(asset));
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    setBusy(null);
  };
  return (
    <div className="grid gap-4">
      {children}
      <TextField
        id="asset-search"
        type="search"
        autoComplete="off"
        label={t('choose.search')}
        help={t('choose.help')}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {found.isPending && <Loading />}
      {found.error && <LoadFailed error={found.error} retry={found.refetch} />}
      <ul className="-mx-2">
        {assets.map((asset) => {
          const isIn = isChosen(asset);
          const where = asset.stock.length === 1 ? path(asset.stock[0]?.locationId ?? null) : null;
          return (
            <li key={asset.id}>
              <button
                type="button"
                aria-pressed={isIn}
                aria-disabled={busy !== null}
                onClick={() => toggle(asset)}
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-sunken aria-pressed:bg-brand-soft aria-pressed:text-brand-ink"
              >
                <Thumb fileId={asset.photoId}>
                  <Package aria-hidden className="size-6" />
                </Thumb>
                <span className="grid min-w-0 flex-1">
                  <span className="font-semibold wrap-anywhere">{asset.name}</span>
                  <span className={cx('text-sm wrap-anywhere', !isIn && 'text-muted')}>
                    {[
                      t('assets.number', { number: asset.number }),
                      [asset.brand, asset.model].filter(Boolean).join(' '),
                      where,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {isIn ? (
                  <Check aria-hidden className="size-5 shrink-0" />
                ) : (
                  <Plus aria-hidden className="size-5 shrink-0 text-muted" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <p role="status" className="text-muted">
        {found.data && assets.length === 0 && t('choose.none')}
        {found.data &&
          found.data.total > found.data.assets.length &&
          t('choose.more', { count: found.data.assets.length })}
      </p>
      <Button look="secondary" className="justify-self-end" onClick={onClose}>
        {t('choose.done')}
      </Button>
    </div>
  );
}
