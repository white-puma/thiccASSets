import { expect, test } from 'vitest';
import { type Capability, ROLES, roleCan } from '../src/shared/access.ts';
import { type Client, SETTINGS, TestServer } from './helpers.ts';

interface Route {
  method: string;
  path: string;
  access: 'public' | 'user' | 'system-admin' | { household: Capability };
}

/** Reads every route from the published API description, so a new one is tested by itself. */
function listRoutes(server: TestServer): Route[] {
  const { paths } = server.running.app.swagger() as unknown as {
    paths: Record<string, Record<string, { 'x-access': Route['access'] }>>;
  };
  return Object.entries(paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({
      method: method.toUpperCase(),
      path,
      access: operation['x-access'],
    })),
  );
}

const fill = (path: string, householdId: string) =>
  path
    .replace('{householdId}', householdId)
    .replace('{token}', 'x'.repeat(43))
    .replaceAll(/\{\w+\}/g, 'missing');

const send = (client: Client, route: Route, householdId: string) =>
  client.call(route.method, fill(route.path, householdId), {
    ...(['POST', 'PUT', 'PATCH'].includes(route.method) && { body: {} }),
  });

test('every route says who may use it', async () => {
  const server = await TestServer.start();
  const routes = listRoutes(server);
  expect(routes.length).toBeGreaterThan(30);
  expect(routes.filter((r) => !r.access)).toEqual([]);
  expect(
    routes
      .filter((r) => r.access === 'public')
      .map((r) => `${r.method} ${r.path}`)
      .toSorted(),
  ).toMatchInlineSnapshot(`
    [
      "GET /api/v1/invitations/{token}",
      "GET /api/v1/password-resets/{token}",
      "GET /api/v1/status",
      "POST /api/v1/invitations/{token}/register",
      "POST /api/v1/password-resets/{token}",
      "POST /api/v1/session",
      "POST /api/v1/setup",
    ]
  `);
});

test('nothing but the public routes answers a visitor', async () => {
  const server = await TestServer.start();
  const { householdId } = await server.setUp();
  const visitor = server.client();
  for (const route of listRoutes(server)) {
    if (route.access === 'public') continue;
    const { status } = await send(visitor, route, householdId);
    expect(status, `${route.method} ${route.path}`).toBe(401);
  }
  expect((await visitor.get('/api/docs/json')).status).toBe(401);
});

test('no household route answers somebody from another household', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const other = (await admin.post('/households', { ...SETTINGS, name: 'Next Door' })).body.id;
  const neighbour = await server.addMember(admin, other, 'household_admin', 'Nat');

  for (const route of listRoutes(server)) {
    if (typeof route.access !== 'object') continue;
    const real = await send(neighbour, route, householdId);
    const invented = await send(neighbour, route, 'no-such-household');
    expect(real.status, `${route.method} ${route.path}`).toBe(404);
    // The answer must not reveal which households exist.
    expect(real.body).toEqual(invented.body);
  }
});

test('a record cannot be reached through a different household', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const other = (await admin.post('/households', { ...SETTINGS, name: 'Next Door' })).body.id;
  const nat = await server.addMember(admin, other, 'household_admin', 'Nat');

  const person = (await admin.post(`/households/${householdId}/people`, { name: 'Grandpa' })).body;
  const [member] = (await admin.get(`/households/${householdId}/members`)).body;
  const invitation = (await admin.post(`/households/${householdId}/invitations`, { role: 'guest' }))
    .body;

  const through = `/households/${other}`;
  const update = { name: 'Taken', version: 1 };
  expect((await nat.put(`${through}/people/${person.id}`, update)).status).toBe(404);
  expect((await nat.delete(`${through}/people/${person.id}`)).status).toBe(404);
  expect((await nat.patch(`${through}/members/${member.id}`, { role: 'guest' })).status).toBe(404);
  expect((await nat.delete(`${through}/members/${member.id}`)).status).toBe(404);
  expect((await nat.delete(`${through}/invitations/${invitation.id}`)).status).toBe(404);
  const link = { role: 'member', personId: person.id };
  expect((await nat.post(`${through}/invitations`, link)).status).toBe(404);

  expect((await admin.get(`/households/${householdId}/people`)).body).toHaveLength(2);
  expect((await admin.get(`/households/${householdId}/invitations`)).body).toHaveLength(1);
});

test('each role can use exactly what its capabilities allow', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const routes = listRoutes(server).filter(
    // Leaving is allowed for every role, and would end the test early.
    (r) => typeof r.access === 'object' && !r.path.endsWith('/membership'),
  );
  for (const role of ROLES) {
    const client = await server.addMember(admin, householdId, role, `Test-${role}`);
    for (const route of routes) {
      const { household } = route.access as { household: Capability };
      const { status } = await send(client, route, householdId);
      const allowed = status !== 403 && status !== 401;
      expect(allowed, `${role}: ${route.method} ${route.path}`).toBe(roleCan(role, household));
    }
  }
});

test('only system administrators reach administration', async () => {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const helper = await server.addMember(admin, householdId, 'household_admin', 'Helper');
  for (const route of listRoutes(server)) {
    if (route.access !== 'system-admin') continue;
    const { status } = await send(helper, route, householdId);
    expect(status, `${route.method} ${route.path}`).toBe(403);
  }
});

test('a system administrator does not see inside households they do not belong to', async () => {
  const server = await TestServer.start();
  const { admin } = await server.setUp();
  const other = (await admin.post('/households', { ...SETTINGS, name: 'Next Door' })).body.id;
  await server.addMember(admin, other, 'household_admin', 'Nat');
  expect((await admin.delete(`/households/${other}/membership`)).status).toBe(204);

  expect((await admin.get(`/households/${other}`)).status).toBe(404);
  expect((await admin.get(`/households/${other}/people`)).status).toBe(404);
  const listed = (await admin.get('/admin/households')).body;
  expect(listed.find((h: { id: string }) => h.id === other)).toMatchObject({
    name: 'Next Door',
    memberCount: 1,
  });
});
