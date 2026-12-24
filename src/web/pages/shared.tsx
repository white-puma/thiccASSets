import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { ChevronLeft, Package } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SharedAsset, SharedPage, SharedSummary } from '../../shared/schemas.ts';
import { useSettled } from '../components/AssetChooser.tsx';
import { Documents, Photos, Thumb } from '../components/Files.tsx';
import { SearchField } from '../components/SearchField.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Button,
  buttonClass,
  Facts,
  LoadFailed,
  Loading,
  Panel,
  SelectField,
} from '../components/ui.tsx';
import { ApiError, api } from '../lib/api.ts';
import { ASSETS_PER_PAGE, queries } from '../lib/queries.ts';

/** The whole home page of a guest: what is shared with them, and a way to find something in it. */
export function SharedWithMe() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const [text, setText] = useState('');
  const [locationId, setLocationId] = useState('');
  const q = useSettled(text.trim(), 250);
  const list = useInfiniteQuery({
    queryKey: ['household', household.id, 'shared', 'list', q, locationId],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ q, offset: String(pageParam) });
      if (locationId) query.set('locationId', locationId);
      return api.get<SharedPage>(`/households/${household.id}/shared?${query}`);
    },
    initialPageParam: 0,
    getNextPageParam: (page, _pages, offset) =>
      offset + page.assets.length < page.total && page.assets.length > 0
        ? offset + ASSETS_PER_PAGE
        : null,
    placeholderData: keepPreviousData,
  });
  const locations = list.data?.pages[0]?.locations;
  const paths = useMemo(() => pathsOf(locations ?? []), [locations]);
  if (list.isPending) return <Loading />;
  if (list.error) return <LoadFailed error={list.error} retry={list.refetch} />;
  const assets = list.data.pages.flatMap((page) => page.assets);
  const total = list.data.pages.at(-1)?.total ?? 0;
  if (total === 0 && !q && !locationId && paths.length === 0) {
    return <Panel title={household.name} intro={t('home.guest')} />;
  }
  return (
    <Panel title={household.name}>
      <div className="grid gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <SearchField plain value={text} onChange={setText} onSubmit={() => {}} />
          {paths.length > 1 && (
            <div className="w-full sm:w-64">
              <SelectField
                id="shared-location"
                label={t('sharing.locationIn')}
                value={locationId}
                onChange={(event) => setLocationId(event.target.value)}
              >
                <option value="">{t('sharing.everywhere')}</option>
                {paths.map(({ id, path }) => (
                  <option key={id} value={id}>
                    {path}
                  </option>
                ))}
              </SelectField>
            </div>
          )}
        </div>
        <p role="status" className="font-semibold">
          {total > 0 ? t('assets.total', { count: total }) : t('sharing.emptyMatch')}
        </p>
        <ul className="-my-3 divide-y divide-line">
          {assets.map((asset) => (
            <Row key={asset.id} asset={asset} />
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
    </Panel>
  );
}

/** Every location with its full name, in the order of a tree. */
function pathsOf(locations: SharedPage['locations']): { id: string; path: string }[] {
  const inside = Map.groupBy(locations, (location) => location.parentId);
  const walk = (parentId: string | null, above: string): { id: string; path: string }[] =>
    (inside.get(parentId) ?? []).flatMap(({ id, name }) => {
      const path = above ? `${above} › ${name}` : name;
      return [{ id, path }, ...walk(id, path)];
    });
  return walk(null, '');
}

const quantityOf = (asset: SharedSummary) =>
  asset.places.reduce((sum, place) => sum + place.quantity, 0);

function Row({ asset }: { asset: SharedSummary }) {
  const { t } = useTranslation();
  const make = [asset.brand, asset.model].filter(Boolean).join(' ');
  const [place, ...more] = asset.places;
  const where =
    more.length > 0 ? t('assets.places', { count: asset.places.length }) : place?.location;
  return (
    <li className="relative -mx-2 flex items-center gap-3 px-2 py-3 hover:bg-sunken">
      <Thumb fileId={asset.photoId}>
        <Package aria-hidden className="size-6" />
      </Thumb>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <Link
          to="/shared/$assetId"
          params={{ assetId: asset.id }}
          className="font-semibold wrap-anywhere after:absolute after:inset-0"
        >
          {asset.name}
        </Link>
        <span className="text-sm text-muted wrap-anywhere">
          {[make, where].filter(Boolean).join(' · ')}
        </span>
      </div>
      {asset.tracking === 'quantity' && (
        <span className="shrink-0 font-semibold">
          {t('assets.quantityOf', { count: quantityOf(asset), unit: asset.unit }).trim()}
        </span>
      )}
    </li>
  );
}

const route = getRouteApi('/inside/shared/$assetId');

export function SharedAssetPage() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { assetId } = route.useParams();
  const asset = useQuery(queries.shared(household.id, assetId));
  if (asset.isPending) return <Loading />;
  if (asset.error instanceof ApiError && asset.error.code === 'not_found') {
    return (
      <>
        <PageTitle title={t('sharing.gone')} />
        <Link to="/" className={buttonClass()}>
          {t('sharing.back')}
        </Link>
      </>
    );
  }
  if (asset.error) return <LoadFailed error={asset.error} retry={asset.refetch} />;
  return <SharedView asset={asset.data} />;
}

function SharedView({ asset }: { asset: SharedAsset }) {
  const { t } = useTranslation();
  const counted = asset.tracking === 'quantity';
  const known = asset.places.filter((place) => place.location !== null);
  return (
    <>
      <Link
        to="/"
        className="mb-2 inline-flex min-h-11 items-center gap-1 text-brand-ink underline"
      >
        <ChevronLeft aria-hidden className="size-4" />
        {t('sharing.back')}
      </Link>
      <PageTitle title={asset.name} />
      <div className="grid gap-6">
        <Photos asset={asset} editable={false} />
        {(known.length > 0 || counted) && (
          <Panel title={t('assets.sections.where')}>
            <ul className="divide-y divide-line">
              {asset.places.map((place, index) => (
                <li
                  // Several can be somewhere that is not shared, and look the same.
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes its order
                  key={index}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-semibold">{place.location ?? t('sharing.elsewhere')}</p>
                    {place.spot && <p className="text-muted">{place.spot}</p>}
                  </div>
                  {counted && (
                    <span className="shrink-0 font-semibold">
                      {t('assets.quantityOf', { count: place.quantity, unit: asset.unit }).trim()}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {(asset.category || asset.brand || asset.model || asset.condition) && (
          <Panel title={t('assets.sections.details')}>
            <Facts
              facts={[
                [t('assets.fields.categoryId'), asset.category],
                [t('assets.fields.brand'), asset.brand],
                [t('assets.fields.model'), asset.model],
                [
                  t('assets.fields.condition'),
                  asset.condition && t(`assets.conditions.${asset.condition}`),
                ],
              ]}
            />
          </Panel>
        )}
        {asset.description && (
          <Panel title={t('assets.fields.description')}>
            <p className="max-w-prose whitespace-pre-line wrap-anywhere">{asset.description}</p>
          </Panel>
        )}
        <Documents asset={asset} editable={false} />
      </div>
    </>
  );
}
