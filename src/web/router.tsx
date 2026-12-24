import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { z } from 'zod';
import { CatalogProvider } from './components/Catalog.tsx';
import { Shell, useHouseholdState } from './components/Shell.tsx';
import { Loading } from './components/ui.tsx';
import { queries, queryClient } from './lib/queries.ts';
import { AssetPage } from './pages/asset.tsx';
import { EditAssetPage, NewAssetPage } from './pages/asset-form.tsx';
import { AssetsPage, assetSearchSchema } from './pages/assets.tsx';
import { CopiesPage } from './pages/copies.tsx';
import {
  CrashPage,
  InvitePage,
  NotFoundPage,
  ResetPage,
  SetupPage,
  SignInPage,
} from './pages/entry.tsx';
import { HomePage } from './pages/home.tsx';
import { ImportPage } from './pages/import.tsx';
import { EditPolicyPage, InsurancePage, NewPolicyPage, PolicyPage } from './pages/insurance.tsx';
import { ListsPage } from './pages/lists.tsx';
import { LocationPage, LocationsPage } from './pages/locations.tsx';
import { PeoplePage } from './pages/people.tsx';
import {
  BackupsPage,
  HouseholdsPage,
  ServerActivityPage,
  ServerLayout,
  StoragePage,
  UsersPage,
} from './pages/server.tsx';
import {
  HouseholdActivityPage,
  HouseholdPage,
  MembersPage,
  ProfilePage,
  SettingsLayout,
} from './pages/settings.tsx';
import { SharedAssetPage } from './pages/shared.tsx';
import { EditTemplatePage, NewTemplatePage } from './pages/templates.tsx';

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

/** What a guest sees of one asset. The rest of what is shared with them is on the home page. */
const shared = createRoute({
  getParentRoute: () => inside,
  path: '/shared/$assetId',
  component: SharedAssetPage,
  beforeLoad: needsHousehold,
});

/** Everything about assets and locations shares one copy of the names they refer to. */
const catalog = createRoute({
  getParentRoute: () => inside,
  id: 'catalog',
  component: CatalogLayout,
  beforeLoad: needsHousehold,
});
const assets = createRoute({
  getParentRoute: () => catalog,
  path: '/assets',
  component: AssetsPage,
  validateSearch: assetSearchSchema,
});
const newAsset = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/new',
  component: NewAssetPage,
  validateSearch: z.object({
    copy: z.string().optional().catch(undefined),
    template: z.string().optional().catch(undefined),
    locationId: z.string().optional().catch(undefined),
  }),
});
const importAssets = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/import',
  component: ImportPage,
});
const copies = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/copies',
  component: CopiesPage,
});
const insurance = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/insurance',
  component: InsurancePage,
});
const newPolicy = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/insurance/new',
  component: NewPolicyPage,
});
const policy = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/insurance/$policyId',
  component: PolicyPage,
});
const editPolicy = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/insurance/$policyId/edit',
  component: EditPolicyPage,
});
const asset = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/$assetId',
  component: AssetPage,
});
const editAsset = createRoute({
  getParentRoute: () => catalog,
  path: '/assets/$assetId/edit',
  component: EditAssetPage,
});
const newTemplate = createRoute({
  getParentRoute: () => catalog,
  path: '/templates/new',
  component: NewTemplatePage,
  validateSearch: z.object({ from: z.string().optional().catch(undefined) }),
});
const template = createRoute({
  getParentRoute: () => catalog,
  path: '/templates/$templateId',
  component: EditTemplatePage,
});
const locations = createRoute({
  getParentRoute: () => catalog,
  path: '/locations',
  component: LocationsPage,
});
const location = createRoute({
  getParentRoute: () => catalog,
  path: '/locations/$locationId',
  component: LocationPage,
});

function CatalogLayout() {
  const { current } = useHouseholdState();
  // Guests see what is shared with them on the home page.
  if (!current?.can('assets.read')) return <Navigate to="/" />;
  return (
    <CatalogProvider>
      <Outlet />
    </CatalogProvider>
  );
}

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
    path: '/lists',
    component: ListsPage,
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
  createRoute({ getParentRoute: () => server, path: '/storage', component: StoragePage }),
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
      shared,
      catalog.addChildren([
        assets,
        newAsset,
        importAssets,
        copies,
        insurance,
        newPolicy,
        policy,
        editPolicy,
        asset,
        editAsset,
        newTemplate,
        template,
        locations,
        location,
      ]),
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
