import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight, CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageTitle, useHousehold, useHouseholdState } from '../components/Shell.tsx';
import { Panel } from '../components/ui.tsx';
import { queries, useMe } from '../lib/queries.ts';

export function HomePage() {
  const { t } = useTranslation();
  const me = useMe();
  const { current } = useHouseholdState();
  return (
    <>
      <PageTitle title={t('home.greeting', { name: me.name })} />
      {!current ? (
        <Panel title={t('home.none')} intro={t('home.noneText')} />
      ) : current.can('people.read') ? (
        <Overview />
      ) : (
        <Panel title={current.household.name} intro={t('home.guest')} />
      )}
    </>
  );
}

function Overview() {
  const { t } = useTranslation();
  const me = useMe();
  const { household, can } = useHousehold();
  const members = useQuery(queries.members(household.id));
  const people = useQuery(queries.people(household.id));
  const backups = useQuery({ ...queries.backups, enabled: me.isSystemAdmin });

  const memberCount = members.data?.length ?? 0;
  const peopleCount = people.data?.length ?? 0;
  const steps = [
    {
      show: can('people.write'),
      done: peopleCount > memberCount,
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
  const loaded = members.data && people.data && (!me.isSystemAdmin || backups.data);

  return (
    <div className="grid gap-6">
      <Panel title={household.name} intro={t('home.scope')}>
        {loaded && (
          <p className="font-semibold">
            {t('home.members', { count: memberCount })}
            <span aria-hidden className="mx-2 text-muted">
              ·
            </span>
            {t('home.people', { count: peopleCount })}
          </p>
        )}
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
    </div>
  );
}
