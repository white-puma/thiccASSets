import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Bookmark, Pencil } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type AssetFilters, type SavedView, savedViewInputSchema } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { errorText, useForm } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';
import { useHousehold } from './Shell.tsx';
import { Button, CheckField, Dialog, Notice, SelectField, TextField, useToast } from './ui.tsx';

const USUAL: AssetFilters = { q: '', view: 'current', inside: true, sort: 'name' };

/** Without what is the same as choosing nothing, so that equal views look equal. */
function tidy(filters: AssetFilters): AssetFilters {
  const chosen = Object.entries(filters).filter(
    ([key, value]) =>
      value !== undefined &&
      value !== USUAL[key as keyof AssetFilters] &&
      (value !== false || key === 'inside'),
  );
  return Object.fromEntries(chosen.toSorted(([a], [b]) => a.localeCompare(b)));
}
const isSame = (a: AssetFilters, b: AssetFilters) =>
  JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));

/** The saved views as links, and a way to save what is on screen as another one. */
export function Views({ filters }: { filters: AssetFilters }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { data: views = [] } = useQuery(queries.views(household.id));
  const [editing, setEditing] = useState<SavedView | 'new' | null>(null);
  const current = views.find((view) => isSame(view.filters, filters));
  const canSave = !current && Object.keys(tidy(filters)).length > 0;
  return (
    <>
      {(views.length > 0 || canSave) && (
        <div className="flex flex-wrap items-center gap-2">
          {views.length > 0 && (
            <nav aria-label={t('views.title')}>
              <ul className="flex flex-wrap items-center gap-2">
                {views.map((view) => (
                  <li key={view.id} className="flex items-center">
                    <Link
                      to="/assets"
                      search={view.filters}
                      activeOptions={{ exact: true }}
                      title={view.editable ? undefined : t('views.by', { name: view.by })}
                      className="inline-flex min-h-11 items-center rounded-full border border-line bg-panel px-4 font-semibold wrap-anywhere hover:bg-sunken aria-[current=page]:border-brand aria-[current=page]:bg-brand-soft aria-[current=page]:text-brand-ink"
                    >
                      {view.name}
                    </Link>
                    {view === current && view.editable && (
                      <button
                        type="button"
                        aria-label={t('views.edit', { name: view.name })}
                        onClick={() => setEditing(view)}
                        className="grid size-11 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
                      >
                        <Pencil aria-hidden className="size-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {canSave && (
            <Button look="quiet" onClick={() => setEditing('new')}>
              <Bookmark aria-hidden className="size-4" />
              {t('views.save')}
            </Button>
          )}
        </div>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing && editing !== 'new'
            ? t('views.edit', { name: editing.name })
            : t('views.saveTitle')
        }
        {...(editing === 'new' && { text: t('views.saveText') })}
      >
        {editing && (
          <ViewForm
            view={editing === 'new' ? null : editing}
            others={views.filter((view) => view.editable)}
            filters={editing === 'new' ? tidy(filters) : editing.filters}
            onDone={() => setEditing(null)}
          />
        )}
      </Dialog>
    </>
  );
}

function ViewForm({
  view,
  others,
  filters,
  onDone,
}: {
  /** What to change. Without it, this saves the filters as a new one, or in place of another. */
  view: SavedView | null;
  others: SavedView[];
  filters: AssetFilters;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const toast = useToast();
  const [replaced, setReplaced] = useState(view);
  const [deleting, setDeleting] = useState(false);
  const path = `/households/${household.id}/views`;
  const done = async (message: string) => {
    await refresh(['household', household.id, 'views']);
    toast(message);
    onDone();
  };
  const form = useForm({
    schema: savedViewInputSchema,
    initial: { name: view?.name ?? '', shared: view?.shared ?? false, filters },
    onSubmit: async (values) => {
      if (replaced) {
        await api.put(`${path}/${replaced.id}`, { ...values, version: replaced.version });
      } else await api.post(path, values);
      await done(t('views.saved', { name: values.name }));
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      {!view && others.length > 0 && (
        <SelectField
          id="view-replaces"
          label={t('views.as')}
          value={replaced?.id ?? ''}
          onChange={({ target }) => {
            const other = others.find((item) => item.id === target.value) ?? null;
            setReplaced(other);
            form.set({ name: other?.name ?? '', shared: other?.shared ?? false });
          }}
        >
          <option value="">{t('views.asNew')}</option>
          {others.map(({ id, name }) => (
            <option key={id} value={id}>
              {t('views.asOther', { name })}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        autoComplete="off"
        label={t('views.name')}
        placeholder={t('views.namePlaceholder')}
        {...form.field('name')}
      />
      {can('assets.write') && (
        <CheckField
          label={t('views.shared')}
          help={t('views.sharedHelp')}
          checked={form.values.shared}
          onChange={(shared) => form.set({ shared })}
        />
      )}
      <div className="flex flex-wrap justify-between gap-3">
        {view ? (
          <Button
            look="danger"
            busy={deleting}
            onClick={async () => {
              setDeleting(true);
              try {
                await api.delete(`${path}/${view.id}`);
                await done(t('views.deleted', { name: view.name }));
              } catch (error) {
                toast(errorText(error), 'danger');
                setDeleting(false);
              }
            }}
          >
            {t('views.delete')}
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" busy={form.busy}>
          {t(view ? 'app.save' : 'views.save')}
        </Button>
      </div>
    </form>
  );
}
