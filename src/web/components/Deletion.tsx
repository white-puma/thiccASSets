import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { type AccountDeletion, confirmPasswordSchema } from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useForm } from '../lib/form.ts';
import { queries } from '../lib/queries.ts';
import { Button, Dialog, LoadFailed, Loading, Notice, PasswordField } from './ui.tsx';

/** For what cannot be undone: a password, and a button that says what happens. */
export function ConfirmWithPassword({
  action,
  onConfirm,
}: {
  action: string;
  onConfirm: (password: string) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const form = useForm({
    schema: confirmPasswordSchema,
    initial: { password: '' },
    onSubmit: ({ password }) => onConfirm(password),
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <PasswordField
        label={t('account.currentPassword')}
        autoComplete="current-password"
        {...form.field('password')}
      />
      <Button type="submit" look="danger" busy={form.busy} className="justify-self-end">
        {action}
      </Button>
    </form>
  );
}

/** Deletes an account, after saying what goes with it. Without somebody, it is your own. */
export function DeleteAccountDialog({
  open,
  onClose,
  somebody,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  somebody?: { id: string; name: string } | null;
  onDeleted: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const name = somebody?.name ?? '';
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={somebody ? t('deletion.titleOf', { name }) : t('deletion.title')}
      text={somebody ? t('deletion.textOf') : t('deletion.text')}
    >
      <Plan
        path={somebody ? `/admin/users/${somebody.id}/deletion` : '/me/deletion'}
        name={name}
        onDeleted={onDeleted}
      />
    </Dialog>
  );
}

function Plan({
  path,
  name,
  onDeleted,
}: {
  path: string;
  name: string;
  onDeleted: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const plan = useQuery(queries.deletion(path));
  if (plan.isPending) return <Loading />;
  if (plan.error) return <LoadFailed error={plan.error} retry={plan.refetch} />;
  const obstacle = obstacleIn(plan.data);
  const list = plan.data.onlyAdminOf.join(', ');
  if (obstacle) {
    return (
      <Notice tone="danger">{t(`deletion.${obstacle}${name ? 'Of' : ''}`, { name, list })}</Notice>
    );
  }
  const { households } = plan.data;
  return (
    <>
      {households.length > 0 && (
        <Notice tone="danger">
          <p>{t(name ? 'deletion.householdsOf' : 'deletion.households', { name })}</p>
          <ul className="mt-1 list-disc pl-5 font-semibold">
            {households.map((household) => (
              <li key={household.id} className="wrap-anywhere">
                {household.name}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <ConfirmWithPassword
        action={t(name ? 'deletion.deleteOf' : 'deletion.delete')}
        onConfirm={async (password) => {
          try {
            await api.post(path, { password, householdIds: households.map(({ id }) => id) });
          } catch (error) {
            // Somebody may have left a household since. Show what goes along now.
            await plan.refetch();
            throw error;
          }
          await onDeleted();
        }}
      />
    </>
  );
}

const obstacleIn = ({ lastSystemAdmin, onlyAdminOf }: AccountDeletion) =>
  lastSystemAdmin ? 'lastSystemAdmin' : onlyAdminOf.length > 0 ? 'onlyAdmin' : null;
