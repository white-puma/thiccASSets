import { useQuery } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type Asset,
  type AssetInput,
  assetInputSchema,
  CONDITIONS,
  createAssetSchema,
  type Tag,
  TRACKING,
  type Tracking,
} from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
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
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Button,
  CheckField,
  LoadFailed,
  Loading,
  Notice,
  Panel,
  Section,
  SelectField,
  TextArea,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useForm } from '../lib/form.ts';
import { moneyText, parseMoney } from '../lib/money.ts';
import { queries, refresh } from '../lib/queries.ts';
import { currencies } from '../lib/regional.ts';

const newRoute = getRouteApi('/inside/catalog/assets/new');
const editRoute = getRouteApi('/inside/catalog/assets/$assetId/edit');

export function NewAssetPage() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { copy, locationId } = newRoute.useSearch();
  const source = useQuery({ ...queries.asset(household.id, copy ?? ''), enabled: Boolean(copy) });
  if (copy && source.isPending) return <Loading />;
  if (source.error) return <LoadFailed error={source.error} retry={source.refetch} />;
  return (
    <>
      <PageTitle
        title={source.data ? t('assets.copyTitle', { name: source.data.name }) : t('assets.new')}
      />
      <AssetForm source={source.data ?? null} startIn={locationId ?? null} />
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
      <AssetForm editing={opened} source={opened} startIn={null} />
    </>
  );
}

/** What the form holds: text as it was typed, turned into an asset by `toAsset`. */
function startValues(source: Asset | null, copying: boolean, startIn: string | null, own: string) {
  const currency = source?.currency ?? own;
  const price = (amount: number | null | undefined) => moneyText(amount ?? null, currency);
  const place = source?.stock[0];
  // A copy is another thing of the same kind, so it cannot have the same serial number.
  const unique = (text: string | undefined) => (copying ? '' : (text ?? ''));
  return {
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
    tags: source?.tags.join(', ') ?? '',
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
    warrantyUntil: source?.warrantyUntil ?? '',
    disposedOn: source?.disposedOn ?? '',
    disposalValue: price(source?.disposalValue),
    notes: source?.notes ?? '',
    'stock.locationId': startIn ?? source?.homeLocationId ?? place?.locationId ?? null,
    'stock.quantity': '1',
    'stock.spot': '',
  };
}
type Values = ReturnType<typeof startValues>;

/** An empty box is not a zero. */
const whole = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));

export const splitTags = (text: string) =>
  text
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

function toAsset(values: Values) {
  const price = (text: string) => parseMoney(text, values.currency);
  const counted = values.tracking === 'quantity';
  return {
    ...values,
    condition: values.condition || null,
    tags: splitTags(values.tags),
    minQuantity: counted && values.minQuantity.trim() ? whole(values.minQuantity) : null,
    homeLocationId: counted ? null : values.homeLocationId,
    purchaseDate: values.purchaseDate || null,
    purchasePrice: price(values.purchasePrice),
    currentValue: price(values.currentValue),
    replacementValue: price(values.replacementValue),
    warrantyUntil: values.warrantyUntil || null,
    disposedOn: values.disposedOn || null,
    disposalValue: price(values.disposalValue),
    stock: {
      locationId: values['stock.locationId'],
      quantity: counted ? whole(values['stock.quantity']) : 1,
      spot: values['stock.spot'],
    },
  };
}

function AssetForm({
  editing = null,
  source,
  startIn,
}: {
  /** The asset to change. Without one, this adds a new asset. */
  editing?: Asset | null;
  /** Where the first values come from: the asset itself, or the one that is copied. */
  source: Asset | null;
  startIn: string | null;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { statuses, people } = useCatalog();
  const navigate = useNavigate();
  const toast = useToast();
  const tags = useQuery(queries.tags(household.id));
  const money = useMemo(currencies, []);
  const another = useRef(false);
  const [addingLocation, setAddingLocation] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const upload = useUpload();
  const path = `/households/${household.id}/assets`;

  const form = useForm({
    schema: editing ? assetInputSchema : createAssetSchema,
    initial: startValues(source, !editing, startIn, household.currency),
    prepare: toAsset,
    onSubmit: async (values: AssetInput) => {
      const saved = editing
        ? await api.put<Asset>(`${path}/${editing.id}`, { ...values, version: editing.version })
        : await api.post<Asset>(path, values);
      if (photos.length > 0) {
        await upload.send(saved.id, photos, 'photo');
        setPhotos([]);
      }
      toast(editing ? t('app.saved') : t('assets.created', { name: saved.name }));
      if (another.current) {
        const { name: _, assetTag: __, serialNumber: ___, barcode: ____, ...kept } = form.values;
        form.reset({ ...kept, name: '', assetTag: '', serialNumber: '', barcode: '' });
        document.getElementById(form.field('name').id)?.focus();
        window.scrollTo({ top: 0 });
      } else await navigate({ to: '/assets/$assetId', params: { assetId: saved.id } });
      await refresh(['household', household.id]);
    },
  });
  const { values, field, set } = form;
  const picked = (name: 'categoryId' | 'statusId' | 'ownerId') => {
    const { id, error } = field(name);
    return { id, error, value: values[name], onChange: (v: string | null) => set({ [name]: v }) };
  };
  const counted = values.tracking === 'quantity';
  const status = statuses.find((s) => s.id === values.statusId) ?? statuses[0];
  const others = people.filter((p) => p.id !== values.ownerId);
  const where = editing ? 'homeLocationId' : 'stock.locationId';
  const text = (name: Parameters<typeof field>[0]) => ({ autoComplete: 'off', ...field(name) });
  const filled = (...names: (keyof Values)[]) => names.some((name) => values[name]?.length);

  return (
    <form onSubmit={form.submit} noValidate className="grid gap-6">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <Panel title={t('assets.sections.basics')}>
        <div className="grid gap-4">
          <TextField
            label={t('assets.fields.name')}
            placeholder={t('assets.fields.namePlaceholder')}
            {...text('name')}
          />
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <CategorySelect none={t('app.none')} {...picked('categoryId')} />
            <StatusSelect {...picked('statusId')} value={status?.id ?? null} />
          </div>
          {status?.isGone && (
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
          <fieldset>
            <legend className="mb-1 font-semibold">{t('assets.fields.tracking')}</legend>
            <div className="flex flex-wrap gap-x-6">
              {TRACKING.map((kind) => (
                <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="radio"
                    name="tracking"
                    checked={values.tracking === kind}
                    onChange={() => set({ tracking: kind })}
                    className="size-5 accent-brand"
                  />
                  {t(`assets.tracking.${kind}`)}
                </label>
              ))}
            </div>
            {field('tracking').error && (
              <p className="text-sm font-semibold text-danger">{field('tracking').error}</p>
            )}
          </fieldset>
          {counted && (
            <div className="grid items-start gap-4 sm:grid-cols-3">
              {!editing && (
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
          {!(editing && counted) && (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="grid justify-items-start">
                <div className="w-full">
                  <LocationPicker
                    id={field(where).id}
                    label={t(editing ? 'assets.fields.homeLocationId' : 'assets.fields.location')}
                    none={t('locations.none')}
                    value={values[where]}
                    error={field(where).error}
                    onChange={(locationId) => set({ [where]: locationId })}
                  />
                </div>
                <Button look="quiet" className="-ml-3" onClick={() => setAddingLocation(true)}>
                  <Plus aria-hidden className="size-4" />
                  {t('assets.newLocation')}
                </Button>
              </div>
              {!editing && (
                <TextField
                  label={t('assets.fields.spot')}
                  placeholder={t('assets.fields.spotPlaceholder')}
                  {...text('stock.spot')}
                />
              )}
            </div>
          )}
          {!editing && (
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

      <Section
        title={t('assets.sections.details')}
        open={filled('brand', 'model', 'serialNumber', 'tags', 'condition', 'barcode', 'assetTag')}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TextField label={t('assets.fields.brand')} {...text('brand')} />
          <TextField label={t('assets.fields.model')} {...text('model')} />
          <TextField label={t('assets.fields.serialNumber')} {...text('serialNumber')} />
          <TextField label={t('assets.fields.manufacturer')} {...text('manufacturer')} />
          <TextField label={t('assets.fields.barcode')} {...text('barcode')} />
          <TextField
            label={t('assets.fields.assetTag')}
            help={t('assets.fields.assetTagHelp')}
            {...text('assetTag')}
          />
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
          'warrantyUntil',
        )}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <TextField
            type="date"
            label={t('assets.fields.purchaseDate')}
            {...text('purchaseDate')}
          />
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
          <TextField
            type="date"
            label={t('assets.fields.warrantyUntil')}
            {...text('warrantyUntil')}
          />
        </div>
      </Section>

      <Section title={t('assets.sections.notes')} open={filled('description', 'notes')}>
        <TextArea label={t('assets.fields.description')} {...field('description')} />
        <TextArea label={t('assets.fields.notes')} {...field('notes')} />
      </Section>

      <div className="flex flex-wrap justify-end gap-3">
        <Button look="secondary" onClick={() => window.history.back()}>
          {t('app.cancel')}
        </Button>
        {!editing && (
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
          {editing ? t('app.save') : t('assets.add')}
        </Button>
      </div>
      <LocationDialog
        editing={addingLocation ? 'new' : null}
        parentId={values[where]}
        onClose={() => setAddingLocation(false)}
        onSaved={(location) => set({ [where]: location.id })}
      />
    </form>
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
