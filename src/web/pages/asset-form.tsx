import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMoney, moneyText, parseMoney } from '../../shared/money.ts';
import {
  type Asset,
  type AssetInput,
  assetInputSchema,
  CONDITIONS,
  type CustomField,
  createAssetSchema,
  type Depreciation,
  depreciationSchema,
  type Stock,
  type Tag,
  type Template,
  TRACKING,
  type Tracking,
  templateInputSchema,
} from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
import { estimate } from '../../shared/value.ts';
import { useSettled } from '../components/AssetChooser.tsx';
import { useCatalog } from '../components/Catalog.tsx';
import { CategorySelect, PersonSelect, StatusSelect } from '../components/choices.tsx';
import {
  ChosenPhoto,
  PICTURES,
  PickFiles,
  UploadProgress,
  useUpload,
} from '../components/Files.tsx';
import { LocationDialog, LocationPicker } from '../components/LocationPicker.tsx';
import { OwnFieldInput, useFieldsFor } from '../components/OwnFields.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Button,
  CheckField,
  type Confirmation,
  ConfirmDialog,
  LoadFailed,
  Loading,
  Notice,
  Panel,
  RadioField,
  Section,
  SelectField,
  TextArea,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useToday } from '../lib/clock.ts';
import { useForm } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';
import { currencies } from '../lib/regional.ts';

const newRoute = getRouteApi('/inside/catalog/assets/new');
const editRoute = getRouteApi('/inside/catalog/assets/$assetId/edit');

export function NewAssetPage() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { copy, locationId, template: templateId } = newRoute.useSearch();
  const navigate = useNavigate();
  const source = useQuery({ ...queries.asset(household.id, copy ?? ''), enabled: Boolean(copy) });
  const templates = useQuery(queries.templates(household.id));
  if ((copy && source.isPending) || templates.isPending) return <Loading />;
  if (source.error) return <LoadFailed error={source.error} retry={source.refetch} />;
  const template = templates.data?.find((item) => item.id === templateId);
  return (
    <>
      <PageTitle
        title={source.data ? t('assets.copyTitle', { name: source.data.name }) : t('assets.new')}
      />
      {!copy && templates.data && templates.data.length > 0 && (
        <div className="mb-6">
          <SelectField
            id="template"
            label={t('templates.use')}
            value={template?.id ?? ''}
            onChange={(event) =>
              navigate({
                to: '/assets/new',
                search: { locationId, template: event.target.value || undefined },
                replace: true,
              })
            }
          >
            <option value="">{t('app.none')}</option>
            {templates.data.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      <AssetForm
        // Another template starts the form again.
        key={template?.id}
        source={source.data ?? (template ? { ...template, name: '' } : null)}
        startIn={locationId ?? null}
        copying={Boolean(copy)}
      />
    </>
  );
}

export function EditAssetPage() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { assetId } = editRoute.useParams();
  const asset = useQuery(queries.asset(household.id, assetId));
  // Kept as it was when the form opened. If a newer version slipped in here later, saving would
  // quietly undo what somebody else changed in the meantime.
  const [opened, setOpened] = useState<Asset | null>(null);
  if (!opened && asset.data && !asset.isFetching) setOpened(asset.data);
  if (!opened) {
    return asset.error ? <LoadFailed error={asset.error} retry={asset.refetch} /> : <Loading />;
  }
  return (
    <>
      <PageTitle title={t('assets.editTitle', { name: opened.name })} />
      <AssetForm editing={opened} source={opened} />
    </>
  );
}

/** An asset, or a template, which has only some of it. */
type Source = Partial<AssetInput> & { stock?: Stock[]; isPrivate?: boolean };
type OwnKey = `fields.${string}`;
/** The box for one of the household's own fields. The server names it like this in its answers. */
const ownKey = (fieldId: string): OwnKey => `fields.${fieldId}`;

/** What the form holds: text as it was typed, turned into an asset by `toAsset`. */
function startValues(
  source: Source | null,
  copying: boolean,
  startIn: string | null,
  own: string,
  fields: CustomField[],
) {
  const currency = source?.currency ?? own;
  const price = (amount: number | null | undefined) => moneyText(amount ?? null, currency);
  const place = source?.stock?.[0];
  const how = source?.depreciation;
  // A copy is another thing of the same kind, so it cannot have the same serial number.
  const unique = (text: string | undefined) => (copying ? '' : (text ?? ''));
  const values = {
    name: source?.name ?? '',
    description: source?.description ?? '',
    assetTag: unique(source?.assetTag),
    categoryId: source?.categoryId ?? null,
    statusId: source?.statusId ?? null,
    condition: (source?.condition ?? '') as string,
    manufacturer: source?.manufacturer ?? '',
    brand: source?.brand ?? '',
    model: source?.model ?? '',
    serialNumber: unique(source?.serialNumber),
    barcode: source?.barcode ?? '',
    tags: source?.tags?.join(', ') ?? '',
    tracking: (source?.tracking ?? 'single') as Tracking,
    unit: source?.unit ?? '',
    minQuantity: source?.minQuantity?.toString() ?? '',
    ownerId: source?.ownerId ?? null,
    coOwnerIds: source?.coOwnerIds ?? [],
    homeLocationId: source?.homeLocationId ?? null,
    currency,
    purchaseDate: source?.purchaseDate ?? '',
    purchasePrice: price(source?.purchasePrice),
    retailer: source?.retailer ?? '',
    currentValue: price(source?.currentValue),
    replacementValue: price(source?.replacementValue),
    'depreciation.method': (how?.method ?? '') as Depreciation['method'] | '',
    'depreciation.years': how?.method === 'straight' ? String(how.years) : '',
    'depreciation.rate': how?.method === 'declining' ? String(how.rate) : '',
    'depreciation.residual': how?.residual ? price(how.residual) : '',
    warrantyUntil: source?.warrantyUntil ?? '',
    disposedOn: source?.disposedOn ?? '',
    disposalValue: price(source?.disposalValue),
    notes: source?.notes ?? '',
    'stock.locationId': startIn ?? source?.homeLocationId ?? place?.locationId ?? null,
    'stock.quantity': '1',
    'stock.spot': '',
    isPrivate: source?.isPrivate ?? false,
  };
  const ownValues = fields.map(({ id }) => [ownKey(id), source?.fields?.[id] ?? '']);
  return Object.assign(values, Object.fromEntries(ownValues) as Record<OwnKey, string>);
}
type Values = ReturnType<typeof startValues>;

/** An empty box is not a zero. */
const whole = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));

function toDepreciation(values: Values) {
  const method = values['depreciation.method'];
  const residual = parseMoney(values['depreciation.residual'], values.currency) ?? 0;
  if (method === 'straight')
    return { method, years: whole(values['depreciation.years']), residual };
  if (method !== 'declining') return null;
  return { method, rate: whole(values['depreciation.rate'].replace(',', '.')), residual };
}

export const splitTags = (text: string) =>
  text
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

function toAsset(values: Values, fields: CustomField[], isTemplate: boolean) {
  const price = (text: string) => parseMoney(text, values.currency);
  const counted = values.tracking === 'quantity';
  return {
    ...values,
    condition: values.condition || null,
    tags: splitTags(values.tags),
    minQuantity: counted && values.minQuantity.trim() ? whole(values.minQuantity) : null,
    homeLocationId: counted && !isTemplate ? null : values.homeLocationId,
    purchaseDate: values.purchaseDate || null,
    purchasePrice: price(values.purchasePrice),
    currentValue: price(values.currentValue),
    replacementValue: price(values.replacementValue),
    depreciation: toDepreciation(values),
    warrantyUntil: values.warrantyUntil || null,
    disposedOn: values.disposedOn || null,
    disposalValue: price(values.disposalValue),
    stock: {
      locationId: values['stock.locationId'],
      quantity: counted ? whole(values['stock.quantity']) : 1,
      spot: values['stock.spot'],
    },
    fields: Object.fromEntries(fields.map(({ id }) => [id, values[ownKey(id)] ?? ''])),
  };
}

/** Adds or changes an asset or, with fewer boxes, a template. */
export function AssetForm({
  kind = 'asset',
  editing = null,
  source,
  startIn = null,
  copying = false,
}: {
  kind?: 'asset' | 'template';
  /** What to change. Without it, this adds a new one. */
  editing?: Asset | Template | null;
  /** Where the first values come from: what is changed or copied, or a template. */
  source: Source | null;
  startIn?: string | null;
  /** It looks like another one on purpose, so nobody is told about that. */
  copying?: boolean;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { statuses, people, fields } = useCatalog();
  const fieldsFor = useFieldsFor();
  const isTemplate = kind === 'template';
  const navigate = useNavigate();
  const toast = useToast();
  const tags = useQuery(queries.tags(household.id));
  const money = useMemo(currencies, []);
  const another = useRef(false);
  const [addingLocation, setAddingLocation] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const upload = useUpload();
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const path = `/households/${household.id}/${kind}s`;

  const form = useForm({
    schema: isTemplate ? templateInputSchema : editing ? assetInputSchema : createAssetSchema,
    initial: startValues(source, !editing, startIn, household.currency, fields),
    prepare: (values) => toAsset(values, fields, isTemplate),
    onSubmit: async (values) => {
      const saved = editing
        ? await api.put<Asset>(`${path}/${editing.id}`, { ...values, version: editing.version })
        : await api.post<Asset>(path, values);
      if (photos.length > 0) {
        await upload.send(saved.id, photos, 'photo');
        setPhotos([]);
      }
      toast(editing ? t('app.saved') : t('assets.created', { name: saved.name }));
      if (isTemplate) await navigate({ to: '/settings/lists' });
      else if (another.current) {
        const { name: _, assetTag: __, serialNumber: ___, barcode: ____, ...kept } = form.values;
        form.reset({ ...kept, name: '', assetTag: '', serialNumber: '', barcode: '' });
        document.getElementById(form.field('name').id)?.focus();
        window.scrollTo({ top: 0 });
      } else await navigate({ to: '/assets/$assetId', params: { assetId: saved.id } });
      await refresh(['household', household.id]);
    },
  });
  const { values, field, set } = form;
  const askDelete = ({ id, name }: { id: string; name: string }) =>
    setConfirming({
      title: t('lists.deleteCategoryTitle', { name }),
      text: t('templates.deleteText'),
      action: t('app.delete'),
      danger: true,
      run: async () => {
        await api.delete(`${path}/${id}`);
        toast(t('lists.deleted', { name }));
        await navigate({ to: '/settings/lists' });
        await refresh(['household', household.id]);
      },
    });
  const picked = (name: 'categoryId' | 'statusId' | 'ownerId') => {
    const { id, error } = field(name);
    return {
      id,
      error,
      value: values[name],
      onChange: (v: string | null) => set({ [name]: v } as Partial<Values>),
    };
  };
  const counted = values.tracking === 'quantity';
  const status = statuses.find((s) => s.id === values.statusId) ?? statuses[0];
  const others = people.filter((p) => p.id !== values.ownerId);
  const where = editing || isTemplate ? 'homeLocationId' : 'stock.locationId';
  const own = fieldsFor(values.categoryId, (id) => Boolean(values[ownKey(id)]));
  const text = (name: Parameters<typeof field>[0]) => ({ autoComplete: 'off', ...field(name) });
  const filled = (...names: (keyof Values)[]) => names.some((name) => Boolean(values[name]));

  return (
    <form onSubmit={form.submit} noValidate className="grid gap-6">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <Panel title={t('assets.sections.basics')}>
        <div className="grid gap-4">
          <TextField
            label={t(isTemplate ? 'templates.name' : 'assets.fields.name')}
            placeholder={t(
              isTemplate ? 'templates.namePlaceholder' : 'assets.fields.namePlaceholder',
            )}
            {...text('name')}
          />
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <CategorySelect none={t('app.none')} {...picked('categoryId')} />
            <StatusSelect {...picked('statusId')} value={status?.id ?? null} />
          </div>
          {status?.isGone && !isTemplate && (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <TextField
                type="date"
                label={t('assets.fields.disposedOn')}
                {...text('disposedOn')}
              />
              <TextField
                inputMode="decimal"
                label={t('assets.fields.disposalValue')}
                {...text('disposalValue')}
              />
            </div>
          )}
          <RadioField
            legend={t('assets.fields.tracking')}
            name="tracking"
            value={values.tracking}
            error={field('tracking').error}
            choices={TRACKING.map((kind) => ({ value: kind, label: t(`assets.tracking.${kind}`) }))}
            onChange={(tracking) => set({ tracking })}
          />
          {counted && (
            <div className="grid items-start gap-4 sm:grid-cols-3">
              {!editing && !isTemplate && (
                <TextField
                  inputMode="numeric"
                  label={t('assets.fields.quantity')}
                  {...text('stock.quantity')}
                />
              )}
              <TextField
                label={t('assets.fields.unit')}
                placeholder={t('assets.fields.unitPlaceholder')}
                {...text('unit')}
              />
              <TextField
                inputMode="numeric"
                label={t('assets.fields.minQuantity')}
                help={t('assets.fields.minQuantityHelp')}
                {...text('minQuantity')}
              />
            </div>
          )}
          {(!(editing && counted) || isTemplate) && (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="grid justify-items-start">
                <div className="w-full">
                  <LocationPicker
                    id={field(where).id}
                    label={t(
                      where === 'homeLocationId'
                        ? 'assets.fields.homeLocationId'
                        : 'assets.fields.location',
                    )}
                    none={t('locations.none')}
                    value={values[where]}
                    error={field(where).error}
                    onChange={(locationId) => set({ [where]: locationId } as Partial<Values>)}
                  />
                </div>
                <Button look="quiet" className="-ml-3" onClick={() => setAddingLocation(true)}>
                  <Plus aria-hidden className="size-4" />
                  {t('assets.newLocation')}
                </Button>
              </div>
              {!editing && !isTemplate && (
                <TextField
                  label={t('assets.fields.spot')}
                  placeholder={t('assets.fields.spotPlaceholder')}
                  {...text('stock.spot')}
                />
              )}
            </div>
          )}
          {!editing && !isTemplate && (
            <div className="grid gap-3">
              <p className="font-semibold">{t('files.photos')}</p>
              {photos.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {photos.map((file, index) => (
                    <ChosenPhoto
                      // biome-ignore lint/suspicious/noArrayIndexKey: two photos can have the same name
                      key={index}
                      file={file}
                      onRemove={() => setPhotos(photos.filter((photo) => photo !== file))}
                    />
                  ))}
                </ul>
              )}
              <PickFiles
                label={t('files.choosePhotos')}
                accept={PICTURES}
                disabled={form.busy}
                onPick={(files) => setPhotos([...photos, ...files])}
              />
              <UploadProgress upload={upload} />
            </div>
          )}
        </div>
      </Panel>

      {own.length > 0 && (
        <Section title={t('assets.sections.own')} open>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {own.map((item) => (
              <OwnFieldInput key={item.id} field={item} {...field(ownKey(item.id))} />
            ))}
          </div>
        </Section>
      )}

      <Section
        title={t('assets.sections.details')}
        open={filled('brand', 'model', 'serialNumber', 'tags', 'condition', 'barcode', 'assetTag')}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TextField label={t('assets.fields.brand')} {...text('brand')} />
          <TextField label={t('assets.fields.model')} {...text('model')} />
          {!isTemplate && (
            <TextField label={t('assets.fields.serialNumber')} {...text('serialNumber')} />
          )}
          <TextField label={t('assets.fields.manufacturer')} {...text('manufacturer')} />
          <TextField label={t('assets.fields.barcode')} {...text('barcode')} />
          {!isTemplate && (
            <TextField
              label={t('assets.fields.assetTag')}
              help={t('assets.fields.assetTagHelp')}
              {...text('assetTag')}
            />
          )}
          <SelectField label={t('assets.fields.condition')} {...field('condition')}>
            <option value="">{t('app.none')}</option>
            {CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {t(`assets.conditions.${condition}`)}
              </option>
            ))}
          </SelectField>
          <div className="grid gap-2">
            <TextField
              label={t('assets.fields.tags')}
              help={t('assets.fields.tagsHelp')}
              {...text('tags')}
            />
            <TagSuggestions
              all={tags.data ?? []}
              text={values.tags}
              onAdd={(next) => set({ tags: next })}
            />
          </div>
        </div>
      </Section>

      <Section
        title={t('assets.sections.ownership')}
        open={Boolean(values.ownerId) || values.coOwnerIds.length > 0}
      >
        <PersonSelect
          label={t('assets.fields.ownerId')}
          none={t('app.none')}
          {...picked('ownerId')}
        />
        {others.length > 0 && (
          <fieldset>
            <legend className="font-semibold">{t('assets.fields.coOwnerIds')}</legend>
            <div className="flex flex-wrap gap-x-6">
              {others.map((person) => (
                <CheckField
                  key={person.id}
                  label={person.name}
                  checked={values.coOwnerIds.includes(person.id)}
                  onChange={(on) =>
                    set({
                      coOwnerIds: on
                        ? [...values.coOwnerIds, person.id]
                        : values.coOwnerIds.filter((id) => id !== person.id),
                    })
                  }
                />
              ))}
            </div>
          </fieldset>
        )}
      </Section>

      <Section
        title={t('assets.sections.money')}
        open={filled(
          'purchaseDate',
          'purchasePrice',
          'retailer',
          'currentValue',
          'replacementValue',
          'depreciation.method',
          'warrantyUntil',
        )}
      >
        {counted && <p className="text-muted">{t('assets.value.together')}</p>}
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {!isTemplate && (
            <TextField
              type="date"
              label={t('assets.fields.purchaseDate')}
              {...text('purchaseDate')}
            />
          )}
          <TextField label={t('assets.fields.retailer')} {...text('retailer')} />
          <TextField
            inputMode="decimal"
            label={t('assets.fields.purchasePrice')}
            {...text('purchasePrice')}
          />
          <SelectField label={t('assets.fields.currency')} {...field('currency')}>
            {money.map(({ code, label }) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </SelectField>
          <TextField
            inputMode="decimal"
            label={t('assets.fields.currentValue')}
            {...text('currentValue')}
          />
          <TextField
            inputMode="decimal"
            label={t('assets.fields.replacementValue')}
            {...text('replacementValue')}
          />
          {!isTemplate && (
            <TextField
              type="date"
              label={t('assets.fields.warrantyUntil')}
              {...text('warrantyUntil')}
            />
          )}
          <SelectField label={t('assets.fields.depreciation')} {...field('depreciation.method')}>
            <option value="">{t('assets.value.none')}</option>
            <option value="straight">{t('assets.value.straight')}</option>
            <option value="declining">{t('assets.value.declining')}</option>
          </SelectField>
          {values['depreciation.method'] === 'straight' && (
            <TextField
              inputMode="numeric"
              label={t('assets.value.years')}
              {...text('depreciation.years')}
            />
          )}
          {values['depreciation.method'] === 'declining' && (
            <TextField
              inputMode="decimal"
              label={t('assets.value.rate')}
              {...text('depreciation.rate')}
            />
          )}
          {values['depreciation.method'] && (
            <TextField
              inputMode="decimal"
              label={t('assets.value.residual')}
              {...text('depreciation.residual')}
            />
          )}
        </div>
        {values['depreciation.method'] && !isTemplate && <Estimate values={values} />}
      </Section>

      <Section title={t('assets.sections.notes')} open={filled('description', 'notes')}>
        <TextArea label={t('assets.fields.description')} {...field('description')} />
        <TextArea label={t('assets.fields.notes')} {...field('notes')} />
      </Section>

      {!editing && !isTemplate && (
        <Panel>
          <CheckField
            label={t('privacy.field')}
            help={t('privacy.fieldHelp')}
            checked={values.isPrivate}
            onChange={(isPrivate) => set({ isPrivate })}
          />
        </Panel>
      )}
      {!editing && !isTemplate && !copying && <Similar values={values} />}
      <div className="flex flex-wrap justify-end gap-3">
        {isTemplate && editing && (
          <Button look="danger" className="mr-auto" onClick={() => askDelete(editing)}>
            {t('app.delete')}
          </Button>
        )}
        <Button look="secondary" onClick={() => window.history.back()}>
          {t('app.cancel')}
        </Button>
        {!editing && !isTemplate && (
          <Button
            type="submit"
            look="secondary"
            busy={form.busy}
            onClick={() => {
              another.current = true;
            }}
          >
            {t('app.saveAndAdd')}
          </Button>
        )}
        <Button
          type="submit"
          busy={form.busy}
          onClick={() => {
            another.current = false;
          }}
        >
          {editing ? t('app.save') : t(isTemplate ? 'templates.add' : 'assets.add')}
        </Button>
      </div>
      <LocationDialog
        editing={addingLocation ? 'new' : null}
        parentId={values[where]}
        onClose={() => setAddingLocation(false)}
        onSaved={(location) => set({ [where]: location.id } as Partial<Values>)}
      />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </form>
  );
}

/** Says what the way it loses value makes of the price, while somebody fills it in. */
function Estimate({ values }: { values: Values }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const today = useToday();
  const price = parseMoney(values.purchasePrice, values.currency);
  const how = depreciationSchema.safeParse(toDepreciation(values));
  if (!how.success || Number.isNaN(price)) return null;
  const left = estimate(
    { purchaseDate: values.purchaseDate, purchasePrice: price, depreciation: how.data },
    today,
  );
  const amount = left === null ? '' : formatMoney(left, values.currency, household.currency);
  return (
    <p className="text-muted">
      {left === null
        ? t('assets.value.needs')
        : t(values.currentValue ? 'assets.value.entered' : 'assets.value.worksOut', { amount })}
    </p>
  );
}

/** Points out what is there already, before somebody adds the same thing again. */
function Similar({ values }: { values: Values }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { path } = useCatalog();
  const { name, brand, model, serialNumber } = values;
  const asset = useSettled({ name, brand, model, serialNumber }, 500);
  const found = useQuery({
    ...queries.similar(household.id, asset),
    enabled: Boolean(asset.name.trim() || asset.serialNumber.trim()),
  });
  return (
    <div role="status">
      {found.data && found.data.length > 0 && (
        <Notice>
          <p className="font-semibold">{t('assets.similar')}</p>
          <ul>
            {found.data.map((other) => (
              <li key={other.id}>
                <Link
                  to="/assets/$assetId"
                  params={{ assetId: other.id }}
                  // What was typed so far stays where it is.
                  target="_blank"
                  className="inline-flex min-h-11 items-center underline wrap-anywhere"
                >
                  {[
                    t('assets.number', { number: other.number }),
                    other.name,
                    [other.brand, other.model].filter(Boolean).join(' '),
                    path(other.stock[0]?.locationId ?? null),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Link>
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}

/** Tags that exist already, most used first, so that nobody ends up with "tool" and "tools". */
function TagSuggestions({
  all,
  text,
  onAdd,
}: {
  all: Tag[];
  text: string;
  onAdd: (text: string) => void;
}) {
  const used = splitTags(text);
  const has = new Set(used.map(fold));
  const offered = all
    .filter((tag) => !has.has(fold(tag.name)))
    .toSorted((a, b) => b.assetCount - a.assetCount)
    .slice(0, 8);
  if (offered.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {offered.map((tag) => (
        <button
          key={tag.id}
          type="button"
          onClick={() => onAdd([...used, tag.name].join(', '))}
          className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border border-field px-3 text-sm font-semibold hover:bg-sunken"
        >
          <Plus aria-hidden className="size-3.5" />
          {tag.name}
        </button>
      ))}
    </div>
  );
}
