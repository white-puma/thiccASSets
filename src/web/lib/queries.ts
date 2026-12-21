import { QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import type {
  AdminUser,
  adminHouseholdSchema,
  auditPageSchema,
  backupStatusSchema,
  Invitation,
  Me,
  Member,
  Person,
  SessionInfo,
  statusSchema,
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
export type AdminHousehold = z.infer<typeof adminHouseholdSchema>;

const get = <T>(key: readonly unknown[], path: string) =>
  queryOptions({ queryKey: key, queryFn: () => api.get<T>(path) });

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
  adminUsers: get<AdminUser[]>(['admin', 'users'], '/admin/users'),
  adminHouseholds: get<AdminHousehold[]>(['admin', 'households'], '/admin/households'),
  backups: get<BackupStatus>(['admin', 'backups'], '/admin/backups'),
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
