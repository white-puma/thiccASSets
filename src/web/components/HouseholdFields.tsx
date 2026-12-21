import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DATE_FORMATS, type HouseholdSettings } from '../../shared/schemas.ts';
import type { useForm } from '../lib/form.ts';
import { currencies, formatDate, timeZones } from '../lib/regional.ts';
import { SelectField, TextField } from './ui.tsx';

type Name = keyof HouseholdSettings;
type FieldOf = ReturnType<typeof useForm>['field'];

/** The household's name and regional choices, used at first start and in settings. */
export function HouseholdFields({
  field,
  disabled = false,
}: {
  field: (name: Name) => ReturnType<FieldOf>;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const zones = useMemo(timeZones, []);
  const money = useMemo(currencies, []);
  const today = useMemo(() => new Date(), []);
  return (
    <>
      <TextField
        label={t('household.name')}
        placeholder={t('household.namePlaceholder')}
        autoComplete="off"
        disabled={disabled}
        {...field('name')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={t('household.currency')} disabled={disabled} {...field('currency')}>
          {money.map(({ code, label }) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('household.timeZone')} disabled={disabled} {...field('timeZone')}>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll('_', ' ')}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('household.dateFormat')} disabled={disabled} {...field('dateFormat')}>
          {DATE_FORMATS.map((format) => (
            <option key={format} value={format}>
              {formatDate(today, format, 'UTC')}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('household.timeFormat')} disabled={disabled} {...field('timeFormat')}>
          <option value="12h">{t('household.time12h')}</option>
          <option value="24h">{t('household.time24h')}</option>
        </SelectField>
        <SelectField
          label={t('household.measurementSystem')}
          disabled={disabled}
          {...field('measurementSystem')}
        >
          <option value="metric">{t('household.metric')}</option>
          <option value="imperial">{t('household.imperial')}</option>
        </SelectField>
      </div>
    </>
  );
}
