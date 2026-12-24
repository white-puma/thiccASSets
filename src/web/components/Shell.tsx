import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { Ellipsis, House, LogOut, MapPin, Package, Server, Settings, Users } from 'lucide-react';
import { createContext, type ReactNode, use, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Capability, type Role, roleCan } from '../../shared/access.ts';
import type { Household } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { errorText } from '../lib/form.ts';
import { queryClient, useMe } from '../lib/queries.ts';
import { applyTheme } from '../lib/theme.ts';
import { cx, Menu, useToast } from './ui.tsx';

interface Current {
  household: Household;
  role: Role;
  can: (capability: Capability) => boolean;
}
interface HouseholdState {
  current: Current | null;
  choose: (id: string) => void;
}

const HouseholdContext = createContext<HouseholdState>({ current: null, choose: () => {} });
export const useHouseholdState = () => use(HouseholdContext);

/** For pages that only make sense inside a household. */
export function useHousehold(): Current {
  const { current } = useHouseholdState();
  if (!current) throw new Error('This page needs a household');
  return current;
}

const remembered = () => {
  try {
    return localStorage.getItem('household');
  } catch {
    return null;
  }
};

function HouseholdProvider({ children }: { children: ReactNode }) {
  const { memberships } = useMe();
  const [chosen, setChosen] = useState(remembered);
  const value = useMemo<HouseholdState>(() => {
    const found = memberships.find((m) => m.household.id === chosen) ?? memberships[0];
    return {
      current: found ? { ...found, can: (capability) => roleCan(found.role, capability) } : null,
      choose(id) {
        setChosen(id);
        try {
          localStorage.setItem('household', id);
        } catch {
          // Not remembered next time, which is only a small inconvenience.
        }
      },
    };
  }, [memberships, chosen]);
  return <HouseholdContext value={value}>{children}</HouseholdContext>;
}

export function Wordmark({ large = false }: { large?: boolean }) {
  return (
    <span className="flex items-center gap-2 font-extrabold tracking-tight">
      <img src="/logo.svg" alt="" className={large ? 'size-14' : 'size-9'} />
      <span className={large ? 'text-3xl' : 'text-xl'}>ThiccASSets</span>
    </span>
  );
}

function HouseholdPicker({ id }: { id: string }) {
  const { t } = useTranslation();
  const { memberships } = useMe();
  const { current, choose } = useHouseholdState();
  if (!current) return null;
  if (memberships.length === 1) {
    return <p className="truncate px-1 font-semibold">{current.household.name}</p>;
  }
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {t('nav.household')}
      </label>
      <select
        id={id}
        value={current.household.id}
        onChange={(event) => choose(event.target.value)}
        className="min-h-11 w-full truncate rounded-lg border border-field bg-panel px-3 font-semibold"
      >
        {memberships.map(({ household }) => (
          <option key={household.id} value={household.id}>
            {household.name}
          </option>
        ))}
      </select>
    </>
  );
}

/** Forgets everything about whoever was signed in. */
export function useGoodbye() {
  const navigate = useNavigate();
  return async () => {
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'status' });
    await navigate({ to: '/sign-in' });
  };
}

function useSignOut() {
  const goodbye = useGoodbye();
  const toast = useToast();
  return async () => {
    try {
      await api.delete('/session');
    } catch (error) {
      toast(errorText(error), 'danger');
      return;
    }
    await goodbye();
  };
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <HouseholdProvider>
      <Frame>{children}</Frame>
    </HouseholdProvider>
  );
}

const NAV_ITEM =
  'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg text-sm font-semibold text-muted hover:bg-sunken aria-[current=page]:text-brand-ink lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-base lg:aria-[current=page]:bg-brand-soft';

function Frame({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const me = useMe();
  const { current } = useHouseholdState();
  const signOut = useSignOut();
  useEffect(() => applyTheme(me.theme), [me.theme]);

  const navigate = useNavigate();
  const { pathname } = useLocation();
  // A phone has room for the pages people open all day. The rest is behind "More".
  const items = [
    { to: '/', label: t('nav.home'), icon: House },
    ...(current?.can('assets.read')
      ? [
          { to: '/assets', label: t('nav.assets'), icon: Package },
          { to: '/locations', label: t('nav.locations'), icon: MapPin },
        ]
      : []),
  ];
  const others = [
    ...(current?.can('people.read')
      ? [{ to: '/people', label: t('nav.people'), icon: Users }]
      : []),
    { to: '/settings', label: t('nav.settings'), icon: Settings },
    ...(me.isSystemAdmin ? [{ to: '/server', label: t('nav.admin'), icon: Server }] : []),
  ];

  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[16rem_1fr]">
      <a
        href="#content"
        className="sr-only z-50 rounded-lg bg-brand px-4 py-3 font-semibold text-on-brand focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t('app.skipToContent')}
      </a>

      <header className="flex items-center justify-between gap-4 border-b border-line bg-panel px-4 py-2 lg:hidden">
        <Link to="/" aria-label={t('nav.home')}>
          <img src="/logo.svg" alt="" className="size-9" />
        </Link>
        <div className="min-w-0 flex-1">
          <HouseholdPicker id="household-top" />
        </div>
        <button
          type="button"
          onClick={signOut}
          aria-label={t('nav.signOut')}
          className="grid size-11 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
        >
          <LogOut aria-hidden className="size-5" />
        </button>
      </header>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:gap-6 lg:border-t-0 lg:border-r lg:p-4">
        <div className="hidden lg:grid lg:gap-5">
          <Link to="/" className="rounded-lg">
            <Wordmark />
          </Link>
          <HouseholdPicker id="household-side" />
        </div>
        <nav aria-label={t('nav.main')} className="lg:flex-1">
          <ul className="flex lg:grid lg:gap-1">
            {[...items, ...others].map(({ to, label, icon: Icon }, index) => (
              <li key={to} className={cx('flex-1', index >= items.length && 'hidden lg:block')}>
                <Link to={to} activeOptions={{ exact: to === '/' }} className={NAV_ITEM}>
                  <Icon aria-hidden className="size-5" />
                  {label}
                </Link>
              </li>
            ))}
            <li className="flex-1 lg:hidden">
              <Menu
                items={others.map(({ to, label }) => ({ label, run: () => navigate({ to }) }))}
                className={cx(
                  NAV_ITEM,
                  'w-full cursor-pointer',
                  others.some(({ to }) => pathname.startsWith(to)) && 'text-brand-ink',
                )}
              >
                <Ellipsis aria-hidden className="size-5" />
                {t('nav.more')}
              </Menu>
            </li>
          </ul>
        </nav>
        <div className="hidden border-t border-line pt-4 lg:grid lg:gap-1">
          <p className="truncate px-3 font-semibold">{me.name}</p>
          <button
            type="button"
            onClick={signOut}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 font-semibold text-muted hover:bg-sunken"
          >
            <LogOut aria-hidden className="size-5" />
            {t('nav.signOut')}
          </button>
        </div>
      </div>

      <main
        id="content"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl px-4 pt-6 pb-28 outline-none sm:px-6 lg:px-10 lg:py-10"
      >
        {children}
      </main>
    </div>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  useDocumentTitle(title);
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
      {children}
    </div>
  );
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · ThiccASSets`;
  }, [title]);
}

/** Links between the pages of one area, such as Settings. */
export function Tabs({ label, items }: { label: string; items: { to: string; label: string }[] }) {
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // On a narrow phone the current tab can be outside the strip.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the page changes
  useEffect(() => {
    nav.current
      ?.querySelector('[aria-current=page]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);
  return (
    <nav ref={nav} aria-label={label} className="mb-6 overflow-x-auto border-b border-line">
      <ul className="flex gap-1">
        {items.map(({ to, label: text }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact: true }}
              className="-mb-px flex min-h-11 items-center border-b-2 border-transparent px-2 font-semibold whitespace-nowrap sm:px-3 text-muted -outline-offset-2 hover:text-ink aria-[current=page]:border-brand aria-[current=page]:text-brand-ink"
            >
              {text}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
