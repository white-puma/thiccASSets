import { createToken, hashToken } from '../tokens.ts';

const LIFETIME_MS = 5 * 60 * 1000;

/**
 * Permission to download one backup, given after a password check. It works for a few minutes and
 * only for whoever asked, and it lives in memory because a restart may as well end it.
 */
export function createDownloadLinks() {
  const links = new Map<string, { name: string; userId: string; expiresAt: number }>();
  const forgetExpired = () => {
    for (const [hash, { expiresAt }] of links) if (expiresAt <= Date.now()) links.delete(hash);
  };
  return {
    create(name: string, userId: string): { token: string; expiresAt: string } {
      forgetExpired();
      const { token, hash } = createToken();
      const expiresAt = Date.now() + LIFETIME_MS;
      links.set(hash, { name, userId, expiresAt });
      return { token, expiresAt: new Date(expiresAt).toISOString() };
    },
    /** The backup this link is for, or null if it is unknown, too old or somebody else's. */
    find(token: string, userId: string): string | null {
      forgetExpired();
      const link = links.get(hashToken(token));
      return link?.userId === userId ? link.name : null;
    },
  };
}
