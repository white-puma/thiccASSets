import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoney, parseMoney } from '../../shared/money.ts';
import { type Asset, type Depreciation, valuationInputSchema } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useDay, useToday } from '../lib/clock.ts';
import { errorText, useForm } from '../lib/form.ts';
import { refresh } from '../lib/queries.ts';
import { useHousehold } from './Shell.tsx';
import { Button, Dialog, Notice, TextField, useToast } from './ui.tsx';

/** How something loses value, in words that an import can read again. */
export function useDepreciationText(): (how: Depreciation, currency: string) => string {
  const { t } = useTranslation();
  const { household } = useHousehold();
  return (how, currency) => {
    const amount = formatMoney(how.residual, currency, household.currency);
    return how.method === 'straight'
      ? t('assets.value.straightText', { count: how.years, amount })
      : t('assets.value.decliningText', { rate: how.rate, amount });
  };
}

/** What somebody said an asset was worth, day by day. */
export function Values({ asset, editable }: { asset: Asset; editable: boolean }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const day = useDay();
  const [busy, setBusy] = useState(false);
  if (asset.valuations.length === 0) return null;
  const remove = async (id: string) => {
    setBusy(true);
    try {
      await api.delete(`/households/${household.id}/assets/${asset.id}/valuations/${id}`);
      toast(t('assets.value.deleted'));
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await refresh(['household', household.id]);
    setBusy(false);
  };
  return (
    <div className="mt-5 border-t border-line pt-4">
      <h3 className="mb-1 font-semibold">{t('assets.value.over')}</h3>
      <ul className="divide-y divide-line">
        {asset.valuations.map((value) => (
          <li key={value.id} className="flex min-h-12 items-center gap-3 py-1">
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4">
              <span className="text-muted">{day(value.day)}</span>
              <span className="font-semibold">
                {formatMoney(value.amount, asset.currency, household.currency)}
              </span>
              {value.note && <span className="wrap-anywhere">{value.note}</span>}
            </div>
            {editable && (
              <button
                type="button"
                disabled={busy}
                aria-label={t('assets.value.delete', { day: day(value.day) })}
                onClick={() => remove(value.id)}
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
              >
                <Trash2 aria-hidden className="size-5" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AddValue({ asset }: { asset: Asset }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button look="secondary" onClick={() => setOpen(true)}>
        {t('assets.value.add')}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('assets.value.add')}
        text={t('assets.value.addText')}
      >
        <ValueForm asset={asset} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function ValueForm({ asset, onDone }: { asset: Asset; onDone: () => void }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const today = useToday();
  const form = useForm({
    schema: valuationInputSchema,
    initial: { amount: '', day: today, note: '' },
    prepare: ({ amount, ...values }) => ({
      ...values,
      amount: parseMoney(amount, asset.currency) ?? Number.NaN,
    }),
    onSubmit: async (values) => {
      await api.post(`/households/${household.id}/assets/${asset.id}/valuations`, values);
      await refresh(['household', household.id]);
      toast(t('app.saved'));
      onDone();
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <TextField
          inputMode="decimal"
          autoComplete="off"
          label={`${t('assets.value.amount')} (${asset.currency})`}
          {...form.field('amount')}
        />
        <TextField type="date" max={today} label={t('assets.value.day')} {...form.field('day')} />
      </div>
      <TextField
        autoComplete="off"
        label={t('assets.value.note')}
        placeholder={t('assets.value.notePlaceholder')}
        {...form.field('note')}
      />
      <Button type="submit" busy={form.busy} className="justify-self-end">
        {t('assets.value.add')}
      </Button>
    </form>
  );
}
