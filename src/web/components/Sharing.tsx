import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssetSummary, Member, Share } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { errorText } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';
import { AssetChooser } from './AssetChooser.tsx';
import { CatalogProvider, useCatalog } from './Catalog.tsx';
import { LocationPicker } from './LocationPicker.tsx';
import { useHousehold } from './Shell.tsx';
import { Button, buttonClass, CheckField, Dialog, Loading, useToast } from './ui.tsx';

type Target = { assetId: string } | { locationId: string };

/** What each guest sees, with a way to change it. Says what went wrong by itself. */
export function useShares() {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const toast = useToast();
  const path = `/households/${household.id}/shares`;
  const shares = useQuery({ ...queries.shares(household.id), enabled: can('guests.share') });
  const [busy, setBusy] = useState(false);

  async function change(work: () => Promise<unknown>, message: string) {
    setBusy(true);
    try {
      await work();
      toast(message);
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await refresh(['household', household.id]);
    setBusy(false);
  }
  return {
    shares: shares.data,
    busy,
    add: ({ id: memberId, name: guest }: Member, target: Target, name: string) =>
      change(() => api.post(path, { memberId, ...target }), t('sharing.shared', { guest, name })),
    remove: ({ name: guest }: Member, { id, name }: Share) =>
      change(() => api.delete(`${path}/${id}`), t('sharing.unshared', { guest, name })),
  };
}

/** For one asset or location: which guests see it. */
export function ShareDialog({
  open,
  onClose,
  name,
  kept,
  ...target
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  /** The locations that this is in. Sharing one of those shares this as well. */
  kept: (string | null)[];
} & Target) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('sharing.title', { name })}
      text={t('assetId' in target ? 'sharing.assetText' : 'sharing.locationText')}
    >
      <Guests name={name} kept={kept} target={target} />
      <Button look="secondary" className="justify-self-end" onClick={onClose}>
        {t('sharing.done')}
      </Button>
    </Dialog>
  );
}

function Guests({ name, kept, target }: { name: string; kept: (string | null)[]; target: Target }) {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const { trail } = useCatalog();
  const members = useQuery(queries.members(household.id));
  const { shares, busy, add, remove } = useShares();
  /** Whose box somebody just used. It shows what it will be, without waiting for the server. */
  const [changing, setChanging] = useState<string | null>(null);
  if (!members.data || !shares) return <Loading />;
  const guests = members.data.filter((member) => member.role === 'guest');
  if (guests.length === 0) {
    return (
      <div className="grid justify-items-start gap-3">
        <p>
          {t('sharing.noGuests')} {!can('members.manage') && t('sharing.askAdmin')}
        </p>
        {can('members.manage') && (
          <Link to="/settings/members" className={buttonClass()}>
            {t('sharing.invite')}
          </Link>
        )}
      </div>
    );
  }
  const around = new Map(kept.flatMap(trail).map((location) => [location.id, location.name]));
  return (
    <ul>
      {guests.map((guest) => {
        const own = shares.filter((share) => share.memberId === guest.id);
        const share = own.find((s) =>
          'assetId' in target ? s.assetId === target.assetId : s.locationId === target.locationId,
        );
        const through = own.find((s) => s.locationId && around.has(s.locationId));
        return (
          <li key={guest.id}>
            <CheckField
              label={guest.name}
              help={through && t('sharing.through', { location: through.name })}
              checked={(share !== undefined) !== (busy && changing === guest.id)}
              aria-disabled={busy}
              onChange={() => {
                if (busy) return;
                setChanging(guest.id);
                void (share ? remove(guest, share) : add(guest, target, name));
              }}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** For one guest: everything they see. */
export function GuestAccess({ guest, onClose }: { guest: Member | null; onClose: () => void }) {
  return (
    guest && (
      <CatalogProvider>
        <Access guest={guest} onClose={onClose} />
      </CatalogProvider>
    )
  );
}

function Access({ guest, onClose }: { guest: Member; onClose: () => void }) {
  const { t } = useTranslation();
  const { path } = useCatalog();
  const { shares = [], busy, add, remove } = useShares();
  const [choosing, setChoosing] = useState(false);
  const own = shares.filter((share) => share.memberId === guest.id);
  const chosen = own.flatMap((share) => (share.assetId ? [{ id: share.assetId }] : []));
  const toggle = async (asset: AssetSummary, isIn: boolean) => {
    const share = own.find((s) => s.assetId === asset.id);
    if (isIn) await add(guest, { assetId: asset.id }, asset.name);
    else if (share) await remove(guest, share);
  };
  if (choosing) {
    return (
      <AssetChooser
        open
        onClose={() => setChoosing(false)}
        title={t('sharing.addAssets')}
        chosen={chosen}
        onToggle={toggle}
      />
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('sharing.sees', { name: guest.name })}
      text={t('sharing.seesText')}
    >
      {own.length === 0 ? (
        <p className="font-semibold">{t('sharing.nothing')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {own.map((share) => (
            <li key={share.id} className="flex min-h-14 items-center gap-3 py-1">
              <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                {path(share.locationId) ?? share.name}
              </span>
              <button
                type="button"
                aria-label={t('sharing.remove', { name: share.name })}
                aria-disabled={busy}
                onClick={() => !busy && remove(guest, share)}
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
              >
                <X aria-hidden className="size-5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <LocationPicker
        id="share-location"
        label={t('sharing.addLocation')}
        none={t('app.choose')}
        value={null}
        onChange={(locationId) => {
          if (!locationId) return;
          void add(guest, { locationId }, path(locationId) ?? '');
        }}
      />
      <div className="flex flex-wrap justify-between gap-3">
        <Button look="secondary" onClick={() => setChoosing(true)}>
          {t('sharing.addAssets')}
        </Button>
        <Button onClick={onClose}>{t('sharing.done')}</Button>
      </div>
    </Dialog>
  );
}
