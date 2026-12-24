import { z } from 'zod';
import type { CustomField } from './schemas.ts';

/** "1,234.5" and "12,5" as a computer writes them. */
function readNumber(text: string): string | null {
  const plain = text.replaceAll(/\s/g, '');
  const grouped = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(plain);
  const number = grouped ? plain.replaceAll(',', '') : plain.replace(/^(-?\d+),(\d+)$/, '$1.$2');
  return /^-?\d{1,12}(\.\d{1,6})?$/.test(number) ? String(Number(number)) : null;
}

/** Only addresses of web pages, so that a link can never run anything. */
function readLink(text: string): string | null {
  const address = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
  const url = URL.parse(address);
  return url && /^https?:$/.test(url.protocol) && !url.username && url.href.length <= 1000
    ? url.href
    : null;
}

/**
 * Puts what somebody filled in into the form it is stored in, which is always text: "12.5",
 * "2026-12-24", "true", or the ID of a choice. Gives null for anything that does not fit.
 */
export function readFieldValue(
  { type, choices }: Pick<CustomField, 'type' | 'choices'>,
  value: string,
): string | null {
  const text = value.trim();
  switch (type) {
    case 'text':
      return text;
    case 'number':
      return readNumber(text);
    case 'date':
      return z.iso.date().safeParse(text).success ? text : null;
    case 'yesNo':
      return text === 'true' || text === 'false' ? text : null;
    case 'choice':
      return choices.some((choice) => choice.id === text) ? text : null;
    case 'link':
      return readLink(text);
  }
}
