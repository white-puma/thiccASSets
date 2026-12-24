import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { AuditEntry } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useClock } from '../lib/clock.ts';
import type { AuditPage } from '../lib/queries.ts';
import type en from '../locales/en.json';
import { Button, LoadFailed, Loading, Panel } from './ui.tsx';

type ActionKey = keyof typeof en.activity.actions;

/** The audit log for a household or, from the server pages, for the whole installation. */
export function ActivityList({ path }: { path: string }) {
  const { t } = useTranslation();
  const activity = useInfiniteQuery({
    queryKey: ['activity', path],
    queryFn: ({ pageParam }) =>
      api.get<AuditPage>(pageParam ? `${path}?before=${pageParam}` : path),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextBefore,
  });
  if (activity.isPending) return <Loading />;
  if (activity.error) return <LoadFailed error={activity.error} retry={activity.refetch} />;
  const entries = activity.data.pages.flatMap((page) => page.entries);
  return (
    <Panel title={t('activity.title')} intro={t('activity.intro')}>
      {entries.length === 0 && <p className="text-muted">{t('activity.empty')}</p>}
      <ol className="divide-y divide-line">
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} />
        ))}
      </ol>
      {activity.hasNextPage && (
        <Button
          look="secondary"
          className="mt-4"
          busy={activity.isFetchingNextPage}
          onClick={() => activity.fetchNextPage()}
        >
          {t('activity.more')}
        </Button>
      )}
    </Panel>
  );
}

function Entry({ entry }: { entry: AuditEntry }) {
  const { t } = useTranslation();
  const clock = useClock();
  const key = entry.action.replaceAll('.', '_') as ActionKey;
  return (
    <li className="grid gap-0.5 py-3 sm:flex sm:justify-between sm:gap-6">
      <span>
        <strong>{entry.actorName}</strong>{' '}
        {t(`activity.actions.${key}`, {
          target: entry.targetName ?? '',
          count: Number(entry.detail.count ?? 0),
          guest: String(entry.detail.guest ?? ''),
        })}
      </span>
      <time dateTime={entry.createdAt} className="shrink-0 text-muted">
        {clock(entry.createdAt)}
      </time>
    </li>
  );
}
