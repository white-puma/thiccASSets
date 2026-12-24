import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Template } from '../../shared/schemas.ts';
import { useCatalog } from '../components/Catalog.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import { buttonClass, LoadFailed, Loading, Panel } from '../components/ui.tsx';
import { queries } from '../lib/queries.ts';
import { AssetForm } from './asset-form.tsx';

const newRoute = getRouteApi('/inside/catalog/templates/new');
const editRoute = getRouteApi('/inside/catalog/templates/$templateId');

/** The part of the lists page that is about templates. */
export function Templates() {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const { categories } = useCatalog();
  const templates = useQuery(queries.templates(household.id));
  const editable = can('assets.write');
  return (
    <Panel
      title={t('templates.title')}
      intro={t('templates.intro')}
      action={
        editable && (
          <Link to="/templates/new" className={buttonClass()}>
            <Plus aria-hidden className="size-5" />
            {t('templates.add')}
          </Link>
        )
      }
    >
      {templates.isPending && <Loading />}
      {templates.error && <LoadFailed error={templates.error} retry={templates.refetch} />}
      {templates.data?.length === 0 && <p className="text-muted">{t('templates.empty')}</p>}
      <ul className="divide-y divide-line">
        {templates.data?.map(({ id, name, categoryId }) => (
          <li key={id} className="flex min-h-12 flex-wrap items-center gap-x-3 py-1">
            {editable ? (
              <Link
                to="/templates/$templateId"
                params={{ templateId: id }}
                className="inline-flex min-h-11 items-center font-semibold text-brand-ink underline wrap-anywhere"
              >
                {name}
              </Link>
            ) : (
              <span className="font-semibold wrap-anywhere">{name}</span>
            )}
            <span className="text-sm text-muted">
              {categories.find((c) => c.id === categoryId)?.name}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function NewTemplatePage() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { from } = newRoute.useSearch();
  const source = useQuery({ ...queries.asset(household.id, from ?? ''), enabled: Boolean(from) });
  if (from && source.isPending) return <Loading />;
  if (source.error) return <LoadFailed error={source.error} retry={source.refetch} />;
  return (
    <>
      <PageTitle title={t('templates.add')} />
      <AssetForm kind="template" source={source.data ?? null} />
    </>
  );
}

export function EditTemplatePage() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { templateId } = editRoute.useParams();
  const templates = useQuery(queries.templates(household.id));
  // Kept as it was when the form opened, like an asset that is edited.
  const [opened, setOpened] = useState<Template | null>(null);
  const found = templates.data?.find((template) => template.id === templateId);
  if (!opened && found && !templates.isFetching) setOpened(found);
  if (!opened) {
    if (templates.error) return <LoadFailed error={templates.error} retry={templates.refetch} />;
    if (templates.isFetching || found) return <Loading />;
    return <PageTitle title={t('templates.notFound')} />;
  }
  return (
    <>
      <PageTitle title={t('lists.edit', { name: opened.name })} />
      <AssetForm kind="template" editing={opened} source={opened} />
    </>
  );
}
