import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoney, moneyText, parseMoney } from '../../shared/money.ts';
import {
  type AssetSummary,
  POLICY_COVERS,
  type Policy,
  policyInputSchema,
} from '../../shared/schemas.ts';
import { AssetChooser } from '../components/AssetChooser.tsx';
import { AssetList } from '../components/AssetList.tsx';
import { useCatalog } from '../components/Catalog.tsx';
import { LocationPicker } from '../components/LocationPicker.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Badge,
  Button,
  buttonClass,
  type Confirmation,
  ConfirmDialog,
  Facts,
  LoadFailed,
  Loading,
  Notice,
  Panel,
  RadioField,
  SelectField,
  TextArea,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { ApiError, api } from '../lib/api.ts';
import { useDay, useToday } from '../lib/clock.ts';
import { useForm } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';
import { currencies } from '../lib/regional.ts';

const policyRoute = getRouteApi('/inside/catalog/assets/insurance/$policyId');
const editRoute = getRouteApi('/inside/catalog/assets/insurance/$policyId/edit');

/** How much more it would cost to replace everything than the policy pays. */
const missing = ({ sumInsured, covered }: Policy) =>
  sumInsured === null ? 0 : Math.max(0, covered.value - sumInsured);

function useCovers(): (policy: Policy) => string {
  const { t } = useTranslation();
  const { path } = useCatalog();
  return ({ covers, locationId, covered }) => {
    if (covers === 'everything') return t('insurance.everythingOf');
    if (covers === 'chosen') return t('insurance.chosenCount', { count: covered.assets });
    const location = path(locationId);
    return location ? t('insurance.inLocation', { location }) : t('locations.none');
  };
}

const SOON = 30 * 86_400_000;
function RenewalBadge({ day }: { day: string | null }) {
  const { t } = useTranslation();
  const today = useToday();
  if (!day || Date.parse(day) - Date.parse(today) > SOON) return null;
  return (
    <Badge tone="danger">{t(day < today ? 'insurance.renewPast' : 'insurance.renewSoon')}</Badge>
  );
}

export function InsurancePage() {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const day = useDay();
  const describe = useCovers();
  const policies = useQuery(queries.policies(household.id));
  const add = can('assets.write') && (
    <Link to="/assets/insurance/new" className={buttonClass()}>
      <Plus aria-hidden className="size-5" />
      {t('insurance.add')}
    </Link>
  );
  return (
    <>
      <PageTitle title={t('insurance.title')}>
        {policies.data && policies.data.length > 0 && add}
      </PageTitle>
      <p className="-mt-3 mb-6 max-w-prose text-muted">{t('insurance.intro')}</p>
      <Panel>
        {policies.isPending && <Loading />}
        {policies.error && <LoadFailed error={policies.error} retry={policies.refetch} />}
        {policies.data?.length === 0 && (
          <div className="grid justify-items-start gap-1">
            <h2 className="text-lg font-bold">{t('insurance.empty')}</h2>
            <p className="mb-3 text-muted">{t('insurance.emptyText')}</p>
            {add}
          </div>
        )}
        <ul className="divide-y divide-line">
          {policies.data?.map((policy) => (
            <li
              key={policy.id}
              className="relative -mx-2 grid gap-1 px-2 py-3 hover:bg-sunken sm:flex sm:items-center sm:justify-between sm:gap-6"
            >
              <div className="grid min-w-0 gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link
                    to="/assets/insurance/$policyId"
                    params={{ policyId: policy.id }}
                    className="font-semibold wrap-anywhere after:absolute after:inset-0"
                  >
                    {policy.name}
                  </Link>
                  {missing(policy) > 0 && <Badge tone="danger">{t('insurance.shortBadge')}</Badge>}
                  <RenewalBadge day={policy.renewsOn} />
                </span>
                <span className="text-sm text-muted wrap-anywhere">
                  {[policy.insurer, describe(policy)].filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap gap-x-3 sm:grid sm:text-right">
                {policy.sumInsured !== null && (
                  <span className="font-semibold">
                    {formatMoney(policy.sumInsured, policy.currency, household.currency)}
                  </span>
                )}
                {policy.renewsOn && (
                  <span className="text-sm text-muted">
                    {t('insurance.renewsOn')} {day(policy.renewsOn)}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}

/** Loads the policy in the address. */
function WithPolicy({
  policyId,
  children,
}: {
  policyId: string;
  children: (policy: Policy) => ReactNode;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const policy = useQuery(queries.policy(household.id, policyId));
  if (policy.isPending) return <Loading />;
  if (policy.error instanceof ApiError && policy.error.code === 'not_found') {
    return (
      <>
        <PageTitle title={t('insurance.notFound')} />
        <Link to="/assets/insurance" className={buttonClass()}>
          {t('insurance.title')}
        </Link>
      </>
    );
  }
  if (policy.error) return <LoadFailed error={policy.error} retry={policy.refetch} />;
  return children(policy.data);
}

export function PolicyPage() {
  const { policyId } = policyRoute.useParams();
  return (
    <WithPolicy key={policyId} policyId={policyId}>
      {(policy) => <PolicyView policy={policy} />}
    </WithPolicy>
  );
}

function PolicyView({ policy }: { policy: Policy }) {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const day = useDay();
  const describe = useCovers();
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const { id, name, covered, currency } = policy;
  const editable = can('assets.write');
  const money = (amount: number | null) =>
    amount === null ? null : formatMoney(amount, currency, household.currency);
  const short = missing(policy);
  const nowhere = policy.covers === 'location' && !policy.locationId;

  const askDelete = () =>
    setConfirming({
      title: t('insurance.deleteTitle', { name }),
      text: t('insurance.deleteText'),
      action: t('app.delete'),
      danger: true,
      run: async () => {
        await api.delete(`/households/${household.id}/insurance/${id}`);
        await navigate({ to: '/assets/insurance' });
        await refresh(['household', household.id]);
        toast(t('insurance.deleted', { name }));
      },
    });
  return (
    <>
      <PageTitle title={name}>
        {editable && (
          <div className="flex gap-2">
            <Link
              to="/assets/insurance/$policyId/edit"
              params={{ policyId: id }}
              className={buttonClass()}
            >
              {t('app.edit')}
            </Link>
            <Button look="secondary" onClick={askDelete}>
              {t('app.delete')}
            </Button>
          </div>
        )}
      </PageTitle>
      <div className="grid gap-6">
        <Panel title={t('insurance.details')} action={<RenewalBadge day={policy.renewsOn} />}>
          <Facts
            facts={[
              [t('insurance.insurer'), policy.insurer],
              [t('insurance.number'), policy.number],
              [t('insurance.contact'), policy.contact],
              [t('insurance.renewsOn'), policy.renewsOn && day(policy.renewsOn)],
              [t('insurance.sumInsured'), money(policy.sumInsured)],
              [t('insurance.excess'), money(policy.excess)],
              [t('insurance.premium'), money(policy.premium)],
              [t('insurance.covers'), describe(policy)],
            ]}
          />
          {policy.notes && (
            <p className="mt-4 max-w-prose whitespace-pre-line wrap-anywhere">{policy.notes}</p>
          )}
        </Panel>
        <Panel
          title={t('insurance.covered')}
          action={editable && policy.covers === 'chosen' && <ChooseAssets policy={policy} />}
        >
          <div className="grid gap-4">
            {nowhere && <Notice tone="danger">{t('insurance.noLocation')}</Notice>}
            {covered.assets > 0 && (
              <div className="grid gap-2">
                <p>
                  {t('insurance.coveredValue')}{' '}
                  <strong className="text-lg">{money(covered.value)}</strong>
                </p>
                {policy.sumInsured !== null && (
                  <Notice tone={short > 0 ? 'danger' : 'good'}>
                    {short > 0
                      ? t('insurance.short', { amount: money(short) })
                      : t('insurance.enough')}
                  </Notice>
                )}
                <p className="max-w-prose text-sm text-muted">
                  {covered.unvalued > 0 &&
                    `${t('insurance.unvalued', { count: covered.unvalued, currency })} `}
                  {t('insurance.howCounted')}
                </p>
              </div>
            )}
            <AssetList
              filters={{ policyId: id }}
              policyId={policy.covers === 'chosen' ? id : undefined}
              empty={!nowhere && <p className="text-muted">{t('insurance.nothing')}</p>}
            />
          </div>
        </Panel>
      </div>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}

function ChooseAssets({ policy }: { policy: Policy }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const [open, setOpen] = useState(false);
  const toggle = async (asset: AssetSummary, insured: boolean) => {
    await api.post(`/households/${household.id}/assets/bulk`, {
      ids: [asset.id],
      change: { action: 'insure', policyId: policy.id, insured },
    });
    await refresh(['household', household.id]);
  };
  return (
    <>
      <Button look="secondary" onClick={() => setOpen(true)}>
        {t('insurance.choose')}
      </Button>
      <AssetChooser
        open={open}
        onClose={() => setOpen(false)}
        title={t('insurance.chooseTitle', { name: policy.name })}
        chosen={{ policyId: policy.id }}
        onToggle={toggle}
      />
    </>
  );
}

export function NewPolicyPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle title={t('insurance.newTitle')} />
      <PolicyForm editing={null} />
    </>
  );
}

export function EditPolicyPage() {
  const { policyId } = editRoute.useParams();
  return (
    <WithPolicy key={policyId} policyId={policyId}>
      {(policy) => <EditPolicy policy={policy} />}
    </WithPolicy>
  );
}

function EditPolicy({ policy }: { policy: Policy }) {
  const { t } = useTranslation();
  // As it was when the form opened, so that saving cannot undo what somebody else changed since.
  const [opened] = useState(policy);
  return (
    <>
      <PageTitle title={t('insurance.editTitle', { name: opened.name })} />
      <PolicyForm editing={opened} />
    </>
  );
}

function PolicyForm({ editing }: { editing: Policy | null }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const money = useMemo(currencies, []);
  const own = editing?.currency ?? household.currency;
  const form = useForm({
    schema: policyInputSchema,
    initial: {
      name: editing?.name ?? '',
      insurer: editing?.insurer ?? '',
      number: editing?.number ?? '',
      contact: editing?.contact ?? '',
      covers: editing?.covers ?? 'everything',
      locationId: editing?.locationId ?? null,
      currency: own,
      sumInsured: moneyText(editing?.sumInsured ?? null, own),
      excess: moneyText(editing?.excess ?? null, own),
      premium: moneyText(editing?.premium ?? null, own),
      renewsOn: editing?.renewsOn ?? '',
      notes: editing?.notes ?? '',
    },
    prepare: (values) => ({
      ...values,
      sumInsured: parseMoney(values.sumInsured, values.currency),
      excess: parseMoney(values.excess, values.currency),
      premium: parseMoney(values.premium, values.currency),
      renewsOn: values.renewsOn || null,
    }),
    onSubmit: async (values) => {
      const path = `/households/${household.id}/insurance`;
      const saved = editing
        ? await api.put<Policy>(`${path}/${editing.id}`, { ...values, version: editing.version })
        : await api.post<Policy>(path, values);
      toast(editing ? t('app.saved') : t('insurance.added', { name: saved.name }));
      await navigate({ to: '/assets/insurance/$policyId', params: { policyId: saved.id } });
      await refresh(['household', household.id]);
    },
  });
  const { values, set } = form;
  const text = (name: Parameters<typeof form.field>[0]) => ({
    autoComplete: 'off',
    ...form.field(name),
  });
  const where = form.field('locationId');
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-6">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <Panel>
        <div className="grid gap-4">
          <TextField
            label={t('insurance.name')}
            placeholder={t('insurance.namePlaceholder')}
            {...text('name')}
          />
          <RadioField
            legend={t('insurance.covers')}
            name="covers"
            value={values.covers}
            choices={POLICY_COVERS.map((kind) => ({
              value: kind,
              label: t(`insurance.coversKinds.${kind}`),
            }))}
            onChange={(covers) => set({ covers })}
          />
          {values.covers === 'location' && (
            <LocationPicker
              id={where.id}
              label={t('insurance.location')}
              none={t('app.choose')}
              value={values.locationId}
              error={where.error}
              onChange={(locationId) => set({ locationId })}
            />
          )}
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <TextField label={t('insurance.insurer')} {...text('insurer')} />
            <TextField label={t('insurance.number')} {...text('number')} />
            <TextField
              label={t('insurance.contact')}
              placeholder={t('insurance.contactPlaceholder')}
              {...text('contact')}
            />
            <TextField type="date" label={t('insurance.renewsOn')} {...text('renewsOn')} />
            <TextField
              inputMode="decimal"
              label={t('insurance.sumInsured')}
              help={t('insurance.sumInsuredHelp')}
              {...text('sumInsured')}
            />
            <SelectField label={t('assets.fields.currency')} {...form.field('currency')}>
              {money.map(({ code, label }) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </SelectField>
            <TextField
              inputMode="decimal"
              label={t('insurance.excess')}
              help={t('insurance.excessHelp')}
              {...text('excess')}
            />
            <TextField inputMode="decimal" label={t('insurance.premium')} {...text('premium')} />
          </div>
          <TextArea label={t('insurance.notes')} {...form.field('notes')} />
        </div>
      </Panel>
      <div className="flex flex-wrap justify-end gap-3">
        <Button look="secondary" onClick={() => window.history.back()}>
          {t('app.cancel')}
        </Button>
        <Button type="submit" busy={form.busy}>
          {editing ? t('app.save') : t('insurance.add')}
        </Button>
      </div>
    </form>
  );
}
