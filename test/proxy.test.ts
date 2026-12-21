import { expect, test } from 'vitest';
import { isNearestProxy } from '../src/server/http/proxy.ts';
import { Client, PASSWORD, SETTINGS, TestServer } from './helpers.ts';

/** Signs in through a reverse proxy, which adds the address it saw to the end of the list. */
const signIn = (client: Client, forwardedFor: string, proto = 'https') =>
  client.post(
    '/session',
    { email: 'alex@example.com', password: 'a wrong password' },
    { origin: `${proto}://home.test`, 'x-forwarded-for': forwardedFor, 'x-forwarded-proto': proto },
  );

test('a visitor cannot dodge the sign-in limit by inventing addresses', async () => {
  const server = await TestServer.start({ TRUST_PROXY: 'true' });
  const client = new Client(server);
  for (let i = 0; i < 10; i++) {
    expect((await signIn(client, `203.0.113.${i}, 198.51.100.7`)).status).toBe(401);
  }
  expect((await signIn(client, '203.0.113.99, 198.51.100.7')).status).toBe(429);
  // Somebody else behind the same proxy is not affected.
  expect((await signIn(client, '198.51.100.8')).status).toBe(401);
});

test('without TRUST_PROXY, forwarded headers mean nothing', async () => {
  const server = await TestServer.start();
  const client = new Client(server);
  for (let i = 0; i < 10; i++) await signIn(client, `203.0.113.${i}`);
  expect((await signIn(client, '203.0.113.99')).status).toBe(429);
});

test('cookies are marked secure exactly when the visitor used HTTPS', async () => {
  const server = await TestServer.start({ TRUST_PROXY: 'true' });
  const client = new Client(server);
  const account = { name: 'Alex', email: 'alex@example.com', password: PASSWORD };
  const headers = (proto: string) => ({
    origin: `${proto}://home.test`,
    'x-forwarded-proto': proto,
  });
  await client.post('/setup', { account, household: SETTINGS }, headers('http'));
  for (const [proto, secure] of [
    ['https', true],
    ['http', false],
  ] as const) {
    const answer = await client.post('/session', account, headers(proto));
    expect(answer.status).toBe(204);
    expect(/;\s*secure/i.test(String(answer.headers['set-cookie']))).toBe(secure);
  }
});

test('only the nearest machine on the home network counts as the proxy', () => {
  const near = ['127.0.0.1', '::1', '172.18.0.2', '::ffff:192.168.1.5', 'fd00::5', '100.100.1.1'];
  expect(near.filter((address) => !isNearestProxy(address, 0))).toEqual([]);
  expect(near.filter((address) => isNearestProxy(address, 1))).toEqual([]);
  const outside = ['203.0.113.5', '172.32.0.1', '::ffff:8.8.8.8', '2001:db8::1'];
  expect(outside.filter((address) => isNearestProxy(address, 0))).toEqual([]);
});
