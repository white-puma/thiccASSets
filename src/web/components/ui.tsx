import { Check, ChevronRight, Copy, Eye, EyeOff, LoaderCircle, X } from 'lucide-react';
import { AlertDialog, DropdownMenu, Dialog as RadixDialog } from 'radix-ui';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { errorText } from '../lib/form.ts';

export const cx = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' ');

// Buttons ---------------------------------------------------------------------

const BUTTON = {
  primary: 'bg-brand text-on-brand hover:bg-brand-hover',
  secondary: 'border border-field bg-panel text-ink hover:bg-sunken',
  quiet: 'text-brand-ink hover:bg-brand-soft',
  danger: 'border border-danger bg-panel text-danger hover:bg-danger-soft',
} as const;

export function buttonClass(look: keyof typeof BUTTON = 'primary', className = ''): string {
  // 44 pixels tall, the smallest target that is comfortable for a thumb.
  return cx(
    'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 font-semibold transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-60',
    BUTTON[look],
    className,
  );
}

export function Button({
  look = 'primary',
  busy = false,
  className,
  children,
  ...props
}: ComponentProps<'button'> & { look?: keyof typeof BUTTON; busy?: boolean }) {
  return (
    <button
      type="button"
      aria-busy={busy || undefined}
      {...props}
      disabled={busy || props.disabled}
      className={buttonClass(look, className)}
    >
      {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

// Form fields -----------------------------------------------------------------

interface FieldProps {
  id: string;
  label: ReactNode;
  help?: ReactNode;
  error?: string | undefined;
}

/** The look of text boxes and lists. */
export const CONTROL =
  'min-h-11 w-full rounded-lg border border-field bg-panel px-3 py-2 text-ink placeholder:text-muted aria-invalid:border-danger disabled:bg-sunken disabled:text-muted';

const describedBy = ({ id, help, error }: Pick<FieldProps, 'id' | 'help' | 'error'>) =>
  cx(help != null && `${id}-help`, error && `${id}-error`) || undefined;

export function Field({ id, label, help, error, children }: FieldProps & { children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children}
      {help != null && (
        <p id={`${id}-help`} className="text-sm text-muted">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  help,
  error,
  id,
  ...props
}: Omit<FieldProps, 'id'> & ComponentProps<'input'> & { id: string }) {
  return (
    <Field {...{ id, label, help, error }}>
      <input
        id={id}
        className={CONTROL}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy({ id, help, error })}
        {...props}
      />
    </Field>
  );
}

export function PasswordField(props: ComponentProps<typeof TextField>) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const { label, help, error, id, ...input } = props;
  return (
    <Field {...{ id, label, help, error }}>
      <div className="relative">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          className={cx(CONTROL, 'pr-12')}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy({ id, help, error })}
          {...input}
        />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          aria-label={t(shown ? 'account.hidePassword' : 'account.showPassword')}
          className="absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-lg text-muted hover:text-ink"
        >
          {shown ? (
            <EyeOff aria-hidden className="size-5" />
          ) : (
            <Eye aria-hidden className="size-5" />
          )}
        </button>
      </div>
    </Field>
  );
}

export function TextArea({
  label,
  help,
  error,
  id,
  ...props
}: Omit<FieldProps, 'id'> & ComponentProps<'textarea'> & { id: string }) {
  return (
    <Field {...{ id, label, help, error }}>
      <textarea
        id={id}
        rows={3}
        className={CONTROL}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy({ id, help, error })}
        {...props}
      />
    </Field>
  );
}

export function SelectField({
  label,
  help,
  error,
  id,
  children,
  ...props
}: Omit<FieldProps, 'id'> & ComponentProps<'select'> & { id: string }) {
  return (
    <Field {...{ id, label, help, error }}>
      <select
        id={id}
        className={CONTROL}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy({ id, help, error })}
        {...props}
      >
        {children}
      </select>
    </Field>
  );
}

/** A box to tick, with its words beside it. Anywhere on the row can be tapped. */
export function CheckField({
  label,
  help,
  checked,
  onChange,
  ...props
}: {
  label: ReactNode;
  help?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
} & Omit<ComponentProps<'input'>, 'type' | 'onChange'>) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
      <input
        type="checkbox"
        {...props}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-brand"
      />
      <span className="grid gap-0.5">
        <span className="font-semibold">{label}</span>
        {help && <span className="text-sm text-muted">{help}</span>}
      </span>
    </label>
  );
}

/** A few choices, all of them in sight. */
export function RadioField<V extends string>({
  legend,
  name,
  value,
  choices,
  error,
  onChange,
}: {
  legend: ReactNode;
  name: string;
  value: V;
  choices: { value: V; label: ReactNode }[];
  error?: string | undefined;
  onChange: (value: V) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-x-6">
        {choices.map((choice) => (
          <label key={choice.value} className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="radio"
              name={name}
              checked={value === choice.value}
              onChange={() => onChange(choice.value)}
              className="size-5 shrink-0 accent-brand"
            />
            {choice.label}
          </label>
        ))}
      </div>
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
    </fieldset>
  );
}

export interface MenuItem {
  label: string;
  run: () => unknown;
}

/** A button that opens a short list of actions. */
export function Menu({
  items,
  label,
  className,
  children,
}: {
  items: MenuItem[];
  /** Needed when the button shows only an icon. */
  label?: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger aria-label={label} className={className}>
        {children}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-60 rounded-xl border border-line bg-panel p-1 shadow-xl"
        >
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              onSelect={() => void item.run()}
              className="flex min-h-11 cursor-pointer items-center rounded-lg px-3 outline-none data-highlighted:bg-brand-soft data-highlighted:text-brand-ink"
            >
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A panel that can be folded away, for details most people skip. */
export function Section({
  title,
  open,
  children,
}: {
  title: string;
  open: boolean;
  children: ReactNode;
}) {
  // Only how it starts: afterwards the browser keeps track of it.
  const [initial] = useState(open);
  return (
    <details open={initial} className="group rounded-2xl border border-line bg-panel">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 rounded-2xl px-5 sm:px-6 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-5 text-muted transition-transform group-open:rotate-90"
        />
        <h2 className="text-lg font-bold">{title}</h2>
      </summary>
      <div className="grid gap-4 px-5 pb-5 sm:px-6 sm:pb-6">{children}</div>
    </details>
  );
}

// Messages and layout ---------------------------------------------------------

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'danger' | 'good';
  children: ReactNode;
}) {
  const look = {
    info: 'bg-brand-soft text-brand-ink',
    danger: 'bg-danger-soft text-danger',
    good: 'bg-good-soft text-good',
  }[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : undefined} className={cx('rounded-lg p-3', look)}>
      {children}
    </div>
  );
}

export function Panel({
  title,
  intro,
  action,
  children,
}: {
  title?: ReactNode;
  intro?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-5 sm:p-6">
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            {title && <h2 className="text-lg font-bold">{title}</h2>}
            {intro && <p className="max-w-prose text-muted">{intro}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** Names with what is known about them. Leaves out what nobody filled in. */
export function Facts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
      {facts.map(
        ([label, value], index) =>
          isKnown(value) && (
            // biome-ignore lint/suspicious/noArrayIndexKey: two fields can have the same name
            <div key={index} className="grid content-start gap-0.5">
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="font-semibold wrap-anywhere">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
export const isKnown = (value: ReactNode) => Boolean(value) || value === 0;

export function Badge({
  children,
  tone,
}: {
  children: ReactNode;
  tone?: 'good' | 'danger' | undefined;
}) {
  const look =
    tone === 'good'
      ? 'bg-good-soft text-good'
      : tone === 'danger'
        ? 'bg-danger-soft text-danger'
        : 'bg-sunken text-muted';
  return (
    <span className={cx('rounded-full px-2.5 py-0.5 text-sm font-semibold', look)}>{children}</span>
  );
}

export function Loading() {
  const { t } = useTranslation();
  return (
    <div role="status" className="grid place-items-center p-10 text-muted">
      <LoaderCircle aria-hidden className="size-7 animate-spin" />
      <span className="sr-only">{t('app.loading')}</span>
    </div>
  );
}

export function LoadFailed({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <Notice tone="danger">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{errorText(error)}</span>
        <Button look="secondary" onClick={retry}>
          {t('app.tryAgain')}
        </Button>
      </div>
    </Notice>
  );
}

// Dialogs ---------------------------------------------------------------------

// As high as the sheets, so that a dialog on top of another one also dims that one.
const OVERLAY = 'fixed inset-0 z-50 bg-black/50';
const SHEET =
  'fixed z-50 grid max-h-[90dvh] gap-4 overflow-y-auto bg-panel p-5 shadow-xl inset-x-0 bottom-0 rounded-t-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[min(32rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-6';

/** Puts the keyboard back where it was once a dialog closes, or on the page if that is gone. */
export function useReturnFocus() {
  const opener = useRef<Element | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const back = opener.current;
      const target = back?.isConnected && back !== document.body ? back : null;
      ((target ?? document.getElementById('content')) as HTMLElement | null)?.focus();
    },
  };
}

export function Dialog({
  open,
  onClose,
  title,
  text,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  text?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const returnFocus = useReturnFocus();
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={OVERLAY} />
        <RadixDialog.Content
          className={SHEET}
          {...returnFocus}
          {...(!text && { 'aria-describedby': undefined })}
        >
          <div className="flex items-start justify-between gap-3">
            <RadixDialog.Title className="text-xl font-bold">{title}</RadixDialog.Title>
            <RadixDialog.Close
              aria-label={t('app.close')}
              className="-m-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
            >
              <X aria-hidden className="size-5" />
            </RadixDialog.Close>
          </div>
          {text && <RadixDialog.Description className="text-muted">{text}</RadixDialog.Description>}
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export interface Confirmation {
  title: string;
  text: string;
  action: string;
  danger?: boolean;
  run: () => Promise<unknown>;
}

/** Asks before anything that is hard to undo. Give it `null` to keep it closed. */
export function ConfirmDialog({
  request,
  onClose,
}: {
  request: Confirmation | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const returnFocus = useReturnFocus();
  // Keeps the words on screen while the dialog closes.
  const last = useRef(request);
  if (request) last.current = request;
  const shown = last.current;

  const close = () => {
    setFailure(null);
    onClose();
  };
  async function confirm() {
    setBusy(true);
    setFailure(null);
    try {
      await request?.run();
      close();
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AlertDialog.Root open={request !== null} onOpenChange={(next) => !next && close()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={OVERLAY} />
        <AlertDialog.Content className={SHEET} {...returnFocus}>
          <AlertDialog.Title className="text-xl font-bold">{shown?.title}</AlertDialog.Title>
          <AlertDialog.Description className="text-muted">{shown?.text}</AlertDialog.Description>
          {failure && <Notice tone="danger">{failure}</Notice>}
          <div className="flex flex-wrap justify-end gap-3">
            <AlertDialog.Cancel className={buttonClass('secondary')}>
              {t('app.cancel')}
            </AlertDialog.Cancel>
            <Button look={shown?.danger ? 'danger' : 'primary'} busy={busy} onClick={confirm}>
              {shown?.action}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** A secret link that is shown once. */
export function CopyLink({ label, url }: { label: string; url: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const input = useRef<HTMLInputElement>(null);
  async function copy() {
    input.current?.select();
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch {
      // Browsers only offer the clipboard over HTTPS. The old way still works at home.
      setState(document.execCommand('copy') ? 'copied' : 'manual');
    }
  }
  return (
    <div className="grid gap-3">
      <TextField ref={input} id="copy-link" label={label} value={url} readOnly />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={copy}>
          {state === 'copied' ? (
            <Check aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
          {t('app.copy')}
        </Button>
        <span role="status" className="text-muted">
          {state === 'copied' && t('app.copied')}
          {state === 'manual' && t('app.copyManually')}
        </span>
      </div>
    </div>
  );
}

// Toasts ----------------------------------------------------------------------

type Toast = { id: number; text: string; tone: 'good' | 'danger' };
const ToastContext = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => use(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const dismiss = useCallback(
    (id: number) => setToasts((all) => all.filter((x) => x.id !== id)),
    [],
  );
  const show = useCallback(
    (text: string, tone: Toast['tone'] = 'good') => {
      nextId.current += 1;
      const id = nextId.current;
      setToasts((all) => [...all.slice(-2), { id, text, tone }]);
      setTimeout(() => dismiss(id), tone === 'good' ? 5000 : 10_000);
    },
    [dismiss],
  );
  return (
    <ToastContext value={useMemo(() => show, [show])}>
      {children}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-24 z-50 grid justify-items-center gap-2 lg:bottom-6"
      >
        {toasts.map(({ id, text, tone }) => (
          <div
            key={id}
            className={cx(
              'pointer-events-auto flex items-center gap-3 rounded-xl border bg-panel py-1 pr-1 pl-4 shadow-lg',
              tone === 'good' ? 'border-good' : 'border-danger text-danger',
            )}
          >
            <span>{text}</span>
            <button
              type="button"
              aria-label={t('app.close')}
              onClick={() => dismiss(id)}
              className="grid size-10 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext>
  );
}
