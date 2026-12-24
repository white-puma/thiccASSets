import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Household, householdSettingsSchema } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useForm } from '../lib/form.ts';
import { refresh, useMe } from '../lib/queries.ts';
import { guessSettings } from '../lib/regional.ts';
import { HouseholdFields } from './HouseholdFields.tsx';
import { Button, Dialog, Notice, useToast } from './ui.tsx';

/** A button to add a household, for those who may. */
export function NewHousehold({ onCreated }: { onCreated?: (household: Household) => unknown }) {
  const { t } = useTranslation();
  const me = useMe();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  if (!me.canCreateHouseholds) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-5" />
        {t('adminHouseholds.create')}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('adminHouseholds.create')}>
        <NewHouseholdForm
          onCreated={async (household) => {
            await refresh(['admin', 'households'], ['me']);
            toast(t('adminHouseholds.created', { name: household.name }));
            setOpen(false);
            await onCreated?.(household);
          }}
        />
      </Dialog>
    </>
  );
}

function NewHouseholdForm({ onCreated }: { onCreated: (household: Household) => Promise<void> }) {
  const { t } = useTranslation();
  const form = useForm({
    schema: householdSettingsSchema,
    initial: { name: '', ...guessSettings() },
    onSubmit: async (values) => onCreated(await api.post<Household>('/households', values)),
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <HouseholdFields field={form.field} />
      <Button type="submit" busy={form.busy} className="justify-self-end">
        {t('adminHouseholds.create')}
      </Button>
    </form>
  );
}
