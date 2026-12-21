import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
  householdSettingsSchema,
  type invitationPreviewSchema,
  type NewAccount,
  newAccountSchema,
  PASSWORD_MIN,
  passwordSchema,
  signInSchema,
} from '../../shared/schemas.ts';
import { HouseholdFields } from '../components/HouseholdFields.tsx';
import { useDocumentTitle, Wordmark } from '../components/Shell.tsx';
import { Button, Loading, Notice, PasswordField, TextField, useToast } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { errorText, useForm } from '../lib/form.ts';
import { queries, reloadMe } from '../lib/queries.ts';
import { guessSettings } from '../lib/regional.ts';

/* The pages people see before they are inside: first start, sign-in, invitations and resets. */

function Entry({
  title,
  text,
  children,
}: {
  title: string;
  text?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  useDocumentTitle(title);
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-lg content-center gap-6 px-4 py-10">
      <div className="grid justify-items-center gap-1 text-center">
        <Wordmark large />
        <p className="text-muted">{t('app.slogan')}</p>
      </div>
      <section className="grid gap-5 rounded-2xl border border-line bg-panel p-5 sm:p-8">
        <div className="grid gap-1">
          <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
          {text && <p className="text-muted">{text}</p>}
        </div>
        {children}
      </section>
    </main>
  );
}

function useEnter() {
  const navigate = useNavigate();
  return async () => {
    await reloadMe();
    await navigate({ to: '/' });
  };
}

function AccountForm({
  initial = { name: '', email: '', password: '' },
  action,
  onSubmit,
}: {
  initial?: NewAccount;
  action: string;
  onSubmit: (account: NewAccount) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const form = useForm({ schema: newAccountSchema, initial, onSubmit });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <TextField label={t('account.name')} autoComplete="name" {...form.field('name')} />
      <TextField
        label={t('account.email')}
        help={t('account.emailHelp')}
        type="email"
        autoComplete="username"
        {...form.field('email')}
      />
      <PasswordField
        label={t('account.password')}
        help={t('account.passwordHelp', { count: PASSWORD_MIN })}
        autoComplete="new-password"
        {...form.field('password')}
      />
      <Button type="submit" busy={form.busy}>
        {action}
      </Button>
    </form>
  );
}

export function SetupPage() {
  const { t } = useTranslation();
  const [account, setAccount] = useState<NewAccount | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const enter = useEnter();
  const household = useForm({
    schema: householdSettingsSchema,
    initial: { name: '', ...guessSettings() },
    onSubmit: async (settings) => {
      await api.post('/setup', { account, household: settings });
      await enter();
    },
  });

  if (step === 1) {
    return (
      <Entry
        title={t('setup.accountTitle')}
        text={
          <>
            {t('setup.step', { current: 1 })}. {t('setup.accountText')}
          </>
        }
      >
        <AccountForm
          action={t('setup.next')}
          {...(account && { initial: account })}
          onSubmit={async (values) => {
            setAccount(values);
            setStep(2);
          }}
        />
      </Entry>
    );
  }
  return (
    <Entry
      title={t('setup.householdTitle')}
      text={
        <>
          {t('setup.step', { current: 2 })}. {t('setup.householdText')}
        </>
      }
    >
      <form onSubmit={household.submit} noValidate className="grid gap-4">
        {household.failure && <Notice tone="danger">{household.failure}</Notice>}
        <HouseholdFields field={household.field} />
        <div className="flex flex-wrap justify-between gap-3">
          <Button look="secondary" onClick={() => setStep(1)}>
            {t('setup.back')}
          </Button>
          <Button type="submit" busy={household.busy}>
            {t('setup.finish')}
          </Button>
        </div>
      </form>
    </Entry>
  );
}

export function SignInPage() {
  const { t } = useTranslation();
  const enter = useEnter();
  const form = useForm({
    schema: signInSchema,
    initial: { email: '', password: '' },
    onSubmit: async (values) => {
      await api.post('/session', values);
      await enter();
    },
  });
  return (
    <Entry title={t('signIn.title')}>
      <form onSubmit={form.submit} noValidate className="grid gap-4">
        {form.failure && <Notice tone="danger">{form.failure}</Notice>}
        <TextField
          label={t('account.email')}
          type="email"
          autoComplete="username"
          {...form.field('email')}
        />
        <PasswordField
          label={t('account.password')}
          autoComplete="current-password"
          {...form.field('password')}
        />
        <Button type="submit" busy={form.busy}>
          {t('signIn.submit')}
        </Button>
      </form>
      <details className="text-muted">
        <summary className="cursor-pointer font-semibold text-brand-ink">
          {t('signIn.forgot')}
        </summary>
        <p className="mt-2">{t('signIn.forgotText')}</p>
      </details>
    </Entry>
  );
}

type Preview = z.infer<typeof invitationPreviewSchema>;

export function InvitePage() {
  const { t } = useTranslation();
  const { token } = useParams({ from: '/invite/$token' });
  const enter = useEnter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { data: me, isPending: checking } = useQuery(queries.me);
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api.get<Preview>(`/invitations/${token}`),
    retry: false,
  });
  if (invite.isPending || checking) return <Loading />;
  if (!invite.data) {
    return (
      <Entry title={t('invite.invalidTitle')} text={t('invite.invalidText')}>
        <GoHome />
      </Entry>
    );
  }
  const { householdName, invitedBy, role } = invite.data;
  const title = t('invite.title', { household: householdName });
  const text = `${t('invite.text', { name: invitedBy, role: t(`roles.${role}`) })} ${t(`roleHelp.${role}`)}`;

  if (me) {
    const accept = async () => {
      setBusy(true);
      try {
        await api.post(`/invitations/${token}/accept`);
        await enter();
      } catch (error) {
        toast(errorText(error), 'danger');
        setBusy(false);
      }
    };
    return (
      <Entry title={title} text={text}>
        <p>{t('invite.signedInAs', { email: me.email })}</p>
        <Button busy={busy} onClick={accept}>
          {t('invite.accept')}
        </Button>
      </Entry>
    );
  }
  return (
    <Entry title={title} text={text}>
      <AccountForm
        action={t('invite.register')}
        onSubmit={async (account) => {
          await api.post(`/invitations/${token}/register`, account);
          await enter();
        }}
      />
      <p className="text-muted">
        {t('invite.haveAccount')}{' '}
        <Link to="/sign-in" className="font-semibold text-brand-ink underline">
          {t('signIn.title')}
        </Link>
      </p>
    </Entry>
  );
}

const resetSchema = z.object({ password: passwordSchema });

export function ResetPage() {
  const { t } = useTranslation();
  const { token } = useParams({ from: '/reset/$token' });
  const navigate = useNavigate();
  const toast = useToast();
  const reset = useQuery({
    queryKey: ['reset', token],
    queryFn: () => api.get<{ email: string }>(`/password-resets/${token}`),
    retry: false,
  });
  const form = useForm({
    schema: resetSchema,
    initial: { password: '' },
    onSubmit: async (values) => {
      await api.post(`/password-resets/${token}`, values);
      await reloadMe();
      toast(t('reset.done'));
      await navigate({ to: '/sign-in' });
    },
  });
  if (reset.isPending) return <Loading />;
  if (!reset.data) {
    return (
      <Entry title={t('reset.invalidTitle')} text={t('reset.invalidText')}>
        <GoHome />
      </Entry>
    );
  }
  return (
    <Entry title={t('reset.title')} text={t('reset.text', { email: reset.data.email })}>
      <form onSubmit={form.submit} noValidate className="grid gap-4">
        {form.failure && <Notice tone="danger">{form.failure}</Notice>}
        {/* Tells password managers which account the new password belongs to. */}
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={reset.data.email}
          readOnly
          hidden
        />
        <PasswordField
          label={t('account.newPassword')}
          help={t('account.passwordHelp', { count: PASSWORD_MIN })}
          autoComplete="new-password"
          {...form.field('password')}
        />
        <Button type="submit" busy={form.busy}>
          {t('reset.submit')}
        </Button>
      </form>
    </Entry>
  );
}

function GoHome() {
  const { t } = useTranslation();
  return (
    <Link to="/" className="font-semibold text-brand-ink underline">
      {t('app.goHome')}
    </Link>
  );
}

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <Entry title={t('app.notFoundTitle')} text={t('app.notFoundText')}>
      <GoHome />
    </Entry>
  );
}

export function CrashPage() {
  const { t } = useTranslation();
  return (
    <Entry title={t('app.crashTitle')} text={t('app.crashText')}>
      <Button onClick={() => location.reload()}>{t('app.tryAgain')}</Button>
    </Entry>
  );
}
