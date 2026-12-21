import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { loadConfig } from '../src/server/config.ts';
import { findNetworkShare, networkShareName } from '../src/server/db/network-share.ts';
import { tempDir } from './helpers.ts';

test('blank settings count as not set', () => {
  const config = loadConfig({ DATA_DIR: tempDir(), PORT: '', PUBLIC_URL: '', TRUST_PROXY: '' });
  expect(config).toMatchObject({ port: 8080, publicUrl: null, trustProxy: false });
});

test('mistakes are explained by setting name', () => {
  const load = () => loadConfig({ DATA_DIR: tempDir(), PORT: 'eighty', BACKUP_TIME: '3am' });
  expect(load).toThrow(/PORT/);
  expect(load).toThrow(/BACKUP_TIME: must be a 24-hour time/);
});

test('the signing key is created once and only its owner can read it', () => {
  const dir = tempDir();
  const first = loadConfig({ DATA_DIR: dir });
  expect(first.secret.length).toBeGreaterThan(40);
  expect(loadConfig({ DATA_DIR: dir }).secret).toBe(first.secret);
  expect(statSync(first.paths.secret).mode & 0o777).toBe(0o600);
});

test('an empty or damaged signing key is refused, never used', () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'secret.key'), '');
  expect(() => loadConfig({ DATA_DIR: dir })).toThrow(/secret\.key is damaged/);
});

test('a proxy address list is passed on as it is', () => {
  const config = loadConfig({ DATA_DIR: tempDir(), TRUST_PROXY: '10.0.0.1,172.16.0.0/12' });
  expect(config.trustProxy).toBe('10.0.0.1,172.16.0.0/12');
});

test('a data folder on a network share is recognised, and a local disk is not', () => {
  // The same number can arrive as a negative one, depending on the processor.
  expect([0x6969, 0xff534d42, -0xacb2be].map(networkShareName)).toEqual(['NFS', 'SMB', 'SMB']);
  expect(findNetworkShare(tempDir())).toBeNull();
});
