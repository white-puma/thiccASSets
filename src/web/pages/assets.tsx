import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { EllipsisVertical, Plus, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ASSET_SORTS, ASSET_VIEWS, assetFiltersSchema, NONE } from '../../shared/schemas.ts';
import { AssetList } from '../components/AssetList.tsx';
import { useCatalog } from '../components/Catalog.tsx';
import { CategorySelect, PersonSelect, StatusSelect } from '../components/choices.tsx';
import { ExportDialog, type ExportSource } from '../components/ExportDialog.tsx';
import { LocationPicker } from '../components/LocationPicker.tsx';
import { OwnFieldFilter } from '../components/OwnFields.tsx';
import { SearchField } from '../components/SearchField.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Button,
  buttonClass,
  CheckField,
  type Confirmation,
  ConfirmDialog,
  Menu,
  Panel,
  SelectField,
  useToast,
} from '../components/ui.tsx';
import { Views } from '../components/Views.tsx';
import { api } from '../lib/api.ts';
import { useTyped } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';

/** The filters live in the address, so going back or sending a link keeps them. */
export const assetSearchSchema = z.object({
  // A search for "42" arrives here as a number.
  q: z.coerce.string().max(200).optional().catch(undefined),
  view: z.enum(ASSET_VIEWS).optional().catch(undefined),
  locationId: z.string().optional().catch(undefined),
  inside: z.boolean().optional().catch(undefined),
  categoryId: z.string().optional().catch(undefined),
  statusId: z.string().optional().catch(undefined),
  ownerId: z.string().optional().catch(undefined),
  tag: z.coerce.string().optional().catch(undefined),
  fieldId: z.string().optional().catch(undefined),
  fieldIs: z.coerce.string().max(200).optional().catch(undefined),
  fieldFrom: z.coerce.string().max(20).optional().catch(undefined),
  fieldTo: z.coerce.string().max(20).optional().catch(undefined),
  low: z.boolean().optional().catch(undefined),
  isPrivate: z.boolean().optional().catch(undefined),
  sort: assetFiltersSchema.shape.sort.catch(undefined),
});
type Filters = z.infer<typeof assetSearchSchema>;
/** These say more about another filter, so they do not count as one themselves. */
const DETAILS = new Set(['inside', 'fieldIs', 'fieldFrom', 'fieldTo']);

const route = getRouteApi('/inside/catalog/assets');

export function AssetsPage() {
  const { t } = useTranslation();
  const { can } = useHousehold();
  const filters = route.useSearch();
  const navigate = route.useNavigate();
  const change = (next: Partial<Filters>) =>
    navigate({ search: (old) => ({ ...old, ...next }), replace: true });
  const { q, sort, view, ...narrowing } = filters;
  const count = Object.entries(narrowing).filter(
    ([key, value]) => value !== undefined && !DETAILS.has(key),
  ).length;
  const filtered = Boolean(q) || count > 0;
  const [open, setOpen] = useState(count > 0);
  const inTrash = view === 'trash';
  const [exporting, setExporting] = useState<ExportSource | null>(null);
  const goImport = () => navigate({ to: '/assets/import' });

  return (
    <>
      <PageTitle title={t('assets.title')}>
        <div className="flex gap-2">
          {can('assets.write') && (
            <Link to="/assets/new" className={buttonClass()}>
              <Plus aria-hidden className="size-5" />
              {t('assets.add')}
            </Link>
          )}
          <Menu
            label={t('app.moreActions')}
            className={buttonClass('secondary', 'px-3')}
            items={[
              { label: t('insurance.title'), run: () => navigate({ to: '/assets/insurance' }) },
              { label: t('copies.menu'), run: () => navigate({ to: '/assets/copies' }) },
              ...(can('assets.write') ? [{ label: t('sheets.import'), run: goImport }] : []),
              { label: t('sheets.export'), run: () => setExporting({ filters }) },
            ]}
          >
            <EllipsisVertical aria-hidden className="size-5" />
          </Menu>
        </div>
      </PageTitle>
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-3">
          <SearchBox value={q ?? ''} onChange={(text) => change({ q: text || undefined })} />
          <Button look="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
            <SlidersHorizontal aria-hidden className="size-4" />
            {count > 0 ? t('assets.filtersOn', { count }) : t('assets.filters')}
          </Button>
        </div>
        <Views filters={filters} />
        {open && <FilterPanel filters={filters} change={change} active={count > 0} />}
        <Panel>
          <AssetList
            key={view}
            filters={filters}
            action={inTrash && can('trash.empty') && <EmptyTrash />}
            empty={
              <div className="grid justify-items-start gap-1">
                <h2 className="text-lg font-bold">
                  {inTrash && !filtered
                    ? t('assets.emptyTrash')
                    : filtered || (view && view !== 'current')
                      ? t('assets.noMatch')
                      : t('assets.empty')}
                </h2>
                {!inTrash && (
                  <p className="text-muted">
                    {filtered ? t('assets.noMatchText') : !view && t('assets.emptyText')}
                  </p>
                )}
                {!filtered && !view && can('assets.write') && (
                  <Button look="secondary" className="mt-3" onClick={goImport}>
                    {t('sheets.import')}
                  </Button>
                )}
              </div>
            }
          />
        </Panel>
      </div>
      <ExportDialog source={exporting} onClose={() => setExporting(null)} />
    </>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const typed = useTyped(value, onChange);
  return <SearchField value={typed.text} onSubmit={typed.send} onChange={typed.type} />;
}

function FilterPanel({
  filters,
  change,
  active,
}: {
  filters: Filters;
  change: (next: Partial<Filters>) => void;
  active: boolean;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { fields } = useCatalog();
  const tags = useQuery(queries.tags(household.id));
  const none = <option value={NONE}>{t('app.none')}</option>;
  const location = filters.locationId;
  return (
    <Panel>
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid">
          <LocationPicker
            id="filter-location"
            label={t('assets.fields.location')}
            none={t('app.any')}
            value={location && location !== NONE ? location : null}
            onChange={(id) => change({ locationId: id ?? undefined, inside: undefined })}
          />
          {location && location !== NONE ? (
            <CheckField
              label={t('assets.inside')}
              checked={filters.inside !== false}
              onChange={(inside) => change({ inside: inside ? undefined : false })}
            />
          ) : (
            <CheckField
              label={t('locations.none')}
              checked={location === NONE}
              onChange={(on) => change({ locationId: on ? NONE : undefined })}
            />
          )}
        </div>
        <CategorySelect
          id="filter-category"
          none={t('app.any')}
          extra={none}
          value={filters.categoryId ?? null}
          onChange={(id) => change({ categoryId: id ?? undefined })}
        />
        <StatusSelect
          id="filter-status"
          none={t('app.any')}
          value={filters.statusId ?? null}
          onChange={(id) => change({ statusId: id ?? undefined })}
        />
        <PersonSelect
          id="filter-owner"
          label={t('assets.fields.ownerId')}
          none={t('app.any')}
          extra={none}
          value={filters.ownerId ?? null}
          onChange={(id) => change({ ownerId: id ?? undefined })}
        />
        <SelectField
          id="filter-tag"
          label={t('assets.fields.tags')}
          value={filters.tag ?? ''}
          onChange={(event) => change({ tag: event.target.value || undefined })}
        >
          <option value="">{t('app.any')}</option>
          {tags.data?.map((tag) => (
            <option key={tag.id} value={tag.name}>
              {tag.name}
            </option>
          ))}
        </SelectField>
        <OwnFieldFilter filters={filters} change={change} />
        <SelectField
          id="filter-view"
          label={t('assets.view')}
          value={filters.view ?? 'current'}
          onChange={(event) => {
            const view = event.target.value as Filters['view'];
            change({ view: view === 'current' ? undefined : view });
          }}
        >
          {ASSET_VIEWS.map((view) => (
            <option key={view} value={view}>
              {t(`assets.views.${view}`)}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="filter-sort"
          label={t('assets.sort')}
          value={filters.sort ?? 'name'}
          onChange={(event) => {
            const sort = event.target.value as Filters['sort'];
            change({ sort: sort === 'name' ? undefined : sort });
          }}
        >
          {ASSET_SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`assets.sorts.${sort}`)}
            </option>
          ))}
          {fields.map(({ id, name }) => (
            <option key={id} value={`field:${id}`}>
              {name}
            </option>
          ))}
        </SelectField>
        <div className="grid">
          <CheckField
            label={t('assets.lowOnly')}
            checked={filters.low === true}
            onChange={(on) => change({ low: on || undefined })}
          />
          <CheckField
            label={t('privacy.filter')}
            checked={filters.isPrivate === true}
            onChange={(on) => change({ isPrivate: on || undefined })}
          />
        </div>
      </div>
      {active && (
        <Button
          look="quiet"
          className="mt-2 -ml-4"
          onClick={() =>
            change({
              locationId: undefined,
              inside: undefined,
              categoryId: undefined,
              statusId: undefined,
              ownerId: undefined,
              tag: undefined,
              fieldId: undefined,
              fieldIs: undefined,
              fieldFrom: undefined,
              fieldTo: undefined,
              low: undefined,
              isPrivate: undefined,
            })
          }
        >
          {t('assets.clear')}
        </Button>
      )}
    </Panel>
  );
}

function EmptyTrash() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  return (
    <>
      <Button
        look="danger"
        onClick={() =>
          setConfirming({
            title: t('assets.emptyTrashTitle'),
            text: t('assets.emptyTrashText'),
            action: t('assets.emptyTheTrash'),
            danger: true,
            run: async () => {
              await api.delete(`/households/${household.id}/trash`);
              await refresh(['household', household.id]);
              toast(t('assets.trashEmptied'));
            },
          })
        }
      >
        {t('assets.emptyTheTrash')}
      </Button>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}
