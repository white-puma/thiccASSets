import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type CustomField,
  createFieldSchema,
  FIELD_TYPES,
  type FieldType,
  updateFieldSchema,
} from '../../shared/schemas.ts';
import { useCatalog } from '../components/Catalog.tsx';
import {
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
import { useForm } from '../lib/form.ts';
import { FormButtons, Row, useLists } from './lists.tsx';

/** The details a household adds to its assets. */
export function Fields() {
  const { t } = useTranslation();
  const { fields, categories } = useCatalog();
  const { editable, path, reload, moveUp } = useLists('fields');
  const toast = useToast();
  const [editing, setEditing] = useState<CustomField | 'new' | null>(null);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);

  const askDelete = (field: CustomField) => {
    setEditing(null);
    setConfirming({
      title: t('lists.deleteCategoryTitle', { name: field.name }),
      text: t('fields.deleteText', { count: field.assetCount }),
      action: t('app.delete'),
      danger: true,
      run: async () => {
        await api.delete(`${path}/${field.id}`);
        await reload();
        toast(t('lists.deleted', { name: field.name }));
      },
    });
  };
  const describe = ({ type, unit, categoryIds }: CustomField) => {
    const names = categories.filter((c) => categoryIds?.includes(c.id)).map((c) => c.name);
    const where =
      categoryIds === null ? null : names.length > 0 ? names.join(', ') : t('fields.nowhere');
    const kind = t(`fields.types.${type}`);
    return [unit ? `${kind} (${unit})` : kind, where].filter(Boolean).join(' · ');
  };
  return (
    <Panel
      title={t('fields.title')}
      intro={t('fields.intro')}
      action={
        editable && (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('fields.add')}
          </Button>
        )
      }
    >
      {fields.length === 0 && <p className="text-muted">{t('fields.empty')}</p>}
      <ul className="divide-y divide-line">
        {fields.map((field, index) => (
          <Row
            key={field.id}
            name={field.name}
            note={describe(field)}
            onEdit={editable ? () => setEditing(field) : undefined}
            onUp={editable ? (index > 0 ? () => moveUp(fields, index) : null) : undefined}
          />
        ))}
      </ul>
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing && editing !== 'new' ? t('lists.edit', { name: editing.name }) : t('fields.add')
        }
      >
        {editing && (
          <FieldForm
            editing={editing === 'new' ? null : editing}
            onDone={() => setEditing(null)}
            onDelete={askDelete}
          />
        )}
      </Dialog>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </Panel>
  );
}

function FieldForm({
  editing,
  onDone,
  onDelete,
}: {
  editing: CustomField | null;
  onDone: () => void;
  onDelete: (field: CustomField) => void;
}) {
  const { t } = useTranslation();
  const { categories } = useCatalog();
  const { path, reload } = useLists('fields');
  const toast = useToast();
  const [everywhere, setEverywhere] = useState(!editing || editing.categoryIds === null);
  const form = useForm({
    schema: editing ? updateFieldSchema : createFieldSchema,
    initial: {
      name: editing?.name ?? '',
      type: (editing?.type ?? 'text') as FieldType,
      unit: editing?.unit ?? '',
      choices: (editing?.choices ?? []) as Choice[],
      categoryIds: editing?.categoryIds ?? [],
    },
    prepare: (values) => ({
      ...values,
      version: editing?.version,
      // An empty box at the end is only waiting for the next choice.
      choices:
        values.type === 'choice' ? values.choices.filter((choice) => choice.name.trim()) : [],
      categoryIds: everywhere ? null : values.categoryIds,
    }),
    onSubmit: async (values) => {
      if (editing) await api.put(`${path}/${editing.id}`, values);
      else await api.post(path, values);
      await reload();
      toast(editing ? t('app.saved') : t('lists.added', { name: values.name }));
      onDone();
    },
  });
  const { values, set } = form;
  const radio = (label: string, checked: boolean, onChange: () => void) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input
        type="radio"
        name="everywhere"
        checked={checked}
        onChange={onChange}
        className="size-5 accent-brand"
      />
      {label}
    </label>
  );
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <TextField
        label={t('lists.name')}
        placeholder={t('fields.namePlaceholder')}
        autoComplete="off"
        {...form.field('name')}
      />
      <SelectField
        label={t('fields.type')}
        help={editing ? t('fields.typeFixed') : undefined}
        disabled={editing !== null}
        {...form.field('type')}
      >
        {FIELD_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`fields.types.${type}`)}
          </option>
        ))}
      </SelectField>
      {values.type === 'number' && (
        <TextField
          label={t('assets.fields.unit')}
          placeholder={t('fields.unitPlaceholder')}
          autoComplete="off"
          {...form.field('unit')}
        />
      )}
      {values.type === 'choice' && (
        <Choices
          id={form.field('choices').id}
          error={form.field('choices').error}
          choices={values.choices}
          onChange={(choices) => set({ choices })}
        />
      )}
      <fieldset>
        <legend className="font-semibold">{t('fields.for')}</legend>
        <div className="flex flex-wrap gap-x-6">
          {radio(t('fields.forAll'), everywhere, () => setEverywhere(true))}
          {radio(t('fields.forSome'), !everywhere, () => setEverywhere(false))}
        </div>
        {!everywhere && (
          <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-field px-3">
            {categories
              .filter((c) => c.parentId === null)
              .flatMap((main) => [main, ...categories.filter((c) => c.parentId === main.id)])
              .map((c) => (
                <div key={c.id} className={c.parentId ? 'pl-7' : undefined}>
                  <CheckField
                    label={c.name}
                    // A main category brings its subcategories along.
                    disabled={c.parentId !== null && values.categoryIds.includes(c.parentId)}
                    checked={
                      values.categoryIds.includes(c.id) ||
                      (c.parentId !== null && values.categoryIds.includes(c.parentId))
                    }
                    onChange={(on) =>
                      set({
                        categoryIds: on
                          ? [...values.categoryIds, c.id]
                          : values.categoryIds.filter((id) => id !== c.id),
                      })
                    }
                  />
                </div>
              ))}
          </div>
        )}
      </fieldset>
      <FormButtons
        busy={form.busy}
        action={editing ? t('app.save') : t('fields.add')}
        onDelete={editing ? () => onDelete(editing) : undefined}
      />
    </form>
  );
}

interface Choice {
  id: string | null;
  name: string;
}

function Choices({
  id,
  error,
  choices,
  onChange,
}: {
  id: string;
  error: string | undefined;
  choices: Choice[];
  onChange: (choices: Choice[]) => void;
}) {
  const { t } = useTranslation();
  const base = useId();
  const shown = choices.length > 0 ? choices : [{ id: null, name: '' }];
  const focus = (index: number) => () => document.getElementById(`${base}-${index}`)?.focus();
  return (
    <fieldset id={id} tabIndex={-1} className="grid gap-2">
      <legend className="mb-1.5 font-semibold">{t('fields.choices')}</legend>
      {shown.map((choice, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a new choice has nothing else to go by
        <div key={index} className="flex items-end gap-2">
          <div className="flex-1">
            <TextField
              id={`${base}-${index}`}
              label={<span className="sr-only">{t('fields.choice', { number: index + 1 })}</span>}
              autoComplete="off"
              value={choice.name}
              onChange={(event) =>
                onChange(shown.with(index, { ...choice, name: event.target.value }))
              }
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || index < shown.length - 1 || !choice.name) return;
                event.preventDefault();
                onChange([...shown, { id: null, name: '' }]);
                setTimeout(focus(index + 1));
              }}
            />
          </div>
          <button
            type="button"
            aria-label={t('fields.removeChoice', { name: choice.name || index + 1 })}
            onClick={() => onChange(shown.toSpliced(index, 1))}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
          >
            <Trash2 aria-hidden className="size-5" />
          </button>
        </div>
      ))}
      {error && <p className="text-sm font-semibold text-danger">{t('fields.choicesWrong')}</p>}
      <Button
        look="quiet"
        className="justify-self-start"
        onClick={() => {
          onChange([...shown, { id: null, name: '' }]);
          setTimeout(focus(shown.length));
        }}
      >
        <Plus aria-hidden className="size-4" />
        {t('fields.addChoice')}
      </Button>
      {choices.some((choice) => choice.id) && (
        <p className="text-sm text-muted">{t('fields.choicesHelp')}</p>
      )}
    </fieldset>
  );
}
