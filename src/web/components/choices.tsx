import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useCatalog } from './Catalog.tsx';
import { SelectField } from './ui.tsx';

interface ChoiceProps {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
  error?: string | undefined;
  /** More choices after "none", such as "has no owner" in a filter. */
  extra?: ReactNode;
}

const control = ({ id, value, onChange, error }: ChoiceProps) => ({
  id,
  error,
  value: value ?? '',
  onChange: (event: { target: { value: string } }) => onChange(event.target.value || null),
});

/** Main categories, each followed by its subcategories. */
export function CategorySelect({ none, extra, ...props }: ChoiceProps & { none: string }) {
  const { t } = useTranslation();
  const { categories } = useCatalog();
  return (
    <SelectField label={t('assets.fields.categoryId')} {...control(props)}>
      <option value="">{none}</option>
      {extra}
      {categories
        .filter((c) => c.parentId === null)
        .flatMap((main) => [
          <option key={main.id} value={main.id}>
            {main.name}
          </option>,
          ...categories
            .filter((c) => c.parentId === main.id)
            .map((sub) => (
              <option key={sub.id} value={sub.id}>
                {`${main.name} › ${sub.name}`}
              </option>
            )),
        ])}
    </SelectField>
  );
}

export function StatusSelect({ none, extra, ...props }: ChoiceProps & { none?: string }) {
  const { t } = useTranslation();
  const { statuses } = useCatalog();
  return (
    <SelectField label={t('assets.fields.statusId')} {...control(props)}>
      {none && <option value="">{none}</option>}
      {extra}
      {statuses.map((status) => (
        <option key={status.id} value={status.id}>
          {status.name}
        </option>
      ))}
    </SelectField>
  );
}

export function PersonSelect({
  none,
  label,
  extra,
  ...props
}: ChoiceProps & { none: string; label: string }) {
  const { people } = useCatalog();
  return (
    <SelectField label={label} {...control(props)}>
      <option value="">{none}</option>
      {extra}
      {people.map((person) => (
        <option key={person.id} value={person.id}>
          {person.name}
        </option>
      ))}
    </SelectField>
  );
}
