import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { Shell } from './components/Shell.tsx';
import { Loading } from './components/ui.tsx';
import { queries, queryClient } from './lib/queries.ts';
import {
  CrashPage,
  InvitePage,
  NotFoundPage,
  ResetPage,
  SetupPage,
  SignInPage,
} from './pages/entry.tsx';
import { HomePage } from './pages/home.tsx';
import { PeoplePage } from './pages/people.tsx';
import {
  BackupsPage,
  HouseholdsPage,
  ServerActivityPage,
  ServerLayout,
  UsersPage,
} from './pages/server.tsx';
import {
  HouseholdActivityPage,
  HouseholdPage,
  MembersPage,
  ProfilePage,
  SettingsLayout,
} from './pages/settings.tsx';

const root = createRootRoute({ component: Outlet });

/** Sends people to first-start setup, to sign-in, or straight in. */
async function whereTo(): Promise<'/setup' | '/sign-in' | '/'> {
  if (await queryClient.ensureQueryData(queries.me)) return '/';
  const { setupComplete } = await queryClient.fetchQuery({ ...queries.status, staleTime: 0 });
  return setupComplete ? '/sign-in' : '/setup';
}

const setup = createRoute({
  getParentRoute: () => root,
  path: '/setup',
  component: SetupPage,
  beforeLoad: async () => {
    const to = await whereTo();
    if (to !== '/setup') throw redirect({ to });
  },
});
const signIn = createRoute({
  getParentRoute: () => root,
  path: '/sign-in',
  component: SignInPage,
  beforeLoad: async () => {
    const to = await whereTo();
    if (to !== '/sign-in') throw redirect({ to });
  },
});
const invite = createRoute({
  getParentRoute: () => root,
  path: '/invite/$token',
  component: InvitePage,
});
const reset = createRoute({
  getParentRoute: () => root,
  path: '/reset/$token',
  component: ResetPage,
});

const inside = createRoute({
  getParentRoute: () => root,
  id: 'inside',
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
  beforeLoad: async () => {
    const to = await whereTo();
    if (to !== '/') throw redirect({ to });
  },
});
const home = createRoute({ getParentRoute: () => inside, path: '/', component: HomePage });
const people = createRoute({
  getParentRoute: () => inside,
  path: '/people',
  component: PeoplePage,
  beforeLoad: needsHousehold,
});

const settings = createRoute({
  getParentRoute: () => inside,
  path: '/settings',
  component: SettingsLayout,
});
const settingsPages = [
  createRoute({ getParentRoute: () => settings, path: '/', component: ProfilePage }),
  createRoute({
    getParentRoute: () => settings,
    path: '/household',
    component: HouseholdPage,
    beforeLoad: needsHousehold,
  }),
  createRoute({
    getParentRoute: () => settings,
    path: '/members',
    component: MembersPage,
    beforeLoad: needsHousehold,
  }),
  createRoute({
    getParentRoute: () => settings,
    path: '/activity',
    component: HouseholdActivityPage,
    beforeLoad: needsHousehold,
  }),
];

/** Pages about a household make no sense to somebody who belongs to none. */
async function needsHousehold() {
  const me = await queryClient.ensureQueryData(queries.me);
  if (!me?.memberships.length) throw redirect({ to: '/' });
}

const server = createRoute({
  getParentRoute: () => inside,
  path: '/server',
  component: ServerLayout,
  beforeLoad: async () => {
    // Only tidiness: the server refuses these requests from anybody else.
    const me = await queryClient.ensureQueryData(queries.me);
    if (!me?.isSystemAdmin) throw redirect({ to: '/' });
  },
});
const serverPages = [
  createRoute({ getParentRoute: () => server, path: '/', component: UsersPage }),
  createRoute({ getParentRoute: () => server, path: '/households', component: HouseholdsPage }),
  createRoute({ getParentRoute: () => server, path: '/backups', component: BackupsPage }),
  createRoute({ getParentRoute: () => server, path: '/activity', component: ServerActivityPage }),
];

export const router = createRouter({
  routeTree: root.addChildren([
    setup,
    signIn,
    invite,
    reset,
    inside.addChildren([
      home,
      people,
      settings.addChildren(settingsPages),
      server.addChildren(serverPages),
    ]),
  ]),
  defaultPendingComponent: Loading,
  defaultNotFoundComponent: NotFoundPage,
  defaultErrorComponent: CrashPage,
  scrollRestoration: true,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
