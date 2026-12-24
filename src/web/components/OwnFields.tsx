import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type AssetFilters, type CustomField, NONE } from '../../shared/schemas.ts';
import { useTyped } from '../lib/form.ts';
import { formatDate } from '../lib/regional.ts';
import { useCatalog } from './Catalog.tsx';
import { useHousehold } from './Shell.tsx';
import { CheckField, SelectField, TextField } from './ui.tsx';

/** The fields an asset of this category has, and any others that already hold something. */
export function useFieldsFor() {
  const { fields, categories } = useCatalog();
  return (categoryId: string | null, holds: (fieldId: string) => boolean) => {
    const parentId = categories.find((c) => c.id === categoryId)?.parentId;
    return fields.filter(
      ({ id, categoryIds }) =>
        categoryIds === null ||
        categoryIds.some((c) => c === categoryId || c === parentId) ||
        holds(id),
    );
  };
}

/** What an asset has in a field, for people to read. */
export function useShowField() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  return ({ type, unit, choices }: CustomField, value: string | undefined): ReactNode => {
    if (!value) return null;
    if (type === 'number') return `${value} ${unit}`.trim();
    if (type === 'date') return formatDate(`${value}T00:00:00Z`, household.dateFormat, 'UTC');
    if (type === 'yesNo') return t(value === 'true' ? 'app.yes' : 'app.no');
    if (type === 'choice') return choices.find((choice) => choice.id === value)?.name;
    if (type === 'link') {
      return (
        <a
          href={value}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-brand-ink underline"
        >
          {value.replace(/^https?:\/\/(www\.)?|\/$/g, '')}
          <ExternalLink aria-hidden className="size-4 shrink-0" />
        </a>
      );
    }
    return value;
  };
}

export function OwnFieldInput({
  field: { name, type, unit, choices },
  ...props
}: {
  field: CustomField;
  id: string;
  name: string;
  value: string;
  error: string | undefined;
  onChange: (event: { target: { value: string } }) => void;
}) {
  const { t } = useTranslation();
  const label = unit ? `${name} (${unit})` : name;
  if (type === 'choice' || type === 'yesNo') {
    const options =
      type === 'choice'
        ? choices
        : [
            { id: 'true', name: t('app.yes') },
            { id: 'false', name: t('app.no') },
          ];
    return (
      <SelectField label={label} {...props}>
        <option value="">{t('app.none')}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </SelectField>
    );
  }
  const kind = {
    text: {},
    number: { inputMode: 'decimal' },
    date: { type: 'date' },
    link: { inputMode: 'url', placeholder: 'https://' },
  } as const;
  return <TextField label={label} autoComplete="off" {...kind[type]} {...props} />;
}

type FieldFilters = Pick<AssetFilters, 'fieldId' | 'fieldIs' | 'fieldFrom' | 'fieldTo'>;
const NOTHING: FieldFilters = {
  fieldId: undefined,
  fieldIs: undefined,
  fieldFrom: undefined,
  fieldTo: undefined,
};

/** Finds assets by one of the household's own fields. */
export function OwnFieldFilter({
  filters,
  change,
}: {
  filters: FieldFilters;
  change: (next: FieldFilters) => void;
}) {
  const { t } = useTranslation();
  const { fields } = useCatalog();
  const field = fields.find((f) => f.id === filters.fieldId);
  if (fields.length === 0) return null;
  return (
    <>
      <SelectField
        id="filter-field"
        label={t('assets.ownField')}
        value={field?.id ?? ''}
        onChange={({ target }) => change({ ...NOTHING, fieldId: target.value || undefined })}
      >
        <option value="">{t('app.any')}</option>
        {fields.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      {field && <FieldValue key={field.id} field={field} filters={filters} change={change} />}
    </>
  );
}

function FieldValue({
  field: { name, type, choices },
  filters: { fieldIs, fieldFrom, fieldTo },
  change,
}: {
  field: CustomField;
  filters: FieldFilters;
  change: (next: FieldFilters) => void;
}) {
  const { t } = useTranslation();
  const isEmpty = fieldIs === NONE;
  const part = useTyped(isEmpty ? '' : (fieldIs ?? ''), (text) =>
    change({ fieldIs: text || undefined }),
  );
  const from = useTyped(fieldFrom ?? '', (text) => change({ fieldFrom: text || undefined }));
  const to = useTyped(fieldTo ?? '', (text) => change({ fieldTo: text || undefined }));
  const label = t('assets.ownFieldIs', { name });
  if (type === 'choice' || type === 'yesNo') {
    const answers = [
      { id: 'true', name: t('app.yes') },
      { id: 'false', name: t('app.no') },
    ];
    return (
      <SelectField
        id="filter-field-is"
        label={label}
        value={fieldIs ?? ''}
        onChange={({ target }) => change({ fieldIs: target.value || undefined })}
      >
        <option value="">{t('assets.ownFieldAny')}</option>
        {(type === 'choice' ? choices : answers).map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
        <option value={NONE}>{t('app.none')}</option>
      </SelectField>
    );
  }
  const box = (id: string, label: string, typed: ReturnType<typeof useTyped>) => (
    <TextField
      id={id}
      autoComplete="off"
      label={label}
      {...(type === 'date' && { type: 'date' })}
      {...(type === 'number' && { inputMode: 'decimal' })}
      value={typed.text}
      onChange={({ target }) => typed.type(target.value)}
    />
  );
  return (
    <div className="grid">
      {!isEmpty &&
        (type === 'number' || type === 'date' ? (
          <div className="grid grid-cols-2 gap-3">
            {box('filter-field-from', t('assets.ownFieldFrom', { name }), from)}
            {box('filter-field-to', t('assets.ownFieldTo', { name }), to)}
          </div>
        ) : (
          box('filter-field-is', label, part)
        ))}
      <CheckField
        label={t('assets.ownFieldEmpty', { name })}
        checked={isEmpty}
        onChange={(on) =>
          change({ fieldIs: on ? NONE : undefined, fieldFrom: undefined, fieldTo: undefined })
        }
      />
    </div>
  );
}
