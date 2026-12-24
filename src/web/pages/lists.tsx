import { ArrowUp, Pencil, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
  type AssetStatus,
  type Category,
  categoryInputSchema,
  statusInputSchema,
} from '../../shared/schemas.ts';
import { CatalogProvider, useCatalog } from '../components/Catalog.tsx';
import { useHousehold } from '../components/Shell.tsx';
import {
  Badge,
  Button,
  CheckField,
  type Confirmation,
  ConfirmDialog,
  Dialog,
  Notice,
  Panel,
  SelectField,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { errorText, useForm } from '../lib/form.ts';
import { refresh } from '../lib/queries.ts';
import { Fields } from './fields.tsx';
import { Templates } from './templates.tsx';

export function ListsPage() {
  return (
    <CatalogProvider>
      <div className="grid gap-6">
        <Categories />
        <Statuses />
        <Fields />
        <Templates />
      </div>
    </CatalogProvider>
  );
}

/** What every list needs: where to save, and what to do after that. */
export function useLists(kind: 'categories' | 'statuses' | 'fields') {
  const { household, can } = useHousehold();
  const toast = useToast();
  const path = `/households/${household.id}/${kind}`;
  const reload = () => refresh(['household', household.id]);
  return {
    editable: can('assets.write'),
    path,
    reload,
    moveUp: async (list: { id: string }[], index: number) => {
      const ids = list.map((item) => item.id);
      const [moved = ''] = ids.splice(index, 1);
      ids.splice(index - 1, 0, moved);
      try {
        await api.put(`${path}/order`, { ids });
      } catch (error) {
        toast(errorText(error), 'danger');
      }
      await reload();
    },
  };
}

export function Row({
  name,
  note,
  indent = false,
  children,
  onEdit,
  onUp,
}: {
  name: string;
  note?: string;
  indent?: boolean;
  children?: ReactNode;
  onEdit?: (() => void) | undefined;
  /** Puts it one place higher. Null for the first one, and left out when there is no order. */
  onUp?: (() => void) | null | undefined;
}) {
  const { t } = useTranslation();
  return (
    <li className="relative flex min-h-12 items-center gap-3 py-1">
      <span className={`min-w-0 flex-1 wrap-anywhere ${indent ? 'pl-6' : 'font-semibold'}`}>
        {name}
        {note && <span className="block pb-1 text-sm font-normal text-muted">{note}</span>}
      </span>
      {children}
      {onUp !== undefined && (
        <button
          type="button"
          onClick={onUp ?? undefined}
          // Not "disabled", which would take the keyboard away from it on reaching the top.
          aria-disabled={onUp === null}
          aria-label={t('lists.moveUp', { name })}
          className="relative aria-disabled:cursor-default aria-disabled:opacity-30 z-10 grid size-11 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
        >
          <ArrowUp aria-hidden className="size-5" />
        </button>
      )}
      {onEdit && (
        // The button is stretched over the whole row, so anywhere on it can be tapped.
        <button
          type="button"
          onClick={onEdit}
          aria-label={t('lists.edit', { name })}
          className="cursor-pointer rounded-lg p-2 text-muted after:absolute after:inset-0"
        >
          <Pencil aria-hidden className="size-5" />
        </button>
      )}
    </li>
  );
}

function Categories() {
  const { t } = useTranslation();
  const { categories } = useCatalog();
  const { editable, path, reload } = useLists('categories');
  const toast = useToast();
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);

  const askDelete = (category: Category) => {
    setEditing(null);
    setConfirming({
      title: t('lists.deleteCategoryTitle', { name: category.name }),
      text: t('lists.deleteCategoryText'),
      action: t('app.delete'),
      danger: true,
      run: async () => {
        await api.delete(`${path}/${category.id}`);
        await reload();
        toast(t('lists.deleted', { name: category.name }));
      },
    });
  };
  const row = (category: Category) => (
    <Row
      key={category.id}
      name={category.name}
      indent={category.parentId !== null}
      onEdit={editable ? () => setEditing(category) : undefined}
    />
  );
  return (
    <Panel
      title={t('lists.categories')}
      intro={t('lists.categoriesIntro')}
      action={
        editable && (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('lists.addCategory')}
          </Button>
        )
      }
    >
      <ul className="divide-y divide-line">
        {categories
          .filter((c) => c.parentId === null)
          .flatMap((main) => [
            row(main),
            ...categories.filter((c) => c.parentId === main.id).map(row),
          ])}
      </ul>
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing && editing !== 'new'
            ? t('lists.edit', { name: editing.name })
            : t('lists.addCategory')
        }
      >
        {editing && (
          <CategoryForm
            category={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
            onDelete={askDelete}
          />
        )}
      </Dialog>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </Panel>
  );
}

function CategoryForm({
  category,
  onDone,
  onDelete,
}: {
  category: Category | null;
  onDone: () => void;
  onDelete: (category: Category) => void;
}) {
  const { t } = useTranslation();
  const { categories } = useCatalog();
  const { path, reload } = useLists('categories');
  const toast = useToast();
  const form = useForm({
    schema: categoryInputSchema,
    initial: { name: category?.name ?? '', parentId: category?.parentId ?? '' },
    prepare: (values) => ({ ...values, parentId: values.parentId || null }),
    onSubmit: async (values) => {
      if (category) {
        await api.put(`${path}/${category.id}`, { ...values, version: category.version });
      } else {
        await api.post(path, values);
      }
      await reload();
      toast(category ? t('app.saved') : t('lists.added', { name: values.name }));
      onDone();
    },
  });
  // A category with subcategories has to stay a main one.
  const isMain = category !== null && categories.some((c) => c.parentId === category.id);
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <TextField label={t('lists.name')} autoComplete="off" {...form.field('name')} />
      {!isMain && (
        <SelectField label={t('lists.categoryParent')} {...form.field('parentId')}>
          <option value="">{t('lists.categoryTop')}</option>
          {categories
            .filter((c) => c.parentId === null && c.id !== category?.id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </SelectField>
      )}
      <FormButtons
        busy={form.busy}
        action={category ? t('app.save') : t('lists.addCategory')}
        onDelete={category ? () => onDelete(category) : undefined}
      />
    </form>
  );
}

export function FormButtons({
  busy,
  action,
  onDelete,
}: {
  busy: boolean;
  action: string;
  onDelete?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap justify-end gap-3">
      {onDelete && (
        <Button look="danger" className="mr-auto" onClick={onDelete}>
          {t('app.delete')}
        </Button>
      )}
      <Button type="submit" busy={busy}>
        {action}
      </Button>
    </div>
  );
}

function Statuses() {
  const { t } = useTranslation();
  const { statuses } = useCatalog();
  const { editable, moveUp } = useLists('statuses');
  const [editing, setEditing] = useState<AssetStatus | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AssetStatus | null>(null);
  return (
    <Panel
      title={t('lists.statuses')}
      intro={t('lists.statusesIntro')}
      action={
        editable && (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('lists.addStatus')}
          </Button>
        )
      }
    >
      <ul className="divide-y divide-line">
        {statuses.map((status, index) => (
          <Row
            key={status.id}
            name={status.name}
            onEdit={editable ? () => setEditing(status) : undefined}
            onUp={editable ? (index > 0 ? () => moveUp(statuses, index) : null) : undefined}
          >
            {status.isGone && <Badge>{t('lists.gone')}</Badge>}
          </Row>
        ))}
      </ul>
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing && editing !== 'new'
            ? t('lists.edit', { name: editing.name })
            : t('lists.addStatus')
        }
      >
        {editing && (
          <StatusForm
            status={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
            onDelete={(status) => {
              setEditing(null);
              setDeleting(status);
            }}
          />
        )}
      </Dialog>
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting ? t('lists.deleteStatusTitle', { name: deleting.name }) : ''}
        text={t('lists.deleteStatusText')}
      >
        {deleting && <DeleteStatus status={deleting} onDone={() => setDeleting(null)} />}
      </Dialog>
    </Panel>
  );
}

function StatusForm({
  status,
  onDone,
  onDelete,
}: {
  status: AssetStatus | null;
  onDone: () => void;
  onDelete: (status: AssetStatus) => void;
}) {
  const { t } = useTranslation();
  const { statuses } = useCatalog();
  const { path, reload } = useLists('statuses');
  const toast = useToast();
  const form = useForm({
    schema: statusInputSchema,
    initial: { name: status?.name ?? '', isGone: status?.isGone ?? false },
    onSubmit: async (values) => {
      if (status) {
        await api.put(`${path}/${status.id}`, { ...values, version: status.version });
      } else {
        await api.post(path, values);
      }
      await reload();
      toast(status ? t('app.saved') : t('lists.added', { name: values.name }));
      onDone();
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <TextField label={t('lists.name')} autoComplete="off" {...form.field('name')} />
      <CheckField
        label={t('lists.isGone')}
        help={t('lists.isGoneHelp')}
        checked={form.values.isGone}
        onChange={(isGone) => form.set({ isGone })}
      />
      <FormButtons
        busy={form.busy}
        action={status ? t('app.save') : t('lists.addStatus')}
        onDelete={status && statuses.length > 1 ? () => onDelete(status) : undefined}
      />
    </form>
  );
}

function DeleteStatus({ status, onDone }: { status: AssetStatus; onDone: () => void }) {
  const { t } = useTranslation();
  const { statuses } = useCatalog();
  const { path, reload } = useLists('statuses');
  const toast = useToast();
  const others = statuses.filter((s) => s.id !== status.id);
  const form = useForm({
    initial: { replaceWith: others.find((s) => s.isGone === status.isGone)?.id ?? others[0]?.id },
    schema: z.object({ replaceWith: z.string().min(1) }),
    onSubmit: async ({ replaceWith }) => {
      await api.delete(`${path}/${status.id}?replaceWith=${replaceWith}`);
      await reload();
      toast(t('lists.deleted', { name: status.name }));
      onDone();
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <SelectField label={t('lists.replaceWith')} {...form.field('replaceWith')}>
        {others.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </SelectField>
      <Button type="submit" look="danger" busy={form.busy} className="justify-self-end">
        {t('app.delete')}
      </Button>
    </form>
  );
}
