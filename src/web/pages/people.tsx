import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Person, personInputSchema } from '../../shared/schemas.ts';
import { PageTitle, useHousehold } from '../components/Shell.tsx';
import {
  Badge,
  Button,
  type Confirmation,
  ConfirmDialog,
  Dialog,
  LoadFailed,
  Loading,
  Notice,
  Panel,
  TextArea,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useForm } from '../lib/form.ts';
import { queries, refresh } from '../lib/queries.ts';

export function PeoplePage() {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const toast = useToast();
  const people = useQuery(queries.people(household.id));
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const editable = can('people.write');
  const path = `/households/${household.id}/people`;
  const reload = () => refresh(['household', household.id]);

  const askDelete = (person: Person) => {
    setEditing(null);
    setConfirming({
      title: t('people.deleteTitle', { name: person.name }),
      text: t('people.deleteText'),
      action: t('people.delete'),
      danger: true,
      run: async () => {
        await api.delete(`${path}/${person.id}`);
        await reload();
        toast(t('people.deleted', { name: person.name }));
      },
    });
  };

  return (
    <>
      <PageTitle title={t('people.title')}>
        {editable && (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('people.add')}
          </Button>
        )}
      </PageTitle>
      <p className="-mt-3 mb-6 max-w-prose text-muted">{t('people.intro')}</p>
      {people.isPending && <Loading />}
      {people.error && <LoadFailed error={people.error} retry={people.refetch} />}
      {people.data && (
        <Panel>
          <ul className="-my-2 divide-y divide-line">
            {people.data.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                {...(editable && { onEdit: () => setEditing(person) })}
              />
            ))}
          </ul>
        </Panel>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing && editing !== 'new' ? t('people.edit', { name: editing.name }) : t('people.add')
        }
      >
        {editing && (
          <PersonForm
            person={editing === 'new' ? null : editing}
            path={path}
            onDone={async (message) => {
              await reload();
              setEditing(null);
              toast(message);
            }}
            onDelete={askDelete}
          />
        )}
      </Dialog>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}

function PersonRow({ person, onEdit }: { person: Person; onEdit?: () => void }) {
  const { t } = useTranslation();
  const detail = [person.relationship, person.contact].filter(Boolean).join(' · ');
  return (
    <li
      className={`relative flex min-h-14 items-center gap-3 py-2 ${onEdit ? '-mx-2 px-2 hover:bg-sunken' : ''}`}
    >
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate font-semibold">{person.name}</span>
        {detail && <span className="truncate text-muted">{detail}</span>}
      </div>
      {person.hasAccount && <Badge tone="good">{t('people.hasAccount')}</Badge>}
      {onEdit && (
        // The button is stretched over the whole row, so anywhere on it can be tapped.
        <button
          type="button"
          onClick={onEdit}
          aria-label={t('people.edit', { name: person.name })}
          className="cursor-pointer rounded-lg p-2 text-muted after:absolute after:inset-0"
        >
          <Pencil aria-hidden className="size-5" />
        </button>
      )}
    </li>
  );
}

function PersonForm({
  person,
  path,
  onDone,
  onDelete,
}: {
  person: Person | null;
  path: string;
  onDone: (message: string) => Promise<void>;
  onDelete: (person: Person) => void;
}) {
  const { t } = useTranslation();
  const form = useForm({
    schema: personInputSchema,
    initial: {
      name: person?.name ?? '',
      relationship: person?.relationship ?? '',
      contact: person?.contact ?? '',
      notes: person?.notes ?? '',
    },
    onSubmit: async (values) => {
      if (person) await api.put(`${path}/${person.id}`, { ...values, version: person.version });
      else await api.post(path, values);
      await onDone(person ? t('app.saved') : t('people.added', { name: values.name }));
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <TextField label={t('people.name')} autoComplete="off" {...form.field('name')} />
      <TextField
        label={t('people.relationship')}
        placeholder={t('people.relationshipPlaceholder')}
        autoComplete="off"
        {...form.field('relationship')}
      />
      <TextField label={t('people.contact')} autoComplete="off" {...form.field('contact')} />
      <TextArea label={t('people.notes')} {...form.field('notes')} />
      <div className="flex flex-wrap justify-between gap-3">
        {person && !person.hasAccount ? (
          <Button look="danger" onClick={() => onDelete(person)}>
            {t('people.delete')}
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" busy={form.busy}>
          {person ? t('app.save') : t('people.add')}
        </Button>
      </div>
    </form>
  );
}
