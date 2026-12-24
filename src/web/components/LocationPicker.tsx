import {
  Armchair,
  Box,
  Building2,
  Car,
  ChevronsUpDown,
  DoorOpen,
  House,
  Layers,
  type LucideIcon,
  MapPin,
  Package,
  Trees,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LOCATION_TYPES,
  type Location,
  type LocationType,
  locationInputSchema,
} from '../../shared/schemas.ts';
import { fold } from '../../shared/text.ts';
import { api } from '../lib/api.ts';
import { useForm } from '../lib/form.ts';
import { refresh } from '../lib/queries.ts';
import { useCatalog } from './Catalog.tsx';
import { useHousehold } from './Shell.tsx';
import {
  Button,
  Dialog,
  Field,
  Notice,
  SelectField,
  TextArea,
  TextField,
  useToast,
} from './ui.tsx';

const ICONS: Record<LocationType, LucideIcon> = {
  property: House,
  building: Building2,
  floor: Layers,
  room: DoorOpen,
  area: Trees,
  furniture: Armchair,
  shelf: Box,
  container: Package,
  vehicle: Car,
  other: MapPin,
};

export function LocationIcon({ type }: { type: LocationType }) {
  const Icon = ICONS[type];
  return <Icon aria-hidden className="size-5 shrink-0 text-muted" />;
}

const SHOWN = 100;

/** Locations whose name has every word, each found anywhere along the way to it. */
export function useLocationSearch(text: string) {
  const { inside, path } = useCatalog();
  const all = useMemo(() => {
    const found: { location: Location; depth: number; path: string; folded: string }[] = [];
    const add = (parentId: string | null, depth: number) => {
      for (const location of inside(parentId)) {
        const full = path(location.id) ?? '';
        found.push({ location, depth, path: full, folded: fold(full) });
        add(location.id, depth + 1);
      }
    };
    add(null, 0);
    return found;
  }, [inside, path]);
  const words = fold(text).split(/\s+/).filter(Boolean);
  return all.filter(({ folded }) => words.every((word) => folded.includes(word)));
}

/** A field that opens the list of locations, with a search box for when there are many. */
export function LocationPicker({
  id,
  label,
  value,
  onChange,
  none,
  error,
  help,
  without,
}: {
  id: string;
  label: string;
  value: string | null;
  onChange: (locationId: string | null) => void;
  /** What choosing nothing is called here. */
  none: string;
  error?: string | undefined;
  help?: string;
  /** Leaves out this location and everything inside it. */
  without?: string | undefined;
}) {
  const { t } = useTranslation();
  const { path } = useCatalog();
  const [open, setOpen] = useState(false);
  const shown = path(value) ?? none;
  const choose = (locationId: string | null) => {
    onChange(locationId);
    setOpen(false);
  };
  return (
    <Field id={id} label={label} help={help} error={error}>
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-label={`${label}: ${shown}`}
        aria-describedby={error ? `${id}-error` : help ? `${id}-help` : undefined}
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-field bg-panel px-3 py-2 text-left"
      >
        <span className={value ? 'wrap-anywhere' : 'text-muted'}>{shown}</span>
        <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('locations.chooseTitle')}>
        <Choices value={value} none={none} without={without} onChoose={choose} />
      </Dialog>
    </Field>
  );
}

function Choices({
  value,
  none,
  without,
  onChoose,
}: {
  value: string | null;
  none: string;
  without?: string | undefined;
  onChoose: (locationId: string | null) => void;
}) {
  const { t } = useTranslation();
  const { trail } = useCatalog();
  const [text, setText] = useState('');
  const found = useLocationSearch(text).filter(
    ({ location }) => !without || !trail(location.id).some((l) => l.id === without),
  );
  const row =
    'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-sunken aria-pressed:bg-brand-soft aria-pressed:text-brand-ink';
  return (
    <>
      <TextField
        id="location-search"
        type="search"
        label={t('locations.search')}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <ul className="-mx-2">
        {!text && (
          <li>
            <button
              type="button"
              className={row}
              aria-pressed={value === null}
              onClick={() => onChoose(null)}
            >
              {none}
            </button>
          </li>
        )}
        {found.slice(0, SHOWN).map(({ location, depth, path }) => (
          <li key={location.id}>
            <button
              type="button"
              className={row}
              aria-pressed={value === location.id}
              aria-label={path}
              onClick={() => onChoose(location.id)}
              // Deep levels stop moving right, or their names would leave a phone's screen.
              style={text ? undefined : { paddingLeft: `${0.75 + Math.min(depth, 6) * 1.25}rem` }}
            >
              <LocationIcon type={location.type} />
              <span className="wrap-anywhere">{text ? path : location.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="text-muted">
        {found.length === 0 && text && t('locations.noMatch')}
        {found.length > SHOWN && t('locations.more', { count: SHOWN })}
      </p>
    </>
  );
}

/** What is most often found inside each kind, to save a choice. */
const USUALLY_INSIDE: Record<LocationType, LocationType> = {
  property: 'room',
  building: 'room',
  floor: 'room',
  room: 'furniture',
  area: 'container',
  furniture: 'shelf',
  shelf: 'container',
  container: 'container',
  vehicle: 'container',
  other: 'other',
};

export function LocationDialog({
  editing,
  parentId = null,
  onClose,
  onSaved,
}: {
  /** The location to change, "new" to add one, or null to stay closed. */
  editing: Location | 'new' | null;
  parentId?: string | null;
  onClose: () => void;
  onSaved?: (location: Location) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={editing !== null}
      onClose={onClose}
      title={
        editing && editing !== 'new'
          ? t('locations.edit', { name: editing.name })
          : t('locations.add')
      }
    >
      {editing && (
        <LocationForm
          location={editing === 'new' ? null : editing}
          parentId={parentId}
          onSaved={(saved) => {
            onSaved?.(saved);
            onClose();
          }}
        />
      )}
    </Dialog>
  );
}

function LocationForm({
  location,
  parentId,
  onSaved,
}: {
  location: Location | null;
  parentId: string | null;
  onSaved: (location: Location) => void;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const { locations } = useCatalog();
  const toast = useToast();
  const another = useRef(false);
  const usual = (inside: string | null): LocationType => {
    const parent = locations.find((l) => l.id === inside);
    return parent ? USUALLY_INSIDE[parent.type] : 'property';
  };
  const [typeChosen, setTypeChosen] = useState(location !== null);
  const path = `/households/${household.id}/locations`;
  const form = useForm({
    schema: locationInputSchema,
    initial: {
      name: location?.name ?? '',
      type: (location?.type ?? usual(parentId)) as string,
      parentId: location ? location.parentId : parentId,
      description: location?.description ?? '',
    },
    onSubmit: async (values) => {
      const saved = location
        ? await api.put<Location>(`${path}/${location.id}`, {
            ...values,
            version: location.version,
          })
        : await api.post<Location>(path, values);
      await refresh(['household', household.id]);
      toast(location ? t('app.saved') : t('locations.added', { name: values.name }));
      if (another.current) {
        form.reset({ ...form.values, name: '', description: '' });
        document.getElementById(form.field('name').id)?.focus();
      } else onSaved(saved);
    },
  });
  const parent = form.field('parentId');
  const type = form.field('type');
  return (
    <form
      onSubmit={(event) => {
        // This form can open from inside another one, which must not be sent along with it.
        event.stopPropagation();
        void form.submit(event);
      }}
      noValidate
      className="grid gap-4"
    >
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <TextField
        label={t('locations.name')}
        placeholder={t('locations.namePlaceholder')}
        autoComplete="off"
        {...form.field('name')}
      />
      <LocationPicker
        id={parent.id}
        label={t('locations.parent')}
        none={t('locations.top')}
        value={form.values.parentId}
        error={parent.error}
        without={location?.id}
        onChange={(next) =>
          form.set({ parentId: next, ...(!typeChosen && { type: usual(next) as string }) })
        }
      />
      <SelectField
        label={t('locations.type')}
        {...type}
        onChange={(event) => {
          setTypeChosen(true);
          type.onChange(event);
        }}
      >
        {LOCATION_TYPES.map((kind) => (
          <option key={kind} value={kind}>
            {t(`locations.types.${kind}`)}
          </option>
        ))}
      </SelectField>
      <TextArea label={t('locations.description')} rows={2} {...form.field('description')} />
      <div className="flex flex-wrap justify-end gap-3">
        {!location && (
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
          {location ? t('app.save') : t('locations.add')}
        </Button>
      </div>
    </form>
  );
}
