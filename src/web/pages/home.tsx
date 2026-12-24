import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AssetRow } from '../components/AssetList.tsx';
import { CatalogProvider, useCatalog } from '../components/Catalog.tsx';
import { NewHousehold } from '../components/NewHousehold.tsx';
import { SearchField } from '../components/SearchField.tsx';
import { PageTitle, useHousehold, useHouseholdState } from '../components/Shell.tsx';
import { Panel } from '../components/ui.tsx';
import { queries, useMe } from '../lib/queries.ts';
import { SharedWithMe } from './shared.tsx';

export function HomePage() {
  const { t } = useTranslation();
  const me = useMe();
  const { current, choose } = useHouseholdState();
  return (
    <>
      <PageTitle title={t('home.greeting', { name: me.name })} />
      {!current ? (
        <Panel
          title={t('home.none')}
          intro={t(me.canCreateHouseholds ? 'home.noneCreate' : 'home.noneText')}
          action={<NewHousehold onCreated={({ id }) => choose(id)} />}
        />
      ) : current.can('assets.read') ? (
        <CatalogProvider>
          <Overview />
        </CatalogProvider>
      ) : (
        <SharedWithMe key={current.household.id} />
      )}
    </>
  );
}

function Overview() {
  const { t } = useTranslation();
  const me = useMe();
  const { household, can } = useHousehold();
  const { locations, people } = useCatalog();
  const members = useQuery(queries.members(household.id));
  const newest = useQuery(queries.newestAssets(household.id));
  const backups = useQuery({ ...queries.backups, enabled: me.isSystemAdmin });

  const memberCount = members.data?.length ?? 0;
  const assetCount = newest.data?.total ?? 0;
  const steps = [
    {
      show: can('assets.write'),
      done: locations.length > 0,
      to: '/locations',
      title: t('home.addLocation'),
      text: t('home.addLocationText'),
    },
    {
      show: can('assets.write'),
      done: assetCount > 0,
      to: '/assets/new',
      title: t('home.addAsset'),
      text: t('home.addAssetText'),
    },
    {
      show: can('people.write'),
      done: people.length > memberCount,
      to: '/people',
      title: t('home.addPeople'),
      text: t('home.addPeopleText'),
    },
    {
      show: can('members.manage'),
      done: memberCount > 1,
      to: '/settings/members',
      title: t('home.invite'),
      text: t('home.inviteText'),
    },
    {
      show: me.isSystemAdmin,
      done: (backups.data?.backups.length ?? 0) > 0,
      to: '/server/backups',
      title: t('home.backup'),
      text: t('home.backupText'),
    },
  ].filter((step) => step.show);
  const loaded = members.data && newest.data && (!me.isSystemAdmin || backups.data);

  return (
    <div className="grid gap-6">
      <Panel title={household.name}>
        <div className="grid gap-4">
          {loaded && (
            <p>
              {[
                t('home.assets', { count: assetCount }),
                t('home.locations', { count: locations.length }),
                t('home.people', { count: people.length }),
              ].join(' · ')}
            </p>
          )}
          {assetCount > 0 && <Find />}
        </div>
      </Panel>
      {loaded && steps.some((step) => !step.done) && (
        <Panel title={t('home.startTitle')}>
          <ul className="divide-y divide-line">
            {steps.map(({ to, title, text, done }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="-mx-2 flex items-center gap-4 rounded-lg px-2 py-3 hover:bg-sunken"
                >
                  <span className="grid flex-1 gap-0.5">
                    <span className="font-semibold">{title}</span>
                    <span className="text-muted">{text}</span>
                  </span>
                  {done ? (
                    <span className="flex items-center gap-1.5 font-semibold text-good">
                      <CircleCheck aria-hidden className="size-5" />
                      {t('home.done')}
                    </span>
                  ) : (
                    <ArrowRight aria-hidden className="size-5 text-muted" />
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {newest.data && newest.data.assets.length > 0 && (
        <Panel title={t('home.recent')}>
          <ul className="-my-3 divide-y divide-line">
            {newest.data.assets.map((asset) => (
              <AssetRow key={asset.id} asset={asset} />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Find() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  return (
    <SearchField
      value={text}
      onChange={setText}
      onSubmit={() => navigate({ to: '/assets', search: { q: text.trim() || undefined } })}
    />
  );
}
