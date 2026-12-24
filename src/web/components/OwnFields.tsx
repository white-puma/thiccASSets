import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CustomField } from '../../shared/schemas.ts';
import { formatDate } from '../lib/regional.ts';
import { useCatalog } from './Catalog.tsx';
import { useHousehold } from './Shell.tsx';
import { SelectField, TextField } from './ui.tsx';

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
