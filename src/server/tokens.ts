import { createHash, randomBytes } from 'node:crypto';

/** A secret for a one-time link. Only its hash is stored, so a leaked database reveals no links. */
export function createToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
