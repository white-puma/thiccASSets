import { useQuery } from '@tanstack/react-query';
import { Outlet, useNavigate } from '@tanstack/react-router';
import { MonitorSmartphone, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ROLES } from '../../shared/access.ts';
import {
  changeEmailSchema,
  changePasswordSchema,
  type createdInvitationSchema,
  createInvitationSchema,
  householdSettingsSchema,
  type Invitation,
  type Me,
  type Member,
  PASSWORD_MIN,
  type PrivateCount,
  THEMES,
  type Theme,
} from '../../shared/schemas.ts';
import { ActivityList } from '../components/ActivityList.tsx';
import { ConfirmWithPassword, DeleteAccountDialog } from '../components/Deletion.tsx';
import { HouseholdFields } from '../components/HouseholdFields.tsx';
import { NewHousehold } from '../components/NewHousehold.tsx';
import { GuestAccess, useShares } from '../components/Sharing.tsx';
import {
  PageTitle,
  Tabs,
  useGoodbye,
  useHousehold,
  useHouseholdState,
} from '../components/Shell.tsx';
import {
  Badge,
  Button,
  type Confirmation,
  ConfirmDialog,
  CopyLink,
  Dialog,
  LoadFailed,
  Loading,
  Notice,
  Panel,
  PasswordField,
  SelectField,
  TextField,
  useToast,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useClock } from '../lib/clock.ts';
import { errorText, useForm } from '../lib/form.ts';
import { queries, queryClient, refresh, useMe } from '../lib/queries.ts';
import { applyTheme } from '../lib/theme.ts';

export function SettingsLayout() {
  const { t } = useTranslation();
  const { current } = useHouseholdState();
  const items = [
    { to: '/settings', label: t('settings.profile') },
    ...(current ? [{ to: '/settings/household', label: t('settings.household') }] : []),
    ...(current?.can('assets.read') ? [{ to: '/settings/lists', label: t('settings.lists') }] : []),
    ...(current?.can('members.read')
      ? [{ to: '/settings/members', label: t('settings.members') }]
      : []),
    ...(current?.can('audit.read')
      ? [{ to: '/settings/activity', label: t('settings.activity') }]
      : []),
  ];
  return (
    <>
      <PageTitle title={t('settings.title')} />
      <Tabs label={t('settings.sections')} items={items} />
      <Outlet />
    </>
  );
}

// Your account ----------------------------------------------------------------

export function ProfilePage() {
  return (
    <div className="grid gap-6">
      <DetailsPanel />
      <EmailPanel />
      <PasswordPanel />
      <SessionsPanel />
      <DeletePanel />
    </div>
  );
}

function DetailsPanel() {
  const { t } = useTranslation();
  const me = useMe();
  const toast = useToast();
  const form = useForm({
    schema: z.object({ name: z.string().trim().min(1).max(120), theme: z.enum(THEMES) }),
    initial: { name: me.name, theme: me.theme as string },
    onSubmit: async (values) => {
      const updated = await api.patch<Me>('/me', values);
      queryClient.setQueryData(queries.me.queryKey, updated);
      await refresh(['household']);
      toast(t('app.saved'));
    },
  });
  const theme = form.field('theme');
  return (
    <Panel title={t('profile.details')}>
      <form onSubmit={form.submit} noValidate className="grid max-w-md gap-4">
        {form.failure && <Notice tone="danger">{form.failure}</Notice>}
        <TextField label={t('account.name')} autoComplete="name" {...form.field('name')} />
        <SelectField
          label={t('profile.theme')}
          {...theme}
          onChange={(event) => {
            theme.onChange(event);
            applyTheme(event.target.value as Theme);
          }}
        >
          <option value="system">{t('profile.themeSystem')}</option>
          <option value="light">{t('profile.themeLight')}</option>
          <option value="dark">{t('profile.themeDark')}</option>
        </SelectField>
        <Button type="submit" busy={form.busy} className="justify-self-start">
          {t('app.save')}
        </Button>
      </form>
    </Panel>
  );
}

function EmailPanel() {
  const { t } = useTranslation();
  const me = useMe();
  const toast = useToast();
  const form = useForm({
    schema: changeEmailSchema,
    initial: { email: '', password: '' },
    onSubmit: async (values) => {
      await api.put('/me/email', values);
      await refresh(['me'], ['household']);
      form.reset();
      toast(t('profile.emailChanged'));
    },
  });
  return (
    <Panel title={t('profile.emailTitle')} intro={t('profile.emailText', { email: me.email })}>
      <form onSubmit={form.submit} noValidate className="grid max-w-md gap-4">
        {form.failure && <Notice tone="danger">{form.failure}</Notice>}
        <TextField
          label={t('profile.newEmail')}
          type="email"
          autoComplete="email"
          {...form.field('email')}
        />
        <PasswordField
          label={t('account.currentPassword')}
          autoComplete="current-password"
          {...form.field('password')}
        />
        <Button type="submit" look="secondary" busy={form.busy} className="justify-self-start">
          {t('profile.changeEmail')}
        </Button>
      </form>
    </Panel>
  );
}

function PasswordPanel() {
  const { t } = useTranslation();
  const toast = useToast();
  const form = useForm({
    schema: changePasswordSchema,
    initial: { currentPassword: '', newPassword: '' },
    onSubmit: async (values) => {
      await api.put('/me/password', values);
      await refresh(['sessions']);
      form.reset();
      toast(t('profile.passwordChanged'));
    },
  });
  return (
    <Panel title={t('profile.passwordTitle')}>
      <form onSubmit={form.submit} noValidate className="grid max-w-md gap-4">
        {form.failure && <Notice tone="danger">{form.failure}</Notice>}
        <PasswordField
          label={t('account.currentPassword')}
          autoComplete="current-password"
          {...form.field('currentPassword')}
        />
        <PasswordField
          label={t('account.newPassword')}
          help={t('account.passwordHelp', { count: PASSWORD_MIN })}
          autoComplete="new-password"
          {...form.field('newPassword')}
        />
        <Button type="submit" look="secondary" busy={form.busy} className="justify-self-start">
          {t('profile.changePassword')}
        </Button>
      </form>
    </Panel>
  );
}

const BROWSERS = [
  [/Edg\//, 'Edge'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
] as const;
const DEVICES = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'Mac'],
  [/Linux/, 'Linux'],
] as const;

function describeDevice(userAgent: string | null): string | null {
  const find = (list: readonly (readonly [RegExp, string])[]) =>
    list.find(([pattern]) => pattern.test(userAgent ?? ''))?.[1];
  return [find(BROWSERS), find(DEVICES)].filter(Boolean).join(' · ') || null;
}

function SessionsPanel() {
  const { t } = useTranslation();
  const clock = useClock();
  const toast = useToast();
  const sessions = useQuery(queries.sessions);
  const end = async (id: string) => {
    try {
      await api.delete(`/me/sessions/${id}`);
      toast(t('profile.sessionEnded'));
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await refresh(['sessions']);
  };
  return (
    <Panel title={t('profile.sessionsTitle')}>
      {sessions.isPending && <Loading />}
      {sessions.error && <LoadFailed error={sessions.error} retry={sessions.refetch} />}
      <ul className="divide-y divide-line">
        {sessions.data?.map((session) => {
          const device = describeDevice(session.userAgent) ?? t('profile.unknownDevice');
          return (
            <li key={session.id} className="flex flex-wrap items-center gap-3 py-3">
              <MonitorSmartphone aria-hidden className="size-5 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{device}</p>
                <p className="text-muted">
                  {t('profile.lastSeen', { date: clock(session.lastSeenAt) })}
                </p>
              </div>
              {session.current ? (
                <Badge tone="good">{t('profile.thisDevice')}</Badge>
              ) : (
                <Button
                  look="secondary"
                  aria-label={t('profile.endSessionOf', { device })}
                  onClick={() => end(session.id)}
                >
                  {t('profile.endSession')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function DeletePanel() {
  const { t } = useTranslation();
  const toast = useToast();
  const goodbye = useGoodbye();
  const [open, setOpen] = useState(false);
  return (
    <Panel
      title={t('deletion.panel')}
      intro={t('deletion.panelText')}
      action={
        <Button look="danger" onClick={() => setOpen(true)}>
          {t('deletion.open')}
        </Button>
      }
    >
      <DeleteAccountDialog
        open={open}
        onClose={() => setOpen(false)}
        onDeleted={async () => {
          await goodbye();
          toast(t('deletion.deleted'));
        }}
      />
    </Panel>
  );
}

// Household -------------------------------------------------------------------

export function HouseholdPage() {
  const { household } = useHousehold();
  // A new form for each household and each saved version.
  return <HouseholdForm key={`${household.id}-${household.version}`} />;
}

function HouseholdForm() {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const toast = useToast();
  const editable = can('household.manage');
  const { id, version, createdAt: _, ...settings } = household;
  const form = useForm({
    schema: householdSettingsSchema,
    initial: settings,
    onSubmit: async (values) => {
      await api.put(`/households/${id}`, { ...values, version });
      await refresh(['me']);
      toast(t('app.saved'));
    },
  });
  return (
    <div className="grid gap-6">
      <Panel
        title={t('settings.household')}
        intro={editable ? undefined : t('householdSettings.readOnly')}
      >
        <form onSubmit={form.submit} noValidate className="grid max-w-2xl gap-4">
          {form.failure && <Notice tone="danger">{form.failure}</Notice>}
          <HouseholdFields field={form.field} disabled={!editable} />
          {editable && (
            <Button type="submit" busy={form.busy} className="justify-self-start">
              {t('app.save')}
            </Button>
          )}
        </form>
      </Panel>
      <AnotherHousehold />
      <LeavePanel />
    </div>
  );
}

function AnotherHousehold() {
  const { t } = useTranslation();
  const me = useMe();
  const { choose } = useHouseholdState();
  const navigate = useNavigate();
  if (!me.canCreateHouseholds) return null;
  return (
    <Panel
      title={t('householdSettings.anotherTitle')}
      intro={t('householdSettings.anotherText')}
      action={
        <NewHousehold
          onCreated={async ({ id }) => {
            choose(id);
            await navigate({ to: '/' });
          }}
        />
      }
    />
  );
}

/** Whoever is alone in a household cannot leave it behind, and deletes it instead. */
function LeavePanel() {
  const { t } = useTranslation();
  const { household, can } = useHousehold();
  const { id, name } = household;
  const toast = useToast();
  const navigate = useNavigate();
  const members = useQuery({ ...queries.members(id), enabled: can('members.read') });
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const askLeave = () =>
    setConfirming({
      title: t('householdSettings.leaveConfirm', { name }),
      text: [t('householdSettings.leaveText'), can('assets.write') && t('privacy.leaveText')]
        .filter(Boolean)
        .join(' '),
      action: t('householdSettings.leave'),
      danger: true,
      run: async () => {
        await api.delete(`/households/${id}/membership`);
        await navigate({ to: '/' });
        await refresh(['me']);
      },
    });
  if (can('household.manage') && members.isPending) return null;
  if (can('household.manage') && members.data?.length === 1) {
    return (
      <Panel
        title={t('householdSettings.deleteTitle')}
        intro={t('householdSettings.deleteText')}
        action={
          <Button look="danger" onClick={() => setDeleting(true)}>
            {t('householdSettings.delete')}
          </Button>
        }
      >
        <Dialog
          open={deleting}
          onClose={() => setDeleting(false)}
          title={t('householdSettings.deleteConfirm', { name })}
          text={t('householdSettings.deleteText')}
        >
          <ConfirmWithPassword
            action={t('householdSettings.delete')}
            onConfirm={async (password) => {
              await api.post(`/households/${id}/deletion`, { password });
              await navigate({ to: '/' });
              await refresh(['me'], ['admin']);
              toast(t('householdSettings.deleted', { name }));
            }}
          />
        </Dialog>
      </Panel>
    );
  }
  return (
    <Panel
      title={t('householdSettings.leaveTitle')}
      intro={[
        t('householdSettings.leaveText'),
        can('household.manage') && t('householdSettings.leaveFirst'),
      ]
        .filter(Boolean)
        .join(' ')}
      action={
        <Button look="danger" onClick={askLeave}>
          {t('householdSettings.leave')}
        </Button>
      }
    >
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </Panel>
  );
}

// Members ---------------------------------------------------------------------

export function MembersPage() {
  const { t } = useTranslation();
  const me = useMe();
  const { household, can } = useHousehold();
  const toast = useToast();
  const manage = can('members.manage');
  const members = useQuery(queries.members(household.id));
  const invitations = useQuery({ ...queries.invitations(household.id), enabled: manage });
  const [inviting, setInviting] = useState(false);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [choosingFor, setChoosingFor] = useState<string | null>(null);
  const kept = useQuery({ ...queries.privateItems(household.id), enabled: manage });
  const { shares } = useShares();
  const path = `/households/${household.id}`;
  const reload = () => refresh(['household', household.id], ['me']);

  const changeRole = async (member: Member, role: string) => {
    try {
      await api.patch(`${path}/members/${member.id}`, { role });
      toast(
        t('members.roleChanged', { name: member.name, role: t(`roles.${role as Member['role']}`) }),
      );
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await reload();
  };
  const askRemove = (member: Member) => {
    const count = kept.data?.find((row) => row.userId === member.userId)?.assets ?? 0;
    setConfirming({
      title: t('members.removeTitle', { name: member.name }),
      text: [t('members.removeText'), count > 0 && t('privacy.removeText', { count })]
        .filter(Boolean)
        .join(' '),
      action: t('members.remove'),
      danger: true,
      run: async () => {
        await api.delete(`${path}/members/${member.id}`);
        await reload();
        toast(t('members.removed', { name: member.name }));
      },
    });
  };
  const askDrop = ({ userId, name, assets: count }: PrivateCount) =>
    setConfirming({
      title: t('privacy.deleteTitle', { name }),
      text: t('privacy.deleteText', { count }),
      action: t('assets.deleteForGood'),
      danger: true,
      run: async () => {
        await api.delete(`${path}/private-items/${userId}`);
        await reload();
        toast(t('privacy.deleted', { name }));
      },
    });
  const left = kept.data?.filter((row) => !row.isMember) ?? [];
  const revoke = async (invitation: Invitation) => {
    try {
      await api.delete(`${path}/invitations/${invitation.id}`);
      toast(t('members.revoked'));
    } catch (error) {
      toast(errorText(error), 'danger');
    }
    await reload();
  };

  if (members.isPending) return <Loading />;
  if (members.error) return <LoadFailed error={members.error} retry={members.refetch} />;
  return (
    <div className="grid gap-6">
      <Panel
        title={t('members.title')}
        intro={t('members.intro')}
        action={
          manage && (
            <Button onClick={() => setInviting(true)}>
              <UserPlus aria-hidden className="size-5" />
              {t('members.invite')}
            </Button>
          )
        }
      >
        <ul className="divide-y divide-line">
          {members.data.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-40 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {member.name}
                  {member.userId === me.id && <Badge>{t('members.you')}</Badge>}
                </p>
                <p className="text-muted wrap-anywhere">{member.email}</p>
                {member.role === 'guest' && shares && (
                  <GuestSees
                    names={shares.filter((s) => s.memberId === member.id).map((s) => s.name)}
                    name={member.name}
                    onChoose={() => setChoosingFor(member.id)}
                  />
                )}
              </div>
              {manage ? (
                <div className="flex flex-wrap gap-3">
                  <select
                    aria-label={t('members.roleOf', { name: member.name })}
                    value={member.role}
                    onChange={(event) => changeRole(member, event.target.value)}
                    className="min-h-11 rounded-lg border border-field bg-panel px-3"
                  >
                    {ROLES.map((role) => (
                      <option key={role} value={role}>
                        {t(`roles.${role}`)}
                      </option>
                    ))}
                  </select>
                  {member.userId !== me.id && (
                    <Button
                      look="secondary"
                      aria-label={t('members.removeOf', { name: member.name })}
                      onClick={() => askRemove(member)}
                    >
                      {t('members.remove')}
                    </Button>
                  )}
                </div>
              ) : (
                <Badge>{t(`roles.${member.role}`)}</Badge>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      {manage && (invitations.data?.length ?? 0) > 0 && (
        <Panel title={t('members.waiting')}>
          <WaitingList invitations={invitations.data ?? []} onRevoke={revoke} />
        </Panel>
      )}
      {left.length > 0 && (
        <Panel title={t('privacy.left')} intro={t('privacy.leftIntro')}>
          <ul className="divide-y divide-line">
            {left.map((row) => (
              <li key={row.userId} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-40 flex-1">
                  <p className="font-semibold">{row.name}</p>
                  <p className="text-muted">{t('privacy.count', { count: row.assets })}</p>
                </div>
                <Button
                  look="danger"
                  aria-label={t('privacy.deleteOf', { name: row.name })}
                  onClick={() => askDrop(row)}
                >
                  {t('assets.deleteForGood')}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <GuestAccess
        guest={members.data.find((m) => m.id === choosingFor && m.role === 'guest') ?? null}
        onClose={() => setChoosingFor(null)}
      />
      <InviteDialog open={inviting} onClose={() => setInviting(false)} onCreated={reload} />
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </div>
  );
}

/** The first few things a guest sees, and a way to change what those are. */
function GuestSees({
  names,
  name,
  onChoose,
}: {
  names: string[];
  name: string;
  onChoose: () => void;
}) {
  const { t } = useTranslation();
  const list = [...names.slice(0, 3), ...(names.length > 3 ? ['…'] : [])].join(', ');
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-muted">
      <span className="wrap-anywhere">
        {names.length > 0 ? t('sharing.list', { list }) : t('sharing.nothing')}
      </span>
      <button
        type="button"
        aria-label={t('sharing.chooseOf', { name })}
        onClick={onChoose}
        className="min-h-11 cursor-pointer font-semibold text-brand-ink underline"
      >
        {t('sharing.choose')}
      </button>
    </p>
  );
}

function WaitingList({
  invitations,
  onRevoke,
}: {
  invitations: Invitation[];
  onRevoke: (invitation: Invitation) => void;
}) {
  const { t } = useTranslation();
  const clock = useClock();
  return (
    <ul className="divide-y divide-line">
      {invitations.map((invitation) => (
        <li key={invitation.id} className="flex flex-wrap items-center gap-3 py-3">
          <div className="min-w-40 flex-1">
            <p className="font-semibold">
              {t('members.waitingFor', {
                note: invitation.note || t('members.someone'),
                role: t(`roles.${invitation.role}`),
              })}
            </p>
            <p className="text-muted">
              {t('members.expiresOn', { date: clock(invitation.expiresAt) })}
            </p>
          </div>
          <Button look="secondary" onClick={() => onRevoke(invitation)}>
            {t('members.revoke')}
          </Button>
        </li>
      ))}
    </ul>
  );
}

// Lists only hold text, so "nobody" is an empty choice and the number of days needs converting.
const inviteFormSchema = createInvitationSchema.extend({
  personId: z.string().transform((value) => value || null),
  expiresInDays: z.coerce.number(),
});

function InviteDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const people = useQuery(queries.people(household.id));
  const [link, setLink] = useState<string | null>(null);
  const form = useForm({
    schema: inviteFormSchema,
    initial: { role: 'member', note: '', personId: '', expiresInDays: '7' },
    onSubmit: async (values) => {
      const created = await api.post<z.infer<typeof createdInvitationSchema>>(
        `/households/${household.id}/invitations`,
        values,
      );
      setLink(`${location.origin}/invite/${created.token}`);
      await onCreated();
    },
  });
  const close = () => {
    onClose();
    setLink(null);
    form.reset();
  };
  const withoutAccount = people.data?.filter((person) => !person.hasAccount) ?? [];
  const role = form.values.role as Member['role'];

  if (link) {
    return (
      <Dialog
        open={open}
        onClose={close}
        title={t('members.linkTitle')}
        text={t('members.linkText')}
      >
        <CopyLink label={t('members.linkLabel')} url={link} />
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onClose={close} title={t('members.invite')} text={t('members.inviteText')}>
      <form onSubmit={form.submit} noValidate className="grid gap-4">
        {form.failure && <Notice tone="danger">{form.failure}</Notice>}
        <TextField
          label={t('members.note')}
          help={t('members.noteHelp')}
          autoComplete="off"
          {...form.field('note')}
        />
        <SelectField label={t('members.role')} help={t(`roleHelp.${role}`)} {...form.field('role')}>
          {ROLES.map((value) => (
            <option key={value} value={value}>
              {t(`roles.${value}`)}
            </option>
          ))}
        </SelectField>
        {withoutAccount.length > 0 && (
          <SelectField label={t('members.person')} {...form.field('personId')}>
            <option value="">{t('members.personNone')}</option>
            {withoutAccount.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField label={t('members.expires')} {...form.field('expiresInDays')}>
          {[1, 7, 30].map((count) => (
            <option key={count} value={count}>
              {t('members.days', { count })}
            </option>
          ))}
        </SelectField>
        <Button type="submit" busy={form.busy} className="justify-self-end">
          {t('members.create')}
        </Button>
      </form>
    </Dialog>
  );
}

export function HouseholdActivityPage() {
  const { household } = useHousehold();
  return <ActivityList path={`/households/${household.id}/activity`} />;
}
