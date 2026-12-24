import { expect, test } from 'vitest';
import { type Client, openHousehold, PASSWORD, SETTINGS, TestServer } from './helpers.ts';

const yes = (householdIds: string[] = []) => ({ password: PASSWORD, householdIds });
const idOf = async (client: Client) => (await client.get('/me')).body.id;

test('an account goes for good, and the household keeps what it was given', async () => {
  const house = await openHousehold();
  const { server, admin, base, householdId, as, get } = house;
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const own = as(sam);
  const userId = await idOf(sam);
  const people = (await get('/people')) as { id: string; name: string }[];
  const samAsPerson = people.find(({ name }) => name === 'Sam')?.id;
  const drill = await own.add('Drill', { ownerId: samAsPerson });
  const diary = await own.add('Diary', { isPrivate: true, tags: ['secret'] });
  const view = { name: 'Tools', shared: true, filters: { q: 'drill' } };
  await own.send('post', '/views', view);
  await own.send('post', '/views', { ...view, name: 'Mine', shared: false });
  expect((await sam.get('/me/deletion')).body).toEqual({
    households: [],
    onlyAdminOf: [],
    lastSystemAdmin: false,
  });

  const wrong = await sam.post('/me/deletion', { ...yes(), password: 'something else' });
  expect(wrong.status).toBe(400);
  expect(wrong.body.error.code).toBe('wrong_password');
  expect((await sam.post('/me/deletion', yes())).status).toBe(204);
  expect((await sam.get('/me')).status).toBe(401);
  const again = { email: 'sam@example.com', password: PASSWORD };
  expect((await server.client().post('/session', again)).status).toBe(401);

  // What Sam added for everybody is still there, with the name.
  expect((await get(`/assets/${drill.id}`)).ownerId).toBe(samAsPerson);
  expect(await get('/people')).toContainEqual(
    expect.objectContaining({ id: samAsPerson, name: 'Sam', hasAccount: false }),
  );
  expect(await get('/views')).toEqual([expect.objectContaining({ name: 'Tools', editable: true })]);
  const { entries } = (await admin.get(`${base}/activity`)).body;
  expect(entries[0]).toMatchObject({ actorName: 'Sam', action: 'member.left' });
  expect((await admin.get('/admin/activity')).body.entries[0]).toMatchObject({
    actorName: 'Sam',
    action: 'user.deleted',
    targetName: 'Sam',
  });

  // What was private is gone, and nothing is left that belongs to the account.
  const { $client } = server.running.db;
  const count = (sql: string, ...values: string[]) =>
    $client
      .prepare(`select count(*) from ${sql}`)
      .pluck()
      .get(...values);
  expect(count('asset where id = ?', diary.id)).toBe(0);
  expect(count('tag')).toBe(0);
  expect(count("audit_log where target_name = 'Diary'")).toBe(0);
  expect(await get('/private-items')).toEqual([]);
  for (const table of ['account', 'session', 'membership', 'saved_view']) {
    expect(count(`${table} where user_id = ?`, userId), table).toBe(0);
  }
  expect($client.pragma('foreign_key_check')).toEqual([]);

  // The address is free again.
  const back = await server.addMember(admin, householdId, 'member', 'Sam');
  expect((await back.get(`${base}/assets/${diary.id}`)).status).toBe(404);
});

test('a household where nobody else is goes along, but only if that was agreed to', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  await admin.patch('/admin/settings', { openHouseholds: true });
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const boat = (await sam.post('/households', { ...SETTINGS, name: 'Boat' })).body.id;
  const club = (await sam.post('/households', { ...SETTINGS, name: 'Club' })).body.id;
  const kim = await server.addMember(sam, club, 'member', 'Kim');
  const shed = await sam.post(`/households/${boat}/locations`, { name: 'Cabin', parentId: null });
  const inside = { name: 'Rope', stock: { locationId: shed.body.id }, tags: ['blue'] };
  expect((await sam.post(`/households/${boat}/assets`, inside)).status).toBe(201);

  const userId = await idOf(sam);
  expect((await admin.get(`/admin/users/${userId}/deletion`)).body).toEqual({
    households: [{ id: boat, name: 'Boat' }],
    onlyAdminOf: ['Club'],
    lastSystemAdmin: false,
  });
  const refused = await sam.post('/me/deletion', yes([boat]));
  expect(refused.body.error.code).toBe('last_household_admin');

  const [, member] = (await sam.get(`/households/${club}/members`)).body.toSorted(
    (a: { name: string }, b: { name: string }) => b.name.localeCompare(a.name),
  );
  await sam.patch(`/households/${club}/members/${member.id}`, { role: 'household_admin' });
  for (const ids of [[], [boat, club], [club]]) {
    expect((await sam.post('/me/deletion', yes(ids))).body.error.code).toBe('conflict');
  }
  expect((await sam.get(`/households/${boat}/assets`)).body.total).toBe(1);

  // A server administrator can do it as well, with their own password.
  const path = `/admin/users/${userId}/deletion`;
  expect((await admin.post(path, { ...yes([boat]), password: 'not mine' })).status).toBe(400);
  expect((await admin.post(path, yes([boat]))).status).toBe(204);
  expect((await sam.get('/me')).status).toBe(401);
  expect((await admin.get(path)).status).toBe(404);
  const left = (await admin.get('/admin/households')).body.map((h: { name: string }) => h.name);
  expect(left.toSorted()).toEqual(['Club', 'Peach Street']);
  expect((await kim.get(`/households/${club}/activity`)).body.entries[0]).toMatchObject({
    action: 'member.removed',
    targetName: 'Sam',
  });
  const actions = (await admin.get('/admin/activity')).body.entries.map(
    ({ action }: { action: string }) => action,
  );
  expect(actions.slice(0, 2)).toEqual(['user.deleted', 'household.deleted']);
  expect(server.running.db.$client.pragma('foreign_key_check')).toEqual([]);
});

test('the server keeps somebody who looks after it', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  expect((await admin.get('/me/deletion')).body).toMatchObject({
    lastSystemAdmin: true,
    households: [{ id: householdId }],
  });
  const answer = await admin.post('/me/deletion', yes([householdId]));
  expect(answer.body.error.code).toBe('last_system_admin');
  expect((await admin.get('/me')).status).toBe(200);
});

test('server administrators decide who can create a household', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const sam = await server.addMember(admin, householdId, 'guest', 'Sam');
  const create = () => sam.post('/households', { ...SETTINGS, name: 'Boat' });
  expect((await sam.get('/me')).body.canCreateHouseholds).toBe(false);
  expect((await admin.get('/me')).body.canCreateHouseholds).toBe(true);
  expect((await create()).status).toBe(403);

  expect((await admin.patch('/admin/settings', { openHouseholds: true })).body).toEqual({
    openHouseholds: true,
  });
  await server.reboot();
  expect((await sam.get('/me')).body.canCreateHouseholds).toBe(true);
  const boat = await create();
  expect(boat.status).toBe(201);
  expect((await sam.get(`/households/${boat.body.id}/members`)).body).toHaveLength(1);

  await admin.patch('/admin/settings', { openHouseholds: false });
  expect((await create()).status).toBe(403);
  expect((await admin.get('/admin/activity')).body.entries[0]).toMatchObject({
    action: 'server.setting_changed',
    detail: { key: 'openHouseholds', value: false },
  });
});

test('the last member of a household can delete it', async () => {
  const { server, admin, base, householdId, add } = await openHousehold();
  const other = (await admin.post('/households', { ...SETTINGS, name: 'Boat' })).body.id;
  await add('Drill');
  const kim = await server.addMember(admin, householdId, 'household_admin', 'Kim');
  const refused = await admin.post(`${base}/deletion`, { password: PASSWORD });
  expect(refused.body.error.code).toBe('still_member');
  expect((await kim.delete(`${base}/membership`)).status).toBe(204);
  expect((await admin.post(`${base}/deletion`, { password: 'wrong' })).status).toBe(400);
  expect((await admin.post(`${base}/deletion`, { password: PASSWORD })).status).toBe(204);
  expect((await admin.get(base)).status).toBe(404);
  expect((await admin.get('/me')).body.memberships).toEqual([
    expect.objectContaining({ household: expect.objectContaining({ id: other }) }),
  ]);
  expect(server.running.db.$client.pragma('foreign_key_check')).toEqual([]);
});
