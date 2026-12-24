import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Asset, type AssetLink, LINK_KINDS, type LinkKind } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { errorText } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';
import { AssetChooser } from './AssetChooser.tsx';
import { AssetRow } from './AssetList.tsx';
import { useHousehold } from './Shell.tsx';
import { Button, LoadFailed, Loading, Panel, SelectField, useToast } from './ui.tsx';

const RELATIONS = [false, true].flatMap((reverse) => LINK_KINDS.map((kind) => ({ kind, reverse })));
type Relation = (typeof RELATIONS)[number];

/** "Parts" on the asset that has them, and "Part of" on each part. */
export function useRelationName(): (relation: Relation) => string {
  const { t } = useTranslation();
  return ({ kind, reverse }) => t(`links.${reverse ? 'reverse' : 'kinds'}.${kind}`);
}

/** Whether moving something could take along anything else. */
export const hasCompanions = (links: AssetLink[] | undefined): boolean =>
  links?.some(({ kind, reverse }) => !reverse && ['part', 'accessory', 'kit'].includes(kind)) ??
  false;

export function Related({ asset, editable }: { asset: Asset; editable: boolean }) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const nameOf = useRelationName();
  const links = useQuery(queries.links(household.id, asset.id));
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState(0);
  const { name } = asset;
  const base = `/households/${household.id}`;

  const remove = async (link: AssetLink) => {
    await api.delete(`${base}/links/${link.id}`);
    await refresh(['household', household.id]);
    toast(t('links.removed', { name: link.asset.name }));
  };
  const add = async (assetId: string) => {
    const relation = RELATIONS[chosen];
    await api.post(`${base}/assets/${asset.id}/links`, { ...relation, assetId });
    await refresh(['household', household.id]);
  };
  const linkTo = (id: string) => links.data?.find((link) => link.asset.id === id);
  const sentence = ({ kind, reverse }: { kind: LinkKind; reverse: boolean }) =>
    t(`links.${reverse ? 'thisIs' : 'its'}.${kind}`, { name });

  if (!editable && !links.data?.length) return null;
  return (
    <Panel
      title={t('links.title')}
      intro={links.data?.length === 0 && t('links.intro')}
      action={
        editable && (
          <Button look="secondary" onClick={() => setAdding(true)}>
            {t('links.add')}
          </Button>
        )
      }
    >
      {links.isPending && <Loading />}
      {links.error && <LoadFailed error={links.error} retry={links.refetch} />}
      <div className="grid gap-5">
        {RELATIONS.map((relation) => {
          const group = links.data?.filter(
            (link) => link.kind === relation.kind && link.reverse === relation.reverse,
          );
          if (!group?.length) return null;
          return (
            <div key={nameOf(relation)}>
              <h3 className="font-semibold text-muted">{nameOf(relation)}</h3>
              <ul className="divide-y divide-line">
                {group.map((link) => (
                  <AssetRow
                    key={link.id}
                    asset={link.asset}
                    action={
                      editable && (
                        <button
                          type="button"
                          aria-label={t('links.remove', { name: link.asset.name })}
                          onClick={() =>
                            remove(link).catch((error: unknown) =>
                              toast(errorText(error), 'danger'),
                            )
                          }
                          className="grid size-11 cursor-pointer place-items-center rounded-lg text-muted hover:bg-line"
                        >
                          <X aria-hidden className="size-5" />
                        </button>
                      )
                    }
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <AssetChooser
        open={adding}
        onClose={() => setAdding(false)}
        title={t('links.addTitle', { name })}
        without={asset.id}
        chosen={links.data?.map((link) => link.asset) ?? []}
        onToggle={async (other) => {
          const link = linkTo(other.id);
          await (link ? remove(link) : add(other.id));
        }}
      >
        <SelectField
          id="link-kind"
          label={t('links.how')}
          value={chosen}
          onChange={(event) => setChosen(Number(event.target.value))}
        >
          {RELATIONS.map((relation, index) => (
            <option key={nameOf(relation)} value={index}>
              {sentence(relation)}
            </option>
          ))}
        </SelectField>
      </AssetChooser>
    </Panel>
  );
}
