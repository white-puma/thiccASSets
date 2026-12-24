import { QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import type {
  AccountDeletion,
  AdminUser,
  Asset,
  AssetFilters,
  AssetLink,
  AssetStatus,
  AssetSummary,
  adminHouseholdSchema,
  assetExportSchema,
  assetPageSchema,
  auditPageSchema,
  backupStatusSchema,
  Category,
  Copies,
  CustomField,
  Invitation,
  Location,
  Me,
  Member,
  Person,
  Policy,
  PrivateCount,
  SavedView,
  ServerSettings,
  SessionInfo,
  Share,
  SharedAsset,
  statusSchema,
  storageSchema,
  Tag,
  Template,
} from '../../shared/schemas.ts';
import { ApiError, api } from './api.ts';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // Trying again helps with a lost connection, never with a refusal.
      retry: (count, error) => count < 2 && error instanceof ApiError && error.code === 'offline',
    },
  },
});

export type Status = z.infer<typeof statusSchema>;
export type AuditPage = z.infer<typeof auditPageSchema>;
export type BackupStatus = z.infer<typeof backupStatusSchema>;
export type Storage = z.infer<typeof storageSchema>;
export type AssetPage = z.infer<typeof assetPageSchema>;
export type AssetExport = z.infer<typeof assetExportSchema>;
export type AdminHousehold = z.infer<typeof adminHouseholdSchema>;

const get = <T>(key: readonly unknown[], path: string) =>
  queryOptions({ queryKey: key, queryFn: () => api.get<T>(path) });

export const ASSETS_PER_PAGE = 50;
export const assetsPath = (
  id: string,
  filters: AssetFilters,
  offset = 0,
  limit = ASSETS_PER_PAGE,
) => `/households/${id}/assets?${pageOf(filters, offset, limit)}`;
/** The same assets, with everything about each of them. */
export const exportPath = (id: string, filters: AssetFilters, offset: number, limit: number) =>
  `/households/${id}/assets/export?${pageOf(filters, offset, limit)}`;

function pageOf(filters: AssetFilters, offset: number, limit: number): URLSearchParams {
  const set = Object.entries({ ...filters, offset, limit }).filter(
    ([, value]) => value !== undefined && value !== '',
  );
  return new URLSearchParams(set.map(([key, value]) => [key, String(value)]));
}

export const queries = {
  status: get<Status>(['status'], '/status'),
  me: queryOptions({
    queryKey: ['me'],
    // Being signed out is an ordinary answer here, not a failure.
    queryFn: () =>
      api.get<Me>('/me').catch((error: unknown) => {
        if (error instanceof ApiError && error.code === 'unauthenticated') return null;
        throw error;
      }),
  }),
  sessions: get<SessionInfo[]>(['sessions'], '/me/sessions'),
  members: (id: string) => get<Member[]>(['household', id, 'members'], `/households/${id}/members`),
  invitations: (id: string) =>
    get<Invitation[]>(['household', id, 'invitations'], `/households/${id}/invitations`),
  people: (id: string) => get<Person[]>(['household', id, 'people'], `/households/${id}/people`),
  locations: (id: string) =>
    get<Location[]>(['household', id, 'locations'], `/households/${id}/locations`),
  categories: (id: string) =>
    get<Category[]>(['household', id, 'categories'], `/households/${id}/categories`),
  statuses: (id: string) =>
    get<AssetStatus[]>(['household', id, 'statuses'], `/households/${id}/statuses`),
  fields: (id: string) =>
    get<CustomField[]>(['household', id, 'fields'], `/households/${id}/fields`),
  templates: (id: string) =>
    get<Template[]>(['household', id, 'templates'], `/households/${id}/templates`),
  shares: (id: string) => get<Share[]>(['household', id, 'shares'], `/households/${id}/shares`),
  shared: (id: string, assetId: string) =>
    get<SharedAsset>(
      ['household', id, 'shared', assetId],
      `/households/${id}/shared/assets/${assetId}`,
    ),
  privateItems: (id: string) =>
    get<PrivateCount[]>(['household', id, 'private-items'], `/households/${id}/private-items`),
  views: (id: string) => get<SavedView[]>(['household', id, 'views'], `/households/${id}/views`),
  tags: (id: string) => get<Tag[]>(['household', id, 'tags'], `/households/${id}/tags`),
  newestAssets: (id: string) =>
    get<AssetPage>(['household', id, 'assets', 'newest'], assetsPath(id, { sort: 'newest' }, 0, 5)),
  asset: (id: string, assetId: string) =>
    get<Asset>(['household', id, 'asset', assetId], `/households/${id}/assets/${assetId}`),
  links: (id: string, assetId: string) =>
    get<AssetLink[]>(
      ['household', id, 'asset', assetId, 'links'],
      `/households/${id}/assets/${assetId}/links`,
    ),
  /** A few assets to choose from. */
  someAssets: (id: string, filters: AssetFilters) =>
    get<AssetPage>(['household', id, 'assets', 'some', filters], assetsPath(id, filters, 0, 20)),
  similar: (id: string, asset: Record<'name' | 'brand' | 'model' | 'serialNumber', string>) =>
    get<AssetSummary[]>(
      ['household', id, 'assets', 'similar', asset],
      `/households/${id}/assets/similar?${new URLSearchParams(asset)}`,
    ),
  copies: (id: string) =>
    get<Copies>(['household', id, 'assets', 'copies'], `/households/${id}/assets/copies`),
  policies: (id: string) =>
    get<Policy[]>(['household', id, 'insurance'], `/households/${id}/insurance`),
  policy: (id: string, policyId: string) =>
    get<Policy>(
      ['household', id, 'insurance', policyId],
      `/households/${id}/insurance/${policyId}`,
    ),
  policiesFor: (id: string, assetId: string) =>
    get<Policy[]>(
      ['household', id, 'insurance', 'for', assetId],
      `/households/${id}/insurance?assetId=${assetId}`,
    ),
  adminUsers: get<AdminUser[]>(['admin', 'users'], '/admin/users'),
  adminHouseholds: get<AdminHousehold[]>(['admin', 'households'], '/admin/households'),
  backups: get<BackupStatus>(['admin', 'backups'], '/admin/backups'),
  serverSettings: get<ServerSettings>(['admin', 'settings'], '/admin/settings'),
  /** Asked again each time, because it says what is about to be deleted. */
  deletion: (path: string) => ({
    ...get<AccountDeletion>(['deletion', path], path),
    staleTime: 0,
    gcTime: 0,
  }),
  storage: get<Storage>(['admin', 'storage'], '/admin/storage'),
};

/** For pages that are only shown to somebody signed in. */
export function useMe(): Me {
  const { data } = useQuery(queries.me);
  if (!data) throw new Error('This page needs a signed-in user');
  return data;
}

export const refresh = (...keys: readonly unknown[][]) =>
  Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));

/** Asks who is signed in now. `refresh` would not, on pages that show nothing about them. */
export const reloadMe = () => queryClient.fetchQuery({ ...queries.me, staleTime: 0 });
