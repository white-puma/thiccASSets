import { expect, test } from 'vitest';
import { createLogger } from '../src/server/logger.ts';

test.each([
  ['/api/v1/invitations/s3cret/register', '/api/v1/invitations/[secret]/register'],
  ['/api/v1/password-resets/s3cret', '/api/v1/password-resets/[secret]'],
  ['/api/v1/admin/backup-downloads/s3cret', '/api/v1/admin/backup-downloads/[secret]'],
])('the secret in %s stays out of the log', (url, logged) => {
  const lines: string[] = [];
  const log = createLogger('info', { write: (line) => void lines.push(line) });
  log.info({ req: { method: 'GET', url } }, 'incoming request');
  expect(lines.join('')).not.toContain('s3cret');
  expect(JSON.parse(lines[0] ?? '').req.url).toBe(logged);
});
