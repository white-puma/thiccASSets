import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Location } from '../../shared/schemas.ts';
import { AssetList } from '../components/AssetList.tsx';
import { useCatalog } from '../components/Catalog.tsx';
import { LocationDialog, LocationIcon, useLocationSearch } from '../components/LocationPicker.tsx';
import { ShareDialog } from '../components/Sharing.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Button,
  buttonClass,
  CheckField,
  type Confirmation,
  ConfirmDialog,
  Panel,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { refresh } from '../lib/queries.ts';

/** Remembered while the app is open, so that coming back shows the tree as it was. */
const opened = new Set<string>();

export function LocationsPage() {
  const { t } = useTranslation();
  const { can } = useHousehold();
  const { locations, inside } = useCatalog();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  return (
    <>
      <PageTitle title={t('locations.title')}>
        {can('assets.write') && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-5" />
            {t('locations.add')}
          </Button>
        )}
      </PageTitle>
      <p className="-mt-3 mb-6 max-w-prose text-muted">{t('locations.intro')}</p>
      {locations.length === 0 ? (
        <Panel title={t('locations.empty')} intro={t('locations.emptyText')} />
      ) : (
        <Panel>
          <div className="grid gap-4">
            <TextField
              id="find-location"
              type="search"
              label={t('locations.search')}
              autoComplete="off"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            {text.trim() ? (
              <Found text={text} />
            ) : (
              <ul>
                {inside(null).map((location) => (
                  <Branch key={location.id} location={location} level={0} />
                ))}
              </ul>
            )}
          </div>
        </Panel>
      )}
      <LocationDialog editing={adding ? 'new' : null} onClose={() => setAdding(false)} />
    </>
  );
}

function Found({ text }: { text: string }) {
  const { t } = useTranslation();
  const found = useLocationSearch(text);
  return (
    <>
      <ul>
        {found.slice(0, 100).map(({ location, path }) => (
          <li key={location.id}>
            <LocationLink location={location} text={path} />
          </li>
        ))}
      </ul>
      <p role="status" className="text-muted">
        {found.length === 0 && t('locations.noMatch')}
        {found.length > 100 && t('locations.more', { count: 100 })}
      </p>
    </>
  );
}

function LocationLink({ location, text }: { location: Location; text?: string }) {
  const { t } = useTranslation();
  const { totalIn } = useCatalog();
  const total = totalIn(location.id);
  return (
    <Link
      to="/locations/$locationId"
      params={{ locationId: location.id }}
      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 hover:bg-sunken"
    >
      <LocationIcon type={location.type} />
      <span className="min-w-0 flex-1 font-semibold wrap-anywhere">{text ?? location.name}</span>
      {total > 0 && (
        <span className="shrink-0 text-sm text-muted">
          <span aria-hidden>{total}</span>
          <span className="sr-only">{t('locations.assetCount', { count: total })}</span>
        </span>
      )}
    </Link>
  );
}

function Branch({ location, level }: { location: Location; level: number }) {
  const { t } = useTranslation();
  const { inside } = useCatalog();
  const children = inside(location.id);
  const [open, setOpen] = useState(level === 0 || opened.has(location.id));
  const toggle = () => {
    if (open) opened.delete(location.id);
    else opened.add(location.id);
    setOpen(!open);
  };
  return (
    <li>
      <div className="flex items-center">
        {children.length > 0 ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={t(open ? 'locations.close' : 'locations.open', { name: location.name })}
            onClick={toggle}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
          >
            <ChevronRight
              aria-hidden
              className={`size-5 transition-transform ${open ? 'rotate-90' : ''}`}
            />
          </button>
        ) : (
          <span aria-hidden className="w-11 shrink-0" />
        )}
        <LocationLink location={location} />
      </div>
      {open && children.length > 0 && (
        // Deep levels stop moving right, or their names would leave a phone's screen.
        <ul className={level < 6 ? 'ml-5 border-l border-line' : 'border-l border-line'}>
          {children.map((child) => (
            <Branch key={child.id} location={child} level={level + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

// One location ----------------------------------------------------------------

const route = getRouteApi('/inside/catalog/locations/$locationId');

export function LocationPage() {
  const { t } = useTranslation();
  const { locationId } = route.useParams();
  const { household, can } = useHousehold();
  const { locations, inside, trail, path, totalIn } = useCatalog();
  const navigate = useNavigate();
  const toast = useToast();
  const [editing, setEditing] = useState<Location | 'new' | null>(null);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [deep, setDeep] = useState(true);
  const [sharing, setSharing] = useState(false);
  const location = locations.find((l) => l.id === locationId);
  if (!location) {
    return (
      <>
        <PageTitle title={t('locations.notFound')} />
        <Link to="/locations" className={buttonClass()}>
          {t('locations.title')}
        </Link>
      </>
    );
  }
  const { name, parentId } = location;
  const children = inside(locationId);
  const above = trail(parentId);

  const askDelete = () =>
    setConfirming({
      title: t('locations.deleteTitle', { name }),
      text: parentId
        ? t('locations.deleteText', { parent: path(parentId) ?? '' })
        : t('locations.deleteTextTop'),
      action: t('locations.delete'),
      danger: true,
      run: async () => {
        await api.delete(`/households/${household.id}/locations/${locationId}`);
        // Leave first, so that this page does not say that the location no longer exists.
        await (parentId
          ? navigate({ to: '/locations/$locationId', params: { locationId: parentId } })
          : navigate({ to: '/locations' }));
        await refresh(['household', household.id]);
        toast(t('locations.deleted', { name }));
      },
    });

  return (
    <>
      <LocationTrail locations={above} />
      <PageTitle title={name}>
        {can('assets.write') && (
          <div className="flex flex-wrap gap-3">
            <Button look="secondary" onClick={() => setEditing(location)}>
              {t('app.edit')}
            </Button>
            {can('guests.share') && (
              <Button look="secondary" onClick={() => setSharing(true)}>
                {t('sharing.share')}
              </Button>
            )}
            <Button look="danger" onClick={askDelete}>
              {t('locations.delete')}
            </Button>
          </div>
        )}
      </PageTitle>
      <div className="grid gap-6">
        <p className="-mt-3 flex items-center gap-2 text-muted">
          <LocationIcon type={location.type} />
          {t(`locations.types.${location.type}`)}
        </p>
        {location.description && (
          <p className="max-w-prose whitespace-pre-line">{location.description}</p>
        )}
        {(children.length > 0 || can('assets.write')) && (
          <Panel
            title={t('locations.inside', { name })}
            action={
              can('assets.write') && (
                <Button look="secondary" onClick={() => setEditing('new')}>
                  <Plus aria-hidden className="size-5" />
                  {t('locations.addInside')}
                </Button>
              )
            }
          >
            {children.length > 0 && (
              <ul className="-mx-2">
                {children.map((child) => (
                  <li key={child.id}>
                    <LocationLink location={child} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
        <Panel
          title={t('locations.assets')}
          action={
            can('assets.write') && (
              <Link to="/assets/new" search={{ locationId }} className={buttonClass('secondary')}>
                <Plus aria-hidden className="size-5" />
                {t('assets.addHere')}
              </Link>
            )
          }
        >
          {children.length > 0 && totalIn(locationId) > location.assetCount && (
            <CheckField label={t('assets.inside')} checked={deep} onChange={setDeep} />
          )}
          <AssetList
            key={locationId}
            filters={{ locationId, inside: deep }}
            empty={<p className="text-muted">{t('assets.empty')}</p>}
          />
        </Panel>
      </div>
      <LocationDialog editing={editing} parentId={locationId} onClose={() => setEditing(null)} />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
      <ShareDialog
        open={sharing}
        onClose={() => setSharing(false)}
        name={name}
        locationId={locationId}
        kept={[parentId]}
      />
    </>
  );
}

/** The way from the outermost location to here, each step a link. */
export function LocationTrail({ locations }: { locations: Location[] }) {
  const { t } = useTranslation();
  if (locations.length === 0) return null;
  return (
    <nav aria-label={t('locations.trail')} className="mb-2">
      <ol className="flex flex-wrap items-center gap-x-1">
        {locations.map((location, index) => (
          <li key={location.id} className="flex items-center gap-1">
            {index > 0 && <ChevronRight aria-hidden className="size-4 text-muted" />}
            <Link
              to="/locations/$locationId"
              params={{ locationId: location.id }}
              className="inline-flex min-h-8 items-center font-semibold text-brand-ink underline wrap-anywhere"
            >
              {location.name}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
