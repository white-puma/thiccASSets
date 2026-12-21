import { expect, test } from 'vitest';
import { PASSWORD, SETTINGS, TestServer } from './helpers.ts';

test('an invitation creates an account, joins the household and works once', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const invite = await admin.post(`/households/${householdId}/invitations`, {
    role: 'member',
    note: 'For Sam',
  });
  expect(invite.status).toBe(201);

  const sam = server.client();
  const { token } = invite.body;
  expect((await sam.get(`/invitations/${token}`)).body).toMatchObject({
    householdName: 'Peach Street',
    role: 'member',
    invitedBy: 'Alex',
  });
  const account = { name: 'Sam', email: 'sam@example.com', password: PASSWORD };
  expect((await sam.post(`/invitations/${token}/register`, account)).status).toBe(201);
  expect((await sam.get('/me')).body.memberships[0].role).toBe('member');
  expect((await sam.get('/me')).body.isSystemAdmin).toBe(false);

  const again = { ...account, email: 'second@example.com' };
  const reuse = await server.client().post(`/invitations/${token}/register`, again);
  expect(reuse.body.error.code).toBe('link_invalid');

  // The list shows who is waiting, but never the secret.
  const second = await admin.post(`/households/${householdId}/invitations`, { role: 'guest' });
  const listed = await admin.get(`/households/${householdId}/invitations`);
  expect(listed.body).toHaveLength(1);
  expect(JSON.stringify(listed.body)).not.toContain(second.body.token);
});

test('a revoked or expired invitation stops working', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const path = `/households/${householdId}/invitations`;
  const revoked = (await admin.post(path, { role: 'member' })).body;
  const expired = (await admin.post(path, { role: 'member' })).body;
  await admin.delete(`${path}/${revoked.id}`);
  server.running.db.$client
    .prepare('update invitation set expires_at = ? where id = ?')
    .run(Date.now() - 1, expired.id);
  for (const { token } of [revoked, expired]) {
    expect((await server.client().get(`/invitations/${token}`)).status).toBe(404);
  }
});

test('somebody with an account can join a second household', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const other = (await admin.post('/households', { ...SETTINGS, name: 'Beach House' })).body.id;
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');

  const invite = await admin.post(`/households/${other}/invitations`, { role: 'read_only' });
  const accept = `/invitations/${invite.body.token}/accept`;
  expect((await server.client().post(accept)).status).toBe(401);
  expect((await sam.post(accept)).body.householdId).toBe(other);
  expect(
    (await sam.get('/me')).body.memberships.map((m: { role: string }) => m.role).toSorted(),
  ).toEqual(['member', 'read_only']);

  const repeat = await admin.post(`/households/${other}/invitations`, { role: 'member' });
  const joinedTwice = await sam.post(`/invitations/${repeat.body.token}/accept`);
  expect(joinedTwice.body.error.code).toBe('already_member');
});

test('an invitation can belong to somebody already listed as a person', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const people = `/households/${householdId}/people`;
  const child = (await admin.post(people, { name: 'Robin', relationship: 'Child' })).body;
  const invite = await admin.post(`/households/${householdId}/invitations`, {
    role: 'member',
    personId: child.id,
  });
  await server.client().post(`/invitations/${invite.body.token}/register`, {
    name: 'Robin',
    email: 'robin@example.com',
    password: PASSWORD,
  });
  const listed = (await admin.get(people)).body;
  expect(listed).toHaveLength(2);
  expect(listed.find((p: { id: string }) => p.id === child.id)).toMatchObject({
    relationship: 'Child',
    hasAccount: true,
  });
});

test('a household always keeps an administrator', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const members = (await admin.get(`/households/${householdId}/members`)).body;
  const idOf = (name: string) => members.find((m: { name: string }) => m.name === name).id;
  const at = (name: string) => `/households/${householdId}/members/${idOf(name)}`;

  for (const attempt of [
    admin.patch(at('Alex'), { role: 'member' }),
    admin.delete(at('Alex')),
    admin.delete(`/households/${householdId}/membership`),
  ]) {
    expect((await attempt).body.error.code).toBe('last_household_admin');
  }
  expect((await admin.patch(at('Sam'), { role: 'household_admin' })).body.role).toBe(
    'household_admin',
  );
  expect((await admin.delete(`/households/${householdId}/membership`)).status).toBe(204);
  expect((await sam.get(`/households/${householdId}/members`)).body).toHaveLength(1);
});

test('somebody who leaves stays in the list of people, without access', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  await sam.delete(`/households/${householdId}/membership`);
  expect((await sam.get(`/households/${householdId}`)).status).toBe(404);
  const people = (await admin.get(`/households/${householdId}/people`)).body;
  expect(people.find((p: { name: string }) => p.name === 'Sam').hasAccount).toBe(false);
});

test('the second of two people editing the same thing is told, not overwritten', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const at = `/households/${householdId}`;
  expect((await admin.put(at, { ...SETTINGS, name: 'First', version: 1 })).body).toMatchObject({
    name: 'First',
    version: 2,
  });
  const late = await admin.put(at, { ...SETTINGS, name: 'Second', version: 1 });
  expect(late).toMatchObject({ status: 409, body: { error: { code: 'conflict' } } });
  expect((await admin.get(at)).body.name).toBe('First');

  const person = (await admin.post(`${at}/people`, { name: 'Grandpa' })).body;
  const path = `${at}/people/${person.id}`;
  await admin.put(path, { name: 'Grandad', version: 1 });
  expect((await admin.put(path, { name: 'Pop', version: 1 })).body.error.code).toBe('conflict');
});

test('people without accounts can be added, changed and deleted', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const path = `/households/${householdId}/people`;
  const { body: plumber } = await admin.post(path, { name: '  Pat  ', relationship: 'Plumber' });
  expect(plumber).toMatchObject({ name: 'Pat', hasAccount: false });
  expect((await admin.post(path, { name: '   ' })).body.error.fields).toHaveProperty('name');
  expect((await admin.delete(`${path}/${plumber.id}`)).status).toBe(204);

  const [self] = (await admin.get(path)).body;
  expect((await admin.delete(`${path}/${self.id}`)).body.error.code).toBe('has_account');
});

test('activity records who did what, newest first and in pages', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  for (let i = 0; i < 5; i++) {
    await admin.post(`/households/${householdId}/people`, { name: `Person ${i}` });
  }
  const path = `/households/${householdId}/activity`;
  const first = (await admin.get(`${path}?limit=4`)).body;
  expect(first.entries[0]).toMatchObject({
    action: 'person.created',
    actorName: 'Alex',
    targetName: 'Person 4',
  });
  const second = (await admin.get(`${path}?limit=4&before=${first.nextBefore}`)).body;
  expect(second.entries.map((e: { action: string }) => e.action)).toEqual([
    'person.created',
    'household.created',
  ]);
  expect(second.nextBefore).toBeNull();
  // System events belong to the installation, not to a household.
  expect((await admin.get('/admin/activity')).body.entries[0].action).toBe('system.set_up');
});
