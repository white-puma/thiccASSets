import { useQuery } from '@tanstack/react-query';
import { Link, Outlet } from '@tanstack/react-router';
import { EllipsisVertical } from 'lucide-react';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import {
  type AdminUser,
  type Backup,
  type backupDownloadSchema,
  confirmPasswordSchema,
  type resetLinkSchema,
} from '../../shared/schemas.ts';
import { ActivityList } from '../components/ActivityList.tsx';
import { DeleteAccountDialog } from '../components/Deletion.tsx';
import { NewHousehold } from '../components/NewHousehold.tsx';
import { PageTitle, Tabs } from '../components/Shell.tsx';
import {
  Badge,
  Button,
  CheckField,
  type Confirmation,
  ConfirmDialog,
  CopyLink,
  Dialog,
  LoadFailed,
  Loading,
  Menu,
  Notice,
  Panel,
  PasswordField,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useClock } from '../lib/clock.ts';
import { errorText, useForm } from '../lib/form.ts';
import { queries, refresh, type Status, useMe } from '../lib/queries.ts';
import { formatBytes } from '../lib/regional.ts';

export function ServerLayout() {
  const { t } = useTranslation();
  const { data: status } = useQuery(queries.status);
  return (
    <>
      <PageTitle title={t('admin.title')} />
      <Tabs
        label={t('admin.sections')}
        items={[
          { to: '/server', label: t('admin.users') },
          { to: '/server/households', label: t('admin.households') },
          { to: '/server/backups', label: t('admin.backups') },
          { to: '/server/storage', label: t('admin.storage') },
          { to: '/server/activity', label: t('admin.activity') },
        ]}
      />
      <Outlet />
      <p className="mt-8 flex flex-wrap gap-x-4 gap-y-1 text-muted">
        {status && <span>{t('admin.version', { version: status.version })}</span>}
        <a href="/api/docs" className="font-semibold text-brand-ink underline">
          {t('admin.apiDocs')}
        </a>
      </p>
    </>
  );
}

// Accounts --------------------------------------------------------------------

export function UsersPage() {
  const { t } = useTranslation();
  const me = useMe();
  const toast = useToast();
  const users = useQuery(queries.adminUsers);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);

  const update = async (user: AdminUser, change: Partial<AdminUser>) => {
    await api.patch(`/admin/users/${user.id}`, change);
    await refresh(['admin'], ['me']);
    toast(t('adminUsers.updated', { name: user.name }));
  };
  const attempt = (work: Promise<unknown>) =>
    work.catch((error: unknown) => toast(errorText(error), 'danger'));

  const actionsFor = (user: AdminUser) => [
    {
      label: t('adminUsers.resetLink'),
      run: () =>
        attempt(
          api
            .post<z.infer<typeof resetLinkSchema>>(`/admin/users/${user.id}/reset-link`)
            .then(({ token }) =>
              setLink({ name: user.name, url: `${location.origin}/reset/${token}` }),
            ),
        ),
    },
    user.isSystemAdmin
      ? {
          label: t('adminUsers.removeAdmin'),
          run: () => attempt(update(user, { isSystemAdmin: false })),
        }
      : {
          label: t('adminUsers.makeAdmin'),
          run: () =>
            setConfirming({
              title: t('adminUsers.makeAdminTitle', { name: user.name }),
              text: t('adminUsers.makeAdminText'),
              action: t('adminUsers.makeAdmin'),
              run: () => update(user, { isSystemAdmin: true }),
            }),
        },
    user.disabled
      ? {
          label: t('adminUsers.enable'),
          run: () => attempt(update(user, { disabled: false })),
        }
      : {
          label: t('adminUsers.disable'),
          run: () =>
            setConfirming({
              title: t('adminUsers.disableTitle', { name: user.name }),
              text: t('adminUsers.disableText'),
              action: t('adminUsers.disable'),
              danger: true,
              run: () => update(user, { disabled: true }),
            }),
        },
    // Your own is under Settings, with everything else about you.
    ...(user.id === me.id ? [] : [{ label: t('adminUsers.delete'), run: () => setDeleting(user) }]),
  ];

  if (users.isPending) return <Loading />;
  if (users.error) return <LoadFailed error={users.error} retry={users.refetch} />;
  return (
    <Panel title={t('admin.users')} intro={t('adminUsers.intro')}>
      <ul className="divide-y divide-line">
        {users.data.map((user) => (
          <li key={user.id} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                {user.name}
                {user.isSystemAdmin && <Badge>{t('adminUsers.admin')}</Badge>}
                {user.disabled && <Badge tone="danger">{t('adminUsers.disabled')}</Badge>}
              </p>
              <p className="text-muted wrap-anywhere">
                {user.email} · {t('adminUsers.households', { count: user.householdCount })}
              </p>
            </div>
            <Menu
              items={actionsFor(user)}
              label={t('adminUsers.actionsFor', { name: user.name })}
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
            >
              <EllipsisVertical aria-hidden className="size-5" />
            </Menu>
          </li>
        ))}
      </ul>
      <Dialog
        open={link !== null}
        onClose={() => setLink(null)}
        title={t('adminUsers.linkTitle', { name: link?.name ?? '' })}
        text={t('adminUsers.linkText')}
      >
        {link && <CopyLink label={t('adminUsers.linkLabel')} url={link.url} />}
      </Dialog>
      <DeleteAccountDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        somebody={deleting}
        onDeleted={async () => {
          await refresh(['admin'], ['household']);
          toast(t('deletion.deletedOf', { name: deleting?.name }));
          setDeleting(null);
        }}
      />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </Panel>
  );
}

// Households ------------------------------------------------------------------

export function HouseholdsPage() {
  const { t } = useTranslation();
  const households = useQuery(queries.adminHouseholds);
  if (households.isPending) return <Loading />;
  if (households.error) return <LoadFailed error={households.error} retry={households.refetch} />;
  return (
    <Panel
      title={t('admin.households')}
      intro={t('adminHouseholds.intro')}
      action={<NewHousehold />}
    >
      <ul className="divide-y divide-line">
        {households.data.map((household) => (
          <li key={household.id} className="flex justify-between gap-3 py-3">
            <span className="font-semibold">{household.name}</span>
            <span className="text-muted">
              {t('adminHouseholds.members', { count: household.memberCount })}
            </span>
          </li>
        ))}
      </ul>
      <WhoCreates />
    </Panel>
  );
}

function WhoCreates() {
  const { t } = useTranslation();
  const toast = useToast();
  const settings = useQuery(queries.serverSettings);
  /** What somebody just chose, until the server has it. */
  const [saving, setSaving] = useState<boolean | null>(null);
  const change = async (openHouseholds: boolean) => {
    if (saving !== null) return;
    setSaving(openHouseholds);
    try {
      await api.patch('/admin/settings', { openHouseholds });
      toast(t('app.saved'));
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await refresh(['admin', 'settings']);
    setSaving(null);
  };
  if (!settings.data) return null;
  return (
    <div className="border-t border-line pt-3">
      <CheckField
        label={t('adminHouseholds.open')}
        help={t('adminHouseholds.openHelp')}
        checked={saving ?? settings.data.openHouseholds}
        aria-disabled={saving !== null}
        onChange={change}
      />
    </div>
  );
}

// Backups ---------------------------------------------------------------------

/** Waits until a new start of the server answers, then loads the page again. */
async function waitForRestart(previous: string): Promise<boolean> {
  for (let attempt = 0; attempt < 120; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const status = await api.get<Status>('/status').catch(() => null);
    if (status && status.instanceId !== previous) return true;
  }
  return false;
}

/** Asks for the password, then lets the browser fetch the file as an ordinary download. */
function DownloadBackup({ backup, onDone }: { backup: Backup; onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const form = useForm({
    schema: confirmPasswordSchema,
    initial: { password: '' },
    onSubmit: async (values) => {
      const { token } = await api.post<z.infer<typeof backupDownloadSchema>>(
        `/admin/backups/${backup.name}/download`,
        values,
      );
      const link = document.createElement('a');
      link.href = `/api/v1/admin/backup-downloads/${token}`;
      link.download = backup.name;
      link.click();
      toast(t('backups.downloading'));
      onDone();
    },
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <PasswordField
        label={t('account.currentPassword')}
        autoComplete="current-password"
        {...form.field('password')}
      />
      <Button type="submit" busy={form.busy} className="justify-self-end">
        {t('backups.download')}
      </Button>
    </form>
  );
}

function UploadBackup({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Closing the dialog stops the upload.
  const stop = useRef<AbortController>(null);
  useEffect(() => () => stop.current?.abort(), []);

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (!file) return;
    const sending = new AbortController();
    stop.current = sending;
    setFailure(null);
    setSent(0);
    try {
      await api.upload<Backup>('/admin/backups/upload', file, 'application/gzip', {
        onProgress: setSent,
        signal: sending.signal,
      });
      await refresh(['admin', 'backups']);
      toast(t('backups.uploaded'));
      onDone();
    } catch (error) {
      if (sending.signal.aborted) return;
      setFailure(errorText(error));
      setSent(null);
    }
  }
  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      {failure && <Notice tone="danger">{failure}</Notice>}
      <TextField
        id={id}
        type="file"
        accept=".gz,.tgz,application/gzip"
        label={t('backups.uploadFile')}
        disabled={sent !== null}
        onChange={(event) => {
          setFile(event.target.files?.[0] ?? null);
          setFailure(null);
        }}
      />
      {sent !== null && (
        <div className="grid gap-1.5">
          <progress value={sent} aria-label={t('backups.upload')} className="w-full accent-brand" />
          <p role="status" className="text-muted">
            {sent < 1
              ? t('backups.uploadProgress', { percent: Math.floor(sent * 100) })
              : t('backups.uploadChecking')}
          </p>
        </div>
      )}
      <Button type="submit" busy={sent !== null} disabled={!file} className="justify-self-end">
        {t('backups.upload')}
      </Button>
    </form>
  );
}

export function BackupsPage() {
  const { t } = useTranslation();
  const clock = useClock();
  const toast = useToast();
  const { data: status } = useQuery(queries.status);
  const backups = useQuery(queries.backups);
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState<'no' | 'yes' | 'slow'>('no');
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [downloading, setDownloading] = useState<Backup | null>(null);
  const [uploading, setUploading] = useState(false);

  const create = async () => {
    setCreating(true);
    try {
      await api.post('/admin/backups');
      toast(t('backups.created'));
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await refresh(['admin', 'backups']);
    setCreating(false);
  };
  const askRestore = (backup: Backup) =>
    setConfirming({
      title: t('backups.restoreTitle', { date: clock(backup.createdAt) }),
      text: t('backups.restoreText'),
      action: t('backups.restore'),
      danger: true,
      run: async () => {
        await api.post(`/admin/backups/${backup.name}/restore`);
        setRestoring('yes');
        void waitForRestart(status?.instanceId ?? '').then((ready) => {
          if (ready) location.assign('/');
          else setRestoring('slow');
        });
      },
    });
  const askDelete = (backup: Backup) =>
    setConfirming({
      title: t('backups.deleteTitle', { date: clock(backup.createdAt) }),
      text: t('backups.deleteText'),
      action: t('backups.delete'),
      danger: true,
      run: async () => {
        await api.delete(`/admin/backups/${backup.name}`);
        await refresh(['admin', 'backups']);
        toast(t('backups.deleted'));
      },
    });

  if (restoring !== 'no') {
    return (
      <Panel>
        <Notice>{t(restoring === 'yes' ? 'backups.restoring' : 'backups.restoreSlow')}</Notice>
        {restoring === 'yes' && <Loading />}
      </Panel>
    );
  }
  if (backups.isPending) return <Loading />;
  if (backups.error) return <LoadFailed error={backups.error} retry={backups.refetch} />;
  const { schedule } = backups.data;
  return (
    <Panel
      title={t('admin.backups')}
      intro={t('backups.intro')}
      action={
        <div className="flex flex-wrap gap-3">
          <Button look="secondary" onClick={() => setUploading(true)}>
            {t('backups.upload')}
          </Button>
          <Button busy={creating} onClick={create}>
            {t('backups.create')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <p>
          {schedule.enabled ? t('backups.scheduleOn', schedule) : t('backups.scheduleOff')}{' '}
          {schedule.nextRunAt && t('backups.next', { date: clock(schedule.nextRunAt) })}
        </p>
        {schedule.lastError && (
          <Notice tone="danger">{t('backups.failed', { error: schedule.lastError })}</Notice>
        )}
        {backups.data.backups.length === 0 && <p className="text-muted">{t('backups.empty')}</p>}
        <ul className="divide-y divide-line">
          {backups.data.backups.map((backup) => {
            const date = clock(backup.createdAt);
            return (
              <li key={backup.name} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-48 flex-1">
                  <p className="font-semibold">{date}</p>
                  <p className="text-muted">
                    {t(`backups.kind.${backup.kind}`)} · {formatBytes(backup.sizeBytes)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button
                    look="secondary"
                    aria-label={t('backups.downloadOf', { date })}
                    onClick={() => setDownloading(backup)}
                  >
                    {t('backups.download')}
                  </Button>
                  <Button
                    look="secondary"
                    aria-label={t('backups.restoreOf', { date })}
                    onClick={() => askRestore(backup)}
                  >
                    {t('backups.restore')}
                  </Button>
                  <Button
                    look="quiet"
                    aria-label={t('backups.deleteOf', { date })}
                    onClick={() => askDelete(backup)}
                  >
                    {t('backups.delete')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
      <Dialog
        open={downloading !== null}
        onClose={() => setDownloading(null)}
        title={
          downloading ? t('backups.downloadTitle', { date: clock(downloading.createdAt) }) : ''
        }
        text={t('backups.downloadText')}
      >
        {downloading && <DownloadBackup backup={downloading} onDone={() => setDownloading(null)} />}
      </Dialog>
      <Dialog
        open={uploading}
        onClose={() => setUploading(false)}
        title={t('backups.uploadTitle')}
        text={t('backups.uploadText')}
      >
        <UploadBackup onDone={() => setUploading(false)} />
      </Dialog>
    </Panel>
  );
}

// Storage ---------------------------------------------------------------------

export function StoragePage() {
  const { t } = useTranslation();
  const storage = useQuery(queries.storage);
  if (storage.isPending) return <Loading />;
  if (storage.error) return <LoadFailed error={storage.error} retry={storage.refetch} />;
  const { freeBytes, totalBytes, databaseBytes, households, backups, uploadLimit } = storage.data;
  const files = households.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0);
  const rows = [
    {
      name: t('storage.free'),
      text: t('storage.freeOf', { total: formatBytes(totalBytes) }),
      size: freeBytes,
    },
    { name: t('storage.database'), text: t('storage.databaseText'), size: databaseBytes },
    {
      name: t('admin.backups'),
      text: (
        <Link to="/server/backups" className="font-semibold text-brand-ink underline">
          {t('storage.backups', { count: backups.count })}
        </Link>
      ),
      size: backups.sizeBytes,
    },
    ...households.map(({ name, files, sizeBytes }) => ({
      name,
      text: t('storage.files', { count: files }),
      size: sizeBytes,
    })),
  ];
  return (
    <Panel title={t('admin.storage')} intro={t('storage.intro')}>
      <div className="grid gap-4">
        {backups.freeBytes < databaseBytes + files && (
          <Notice tone="danger">{t('storage.low')}</Notice>
        )}
        <ul className="divide-y divide-line">
          {rows.map(({ name, text, size }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two households can have the same name
            <li key={index} className="flex items-center justify-between gap-3 py-3">
              <span className="grid min-w-0 gap-0.5">
                <span className="font-semibold wrap-anywhere">{name}</span>
                <span className="text-muted">{text}</span>
              </span>
              <span className="shrink-0 font-semibold">{formatBytes(size)}</span>
            </li>
          ))}
        </ul>
        <p className="max-w-prose text-muted">
          {t('storage.limit', { size: formatBytes(uploadLimit) })}
        </p>
      </div>
    </Panel>
  );
}

export function ServerActivityPage() {
  return <ActivityList path="/admin/activity" />;
}
