import type { TFunction } from 'i18next';
import { type SyntheticEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { ApiError } from './api.ts';
import i18n from './i18n.ts';

function describeIssue(t: TFunction, issue: z.core.$ZodIssue): string {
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
  onSubmit,
}: {
  schema: S;
  initial: V;
  onSubmit: (values: z.output<S>) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formId = useId();

  const focusField = (name: string) =>
    document.getElementById(`${formId}-${name.replaceAll('.', '-')}`)?.focus();

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        found[issue.path.join('.')] ??= describeIssue(t, issue);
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
    set: (change: Partial<V>) => setValues((old) => ({ ...old, ...change })),
    reset: (next: V = initial) => {
      setValues(next);
      setErrors({});
      setFailure(null);
    },
    /** Everything a text box or list needs to take part in the form. */
    field<K extends keyof V & string>(name: K) {
      return {
        id: `${formId}-${name}`,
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
