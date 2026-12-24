import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssetSummary, Copies } from '../../shared/schemas.ts';
import { AssetRow } from '../components/AssetList.tsx';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import { Button, LoadFailed, Loading, Panel, useToast } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { errorText } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';

/** Shows what may have been added more than once, so that somebody can tidy it up. */
export function CopiesPage() {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const toast = useToast();
  const copies = useQuery(queries.copies(household.id));
  const [busy, setBusy] = useState(false);
  const base = `/households/${household.id}/assets`;

  const run = async (work: () => Promise<unknown>, message: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      toast(message);
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await refresh(['household', household.id]);
    setBusy(false);
  };
  const trash = ({ id, name }: AssetSummary) =>
    run(() => api.delete(`${base}/${id}`), t('assets.trashed', { name }));
  const keepApart = ({ assets }: Copies[number]) =>
    run(
      () => api.post(`${base}/copies/different`, { ids: assets.map((asset) => asset.id) }),
      t('copies.differentDone'),
    );

  return (
    <>
      <PageTitle title={t('copies.title')} />
      <p className="-mt-3 mb-6 max-w-prose text-muted">{t('copies.intro')}</p>
      {copies.isPending && <Loading />}
      {copies.error && <LoadFailed error={copies.error} retry={copies.refetch} />}
      <div className="grid gap-4">
        {copies.data?.length === 0 && (
          <Panel>
            <p className="font-semibold">{t('copies.empty')}</p>
          </Panel>
        )}
        {copies.data?.map((group) => (
          <Panel
            key={group.reason + group.assets.map((asset) => asset.id).join()}
            title={t(`copies.reasons.${group.reason}`)}
            action={
              can('assets.write') && (
                <Button look="secondary" aria-disabled={busy} onClick={() => keepApart(group)}>
                  {t('copies.different')}
                </Button>
              )
            }
          >
            <ul className="divide-y divide-line">
              {group.assets.map((asset) => (
                <AssetRow
                  key={asset.id}
                  asset={asset}
                  action={
                    can('assets.write') && (
                      <button
                        type="button"
                        aria-disabled={busy}
                        aria-label={t('copies.trash', { name: asset.name, number: asset.number })}
                        onClick={() => trash(asset)}
                        className="grid size-11 cursor-pointer place-items-center rounded-lg text-muted hover:bg-line"
                      >
                        <Trash2 aria-hidden className="size-5" />
                      </button>
                    )
                  }
                />
              ))}
            </ul>
          </Panel>
        ))}
      </div>
    </>
  );
}
