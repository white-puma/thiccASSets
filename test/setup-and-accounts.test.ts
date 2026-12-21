import { expect, test } from 'vitest';
import { PASSWORD, SETTINGS, TestServer } from './helpers.ts';

const account = { name: 'Alex', email: 'alex@example.com', password: PASSWORD };

test('first start creates an administrator and a household, once', async () => {
  const server = await TestServer.start();
  const visitor = server.client();
  expect((await visitor.get('/status')).body.setupComplete).toBe(false);

  const created = await visitor.post('/setup', { account, household: SETTINGS });
  expect(created.status).toBe(201);
  expect((await visitor.get('/status')).body.setupComplete).toBe(true);

  const me = (await visitor.get('/me')).body;
  expect(me).toMatchObject({ email: 'alex@example.com', isSystemAdmin: true });
  expect(me.memberships).toMatchObject([
    { role: 'household_admin', household: { name: 'Peach Street', currency: 'AUD' } },
  ]);

  const second = await server
    .client()
    .post('/setup', { account: { ...account, email: 'eve@example.com' }, household: SETTINGS });
  expect(second).toMatchObject({ status: 409, body: { error: { code: 'setup_complete' } } });
});

test('two people finishing setup at the same moment create one administrator', async () => {
  const server = await TestServer.start();
  const results = await Promise.all(
    ['a@example.com', 'b@example.com'].map((email) =>
      server.client().post('/setup', { account: { ...account, email }, household: SETTINGS }),
    ),
  );
  expect(results.map((r) => r.status).toSorted()).toEqual([201, 409]);
});

test('setup explains which details are not valid', async () => {
  const server = await TestServer.start();
  const { status, body } = await server.client().post('/setup', {
    account: { ...account, password: 'short' },
    household: { ...SETTINGS, timeZone: 'Mars/Olympus' },
  });
  expect(status).toBe(400);
  expect(Object.keys(body.error.fields).toSorted()).toEqual([
    'account.password',
    'household.timeZone',
  ]);
});

test('signing in and out', async () => {
  const server = await TestServer.start();
  await server.setUp();
  const client = server.client();

  const wrongPassword = await client.signIn('alex@example.com', 'not the password');
  const wrongEmail = await client.signIn('nobody@example.com');
  expect(wrongPassword.status).toBe(401);
  expect(wrongEmail.body).toEqual(wrongPassword.body);

  expect((await client.signIn('ALEX@example.com')).status).toBe(204);
  expect((await client.get('/me')).status).toBe(200);
  const stolen = new Map(client.cookies);
  expect((await client.delete('/session')).status).toBe(204);
  for (const [name, value] of stolen) client.cookies.set(name, value);
  expect((await client.get('/me')).status).toBe(401);
});

test('session cookies are hidden from scripts, and secure when the address is', async () => {
  const server = await TestServer.start({ TRUST_PROXY: 'true' });
  await server.setUp();
  const body = { email: 'alex@example.com', password: PASSWORD };

  const plain = await server.client().post('/session', body);
  expect(String(plain.headers['set-cookie'])).toMatch(/HttpOnly/i);
  expect(String(plain.headers['set-cookie'])).toMatch(/SameSite=Lax/i);
  expect(String(plain.headers['set-cookie'])).not.toMatch(/Secure/);

  const https = await server
    .client()
    .post('/session', body, { 'x-forwarded-proto': 'https', origin: 'https://home.test' });
  expect(https.status).toBe(204);
  expect(String(https.headers['set-cookie'])).toMatch(/Secure/);
});

test('guessing passwords is slowed down', async () => {
  const server = await TestServer.start();
  await server.setUp();
  const client = server.client();
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) {
    statuses.push((await client.signIn('alex@example.com', `guess number ${i}`)).status);
  }
  expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
  expect(statuses.slice(10)).toEqual([429, 429]);
});

test('changes sent by another website are refused', async () => {
  const server = await TestServer.start();
  const { admin } = await server.setUp();
  const attempt = (headers: Record<string, string>) =>
    admin.call('PATCH', '/me', { body: { name: 'Hacked' }, headers });

  expect((await attempt({ origin: 'https://evil.example' })).body.error.code).toBe('bad_origin');
  expect((await attempt({ origin: 'null' })).body.error.code).toBe('bad_origin');
  expect((await admin.get('/me')).body.name).toBe('Alex');
  // A reverse proxy that ends HTTPS leaves the host the same.
  expect((await attempt({ origin: 'https://home.test' })).status).toBe(200);
});

test('changing a password needs the old one and signs out other devices', async () => {
  const server = await TestServer.start();
  const { admin } = await server.setUp();
  const phone = server.client();
  await phone.signIn('alex@example.com');
  expect((await admin.get('/me/sessions')).body).toHaveLength(2);

  const newPassword = 'a different long password';
  const refused = await admin.put('/me/password', { currentPassword: 'wrong one', newPassword });
  expect(refused.body.error).toMatchObject({
    code: 'wrong_password',
    fields: { currentPassword: 'wrong_password' },
  });

  const changed = await admin.put('/me/password', { currentPassword: PASSWORD, newPassword });
  expect(changed.status).toBe(204);
  expect((await admin.get('/me')).status).toBe(200);
  expect((await phone.get('/me')).status).toBe(401);
  expect((await phone.signIn('alex@example.com')).status).toBe(401);
  expect((await phone.signIn('alex@example.com', newPassword)).status).toBe(204);
});

test('people can end their own sessions but nobody else’s', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const [samSession] = (await sam.get('/me/sessions')).body;
  expect((await admin.delete(`/me/sessions/${samSession.id}`)).status).toBe(404);
  expect((await sam.get('/me')).status).toBe(200);
  expect((await sam.delete(`/me/sessions/${samSession.id}`)).status).toBe(204);
  expect((await sam.get('/me')).status).toBe(401);
});

test('changing an email address needs the password and a free address', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  await server.addMember(admin, householdId, 'member', 'Sam');
  const change = (email: string, password = PASSWORD) =>
    admin.put('/me/email', { email, password });
  expect((await change('new@example.com', 'nope nope')).body.error.code).toBe('wrong_password');
  expect((await change('sam@example.com')).body.error.code).toBe('email_taken');
  expect((await change('new@example.com')).status).toBe(204);
  expect((await server.client().signIn('new@example.com')).status).toBe(204);
});

test('a system administrator can hand out a reset link that works once', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const { id } = (await sam.get('/me')).body;

  const first = (await admin.post(`/admin/users/${id}/reset-link`)).body.token;
  const { token } = (await admin.post(`/admin/users/${id}/reset-link`)).body;
  const visitor = server.client();
  expect((await visitor.get(`/password-resets/${first}`)).status).toBe(404);
  expect((await visitor.get(`/password-resets/${token}`)).body.email).toBe('sam@example.com');

  const password = 'brand new password';
  expect((await visitor.post(`/password-resets/${token}`, { password })).status).toBe(204);
  expect((await visitor.post(`/password-resets/${token}`, { password })).status).toBe(404);
  expect((await sam.get('/me')).status).toBe(401);
  expect((await visitor.signIn('sam@example.com', password)).status).toBe(204);

  const stored = JSON.stringify(server.running.db.$client.prepare('select * from audit_log').all());
  expect(stored).not.toContain(token);
});

test('disabling an account ends its sessions and blocks signing in', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const { id } = (await sam.get('/me')).body;

  expect((await admin.patch(`/admin/users/${id}`, { disabled: true })).body.disabled).toBe(true);
  expect((await sam.get('/me')).status).toBe(401);
  expect((await sam.signIn('sam@example.com')).body.error.code).toBe('invalid_credentials');
  expect((await sam.get('/me')).status).toBe(401);

  await admin.patch(`/admin/users/${id}`, { disabled: false });
  expect((await sam.signIn('sam@example.com')).status).toBe(204);
});

test('the last system administrator cannot be removed', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const { id } = (await admin.get('/me')).body;
  for (const change of [{ disabled: true }, { isSystemAdmin: false }]) {
    expect((await admin.patch(`/admin/users/${id}`, change)).body.error.code).toBe(
      'last_system_admin',
    );
  }
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const samId = (await sam.get('/me')).body.id;
  await admin.patch(`/admin/users/${samId}`, { isSystemAdmin: true });
  expect((await admin.patch(`/admin/users/${id}`, { isSystemAdmin: false })).status).toBe(200);
  expect((await admin.get('/admin/users')).status).toBe(403);
});
