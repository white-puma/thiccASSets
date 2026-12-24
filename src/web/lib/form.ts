import type { TFunction } from 'i18next';
import { type SyntheticEvent, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { ApiError } from './api.ts';
import i18n from './i18n.ts';

function describeIssue(t: TFunction, issue: z.core.$ZodIssue): string {
  if ('origin' in issue && issue.origin === 'number') return t('validation.invalid');
  if (issue.code === 'too_small') {
    return Number(issue.minimum) <= 1
      ? t('validation.required')
      : t('validation.tooShort', { count: Number(issue.minimum) });
  }
  if (issue.code === 'too_big') return t('validation.tooLong', { count: Number(issue.maximum) });
  if (issue.code === 'invalid_format' && issue.format === 'email') return t('validation.email');
  return t('validation.invalid');
}

export function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : 'internal';
  return i18n.t(`errors.${code}`);
}

/**
 * Checks a form with the same schema the server uses, so both always agree. The server's answer
 * still decides: anything it refuses is shown next to the field it is about.
 */
export function useForm<S extends z.ZodType, V extends Record<string, unknown>>({
  schema,
  initial,
  prepare = (values) => values,
  onSubmit,
}: {
  schema: S;
  initial: V;
  /** Turns what was typed into what the schema expects, such as a price into cents. */
  prepare?: (values: V) => unknown;
  onSubmit: (values: z.output<S>) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  const idOf = (name: string) => `${formId}-${name.replaceAll('.', '-')}`;
  const focusField = (name: string) => {
    const input = document.getElementById(idOf(name));
    // A field in a folded section cannot be focused.
    const section = input?.closest('details');
    if (section) section.open = true;
    input?.focus();
  };

  /** One bad tag, at "tags.3", is shown at the field "tags". */
  const fieldOf = (path: PropertyKey[]) => {
    for (let length = path.length; length > 0; length--) {
      const name = path.slice(0, length).join('.');
      if (name in values) return name;
    }
    return path.join('.');
  };

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    const parsed = schema.safeParse(prepare(values));
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        found[fieldOf(issue.path)] ??= describeIssue(t, issue);
      }
      setErrors(found);
      focusField(Object.keys(found)[0] ?? '');
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await onSubmit(parsed.data);
    } catch (error) {
      const fields = error instanceof ApiError ? Object.keys(error.fields) : [];
      const known = fields.filter((name) => name in values);
      if (known.length > 0) {
        const text = (error as ApiError).code === 'validation' ? t('validation.invalid') : null;
        setErrors(Object.fromEntries(known.map((name) => [name, text ?? errorText(error)])));
        focusField(known[0] ?? '');
      } else setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return {
    values,
    busy,
    failure,
    submit,
    set: (change: Partial<V>) => {
      setValues((old) => ({ ...old, ...change }));
      setErrors((old) =>
        Object.fromEntries(Object.entries(old).filter(([name]) => !(name in change))),
      );
    },
    reset: (next: V = initial) => {
      setValues(next);
      setErrors({});
      setFailure(null);
    },
    /** Everything a text box or list needs to take part in the form. */
    field<K extends keyof V & string>(name: K) {
      return {
        id: idOf(name),
        name,
        value: values[name] as string,
        error: errors[name],
        onChange: (event: { target: { value: string } }) => {
          setValues((old) => ({ ...old, [name]: event.target.value }));
          setErrors(({ [name]: _, ...rest }) => rest);
        },
      };
    },
  };
}

/** For a box that searches while somebody types, but not for every letter. */
export function useTyped(value: string, onChange: (text: string) => void) {
  const [text, setText] = useState(value);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sent = useRef(value);
  // The value can also change without this box, for example with the back button.
  useEffect(() => {
    if (value !== sent.current) setText(value);
    sent.current = value;
  }, [value]);
  useEffect(() => () => clearTimeout(waiting.current), []);
  const send = (next: string) => {
    clearTimeout(waiting.current);
    sent.current = next;
    onChange(next);
  };
  return {
    text,
    send: () => send(text),
    type: (next: string) => {
      setText(next);
      clearTimeout(waiting.current);
      waiting.current = setTimeout(() => send(next), 250);
    },
  };
}
