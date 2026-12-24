import { expect, test } from 'vitest';
import type { Asset } from '../src/shared/schemas.ts';
import { type Client, openHousehold } from './helpers.ts';

/** Every word that is private in these tests has this in it. */
const SECRET = 'xylo';

/** Asks every address that shows something in a household, with the IDs of real records. */
async function lookEverywhere(
  { server, base }: Awaited<ReturnType<typeof openHousehold>>,
  client: Client,
  ids: Record<string, string>,
) {
  const { paths } = server.running.app.swagger() as {
    paths: Record<string, Record<string, unknown>>;
  };
  const answers: Record<string, unknown> = {};
  const queries = [
    '',
    `q=${SECRET}`,
    'view=trash',
    'view=archived',
    'isPrivate=true',
    'sort=value',
  ];
  for (const [path, methods] of Object.entries(paths)) {
    if (!('get' in methods) || !path.includes('{householdId}')) continue;
    const url = path
      .replace('/api/v1/households/{householdId}', base)
      .replace('{size}', 'full')
      .replaceAll(/\{(\w+)\}/g, (_, name) => ids[name] ?? 'missing');
    for (const query of /\/assets(\/export)?$|shared$/.test(path) ? queries : ['']) {
      const { status, body } = await client.get(`${url}${query && `?${query}`}`);
      answers[`${path} ${query}`] = { status, body };
    }
  }
  return answers;
}

test('something private leaves no trace anywhere for anybody else', async () => {
  const house = await openHousehold();
  const { server, admin, householdId, place, add, send, get, as } = house;
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const kim = await server.addMember(admin, householdId, 'household_admin', 'Kim');
  const own = as(sam);

  // A household where everything that counts or adds up assets has something in it.
  const shed = await place('Shed');
  const [category] = await get('/categories');
  const field = await send('post', '/fields', { name: 'Colour', type: 'text' });
  const everything = await send('post', '/insurance', { name: 'All', covers: 'everything' });
  const chosen = await send('post', '/insurance', { name: 'Some', covers: 'chosen' });
  const shared = await add('Case', { stock: { locationId: shed }, tags: ['music'] });
  await add('Case', { stock: { locationId: shed } });
  await admin.delete(`${house.base}/assets/${(await add('Old case')).id}`);

  const asked = { assetId: shared.id, policyId: everything.id };
  const before = await lookEverywhere(house, admin, asked);

  const secret: Asset = await own.add(`${SECRET}phone`, {
    isPrivate: true,
    description: `${SECRET} description`,
    notes: `${SECRET} notes`,
    assetTag: `${SECRET}-1`,
    serialNumber: `${SECRET}-serial`,
    tags: [`${SECRET}tag`, 'music'],
    categoryId: category.id,
    purchasePrice: 99_900,
    currentValue: 88_800,
    fields: { [field.id]: `${SECRET} red` },
    stock: { locationId: shed, spot: `${SECRET} spot` },
  });
  expect(secret).toMatchObject({ isPrivate: true, isYours: true });
  const at = `/assets/${secret.id}`;
  const file = await own.attach(secret.id, 'receipt', `${SECRET}.pdf`);
  await own.send('post', `${at}/links`, { assetId: shared.id, kind: 'accessory' });
  await own.send('post', `${at}/valuations`, { day: '2026-01-05', amount: 77_700 });
  await own.send('put', at, { ...secret, name: `${SECRET}phone 2`, version: 1 + 1 });
  await own.change([secret.id], { action: 'insure', policyId: chosen.id, insured: true });
  await own.change([secret.id], { action: 'move', to: null, makeHome: false });
  await own.change([secret.id], { action: 'move', to: shed, makeHome: true });
  // Two more, for the lists of what looks the same, the archive and the trash.
  const copies = [
    await own.add('Case', { isPrivate: true, stock: { locationId: shed } }),
    await own.add(`${SECRET}phone 2`, { isPrivate: true }),
    await own.add(`${SECRET}phone 2`, { isPrivate: true }),
  ].map((copy) => copy.id);
  await own.change(copies.slice(0, 1), { action: 'archive' });
  await own.change(copies.slice(1, 2), { action: 'trash' });

  // An administrator gets exactly the same answers as if none of this had happened.
  const after = await lookEverywhere(house, admin, asked);
  const counts = '/api/v1/households/{householdId}/private-items ';
  expect(after[counts]).toEqual({
    status: 200,
    body: [{ userId: expect.any(String), name: 'Sam', isMember: true, assets: 4 }],
  });
  expect(before[counts]).toEqual({ status: 200, body: [] });
  delete before[counts];
  delete after[counts];
  expect(after).toEqual(before);

  // Knowing where to look does not help, and neither does being another administrator.
  const direct = { assetId: secret.id, fileId: file.id, policyId: chosen.id };
  for (const client of [admin, kim]) {
    const answers = await lookEverywhere(house, client, direct);
    expect(JSON.stringify(Object.values(answers)).toLowerCase()).not.toContain(SECRET);
    for (const [path, answer] of Object.entries(answers)) {
      if (/\{(assetId|fileId)\}/.test(path)) expect(answer, path).toMatchObject({ status: 404 });
    }
  }

  // The one it belongs to finds it everywhere.
  const seen = await lookEverywhere(house, sam, direct);
  const page = '/api/v1/households/{householdId}/assets ';
  expect(seen[`${page}isPrivate=true`]).toMatchObject({ body: { total: 2 } });
  expect(seen[`${page}q=${SECRET}`]).toMatchObject({ body: { total: 2 } });
  expect(seen[`${page}view=trash`]).toMatchObject({ body: { total: 2 } });
  expect((await own.get('/insurance')).map((p: typeof chosen) => p.covered.assets)).toEqual([4, 1]);
  expect((await own.get(`/assets/${shared.id}/links`))[0].asset.id).toBe(secret.id);
  expect((await sam.get(`${house.base}/files/${file.id}/full`)).status).toBe(200);
  const history = (await own.get(`${at}/history`)).entries;
  expect(history.length).toBeGreaterThan(6);
});

test('nobody else can change something private, or learn from trying', async () => {
  const { server, admin, householdId, base, as, get, add, place } = await openHousehold();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const secret = await as(sam).add('Ring', { isPrivate: true, assetTag: 'R-1' });
  const file = await as(sam).attach(secret.id, 'photo', 'ring.png');
  const [value] = (
    await as(sam).send('post', `/assets/${secret.id}/valuations`, { day: '2026-01-05', amount: 5 })
  ).valuations;
  const other = await add('Box');
  const guest = await server.addMember(admin, householdId, 'guest', 'Gus');
  expect((await guest.get(`${base}/shared`)).body.total).toBe(0);
  const member = (await get('/members')).find((m: { role: string }) => m.role === 'guest');
  const whole = (await as(sam).get(`/assets/${secret.id}`)) as Asset;

  const at = `${base}/assets/${secret.id}`;
  const put = { name: 'Mine now', version: whole.version };
  const link = { assetId: secret.id, kind: 'part' };
  const tries: [method: string, path: string, body?: unknown][] = [
    ['PUT', at, put],
    ['DELETE', at],
    ['DELETE', `${base}/trash/${secret.id}`],
    ['POST', `${at}/move`, { to: null }],
    ['PUT', `${at}/stock`, { stock: [{ quantity: 2 }], version: whole.version }],
    ['POST', `${at}/valuations`, { day: '2026-01-06', amount: 1 }],
    ['DELETE', `${at}/valuations/${value.id}`],
    ['POST', `${at}/links`, { assetId: other.id, kind: 'part' }],
    ['POST', `${base}/assets/${other.id}/links`, link],
    ['PUT', `${at}/files/${file.id}`, { kind: 'photo', name: 'x' }],
    ['POST', `${at}/files/${file.id}/first`],
    ['DELETE', `${at}/files/${file.id}`],
    ['POST', `${base}/shares`, { memberId: member.id, assetId: secret.id }],
    ['POST', `${base}/assets/copies/different`, { ids: [secret.id, other.id] }],
    ['POST', `${base}/assets/bulk`, { ids: [other.id, secret.id], change: { action: 'archive' } }],
    [
      'POST',
      `${base}/assets/bulk`,
      { ids: [secret.id], change: { action: 'privacy', isPrivate: false } },
    ],
  ];
  for (const [method, path, body] of tries) {
    const real = await admin.call(method, path, { body });
    const invented = await admin.call(method, path.replace(secret.id, 'no-such-thing'), {
      body:
        JSON.parse(JSON.stringify(body ?? null).replaceAll(secret.id, 'no-such-thing')) ??
        undefined,
    });
    expect(real.status, `${method} ${path}`).toBe(404);
    expect(real.body).toEqual(invented.body);
  }
  expect(await as(sam).get(`/assets/${secret.id}`)).toEqual(whole);
  expect((await get(`/assets/${other.id}`)).archived).toBe(false);

  // Not even whoever it belongs to can put it in front of a guest.
  const share = { memberId: member.id, assetId: secret.id };
  expect((await sam.post(`${base}/shares`, share)).status).toBe(400);
  await as(sam).change([secret.id], { action: 'move', to: await place('Shed'), makeHome: true });
  const [shed] = await get('/locations');
  await as(sam).send('post', '/shares', { memberId: member.id, locationId: shed.id });
  expect((await guest.get(`${base}/shared`)).body).toMatchObject({ total: 0, assets: [] });
  expect((await guest.get(`${base}/shared/files/${file.id}/full`)).status).toBe(404);

  // The tag is taken, and that is all that anybody hears about it.
  const taken = await admin.post(`${base}/assets`, { name: 'Other ring', assetTag: 'R-1' });
  expect(taken.body.error).toMatchObject({ code: 'tag_taken' });
  expect(JSON.stringify(taken.body)).not.toContain(secret.id);
});

test('an import does not say that something private is there already', async () => {
  const { server, admin, householdId, as, send } = await openHousehold();
  const sam = as(await server.addMember(admin, householdId, 'member', 'Sam'));
  const secret = await sam.add('Ring', {
    isPrivate: true,
    serialNumber: 'S-1',
    assetTag: 'R-1',
  });
  const sheet = {
    columns: ['number', 'name', 'serialNumber', 'assetTag'].map((key) => ({ key, header: key })),
    rows: [[secret.number, 'Ring', 'S-1', 'R-1']],
  };
  const { rows } = await send('post', '/assets/import/check', sheet);
  expect(rows[0]).toMatchObject({ outcome: 'add', sameAs: null });
  // Its number and tag cannot be used twice, so they end up in the notes.
  expect(rows[0].remarks.map((r: { reason: string }) => r.reason)).toEqual(['taken', 'taken']);
  const own = await sam.send('post', '/assets/import/check', sheet);
  expect(own.rows[0]).toMatchObject({ outcome: 'duplicate', sameAs: { name: 'Ring' } });

  // A whole list can be private as well, and then nobody hears of it.
  const list = { ...sheet, rows: [[null, 'Necklace', '', '']], isPrivate: true };
  await sam.send('post', '/assets/import', list);
  expect((await sam.get('/assets?isPrivate=true')).total).toBe(2);
  const { entries } = (await admin.get(`/households/${householdId}/activity`)).body;
  expect(JSON.stringify(entries)).not.toMatch(/imported|Necklace/);
});

test('only whoever added something can hide it, and its past goes with it', async () => {
  const { server, admin, householdId, base, as, add, get } = await openHousehold();
  const own = as(await server.addMember(admin, householdId, 'member', 'Sam'));
  const tv = await add('TV');
  const refused = await own.change([tv.id], { action: 'privacy', isPrivate: true });
  expect(refused).toMatchObject({ status: 403, body: { error: { code: 'not_yours' } } });

  const gift = await own.add('Gift for Alex');
  expect(gift).toMatchObject({ isPrivate: false, isYours: true });
  expect(await get(`/assets/${gift.id}`)).toMatchObject({ isYours: false });
  await own.send('post', `/assets/${tv.id}/links`, { assetId: gift.id, kind: 'accessory' });
  const activity = async () => JSON.stringify((await admin.get(`${base}/activity`)).body.entries);
  expect(await activity()).toContain('Gift for Alex');
  expect(JSON.stringify(await get(`/assets/${tv.id}/history`))).toContain('Gift for Alex');

  await own.change([gift.id], { action: 'privacy', isPrivate: true });
  expect(await activity()).not.toContain('Gift for Alex');
  expect(JSON.stringify(await get(`/assets/${tv.id}/history`))).not.toContain('Gift for Alex');
  expect(await get(`/assets/${tv.id}/links`)).toEqual([]);
  expect((await admin.get(`${base}/assets/${gift.id}`)).status).toBe(404);
  // Unlinking says its name as well.
  const [link] = await own.get(`/assets/${gift.id}/links`);
  expect((await admin.delete(`${base}/links/${link.id}`)).status).toBe(404);

  await own.send('post', `/assets/${gift.id}/valuations`, { day: '2026-01-05', amount: 12_300 });
  await own.change([gift.id], { action: 'privacy', isPrivate: false });
  expect((await get(`/assets/${gift.id}`)).name).toBe('Gift for Alex');
  // From now on they see what happens, and what came before stays with whoever hid it.
  await own.change([gift.id], { action: 'archive' });
  const actions = (entries: { action: string }[]) => entries.map((entry) => entry.action);
  const path = `/assets/${gift.id}/history`;
  expect(actions((await get(path)).entries)).toEqual(['asset.archived', 'asset.shown']);
  expect(actions((await own.get(path)).entries)).toEqual([
    'asset.archived',
    'asset.shown',
    'asset.valued',
    'asset.hidden',
    'asset.linked',
    'asset.created',
  ]);
});

test('what others tidy up takes private things along without telling them', async () => {
  const { server, admin, householdId, base, as, place, add, get, send } = await openHousehold();
  const own = as(await server.addMember(admin, householdId, 'member', 'Sam'));
  const house = await place('House');
  const shed = await place('Shed', house);
  const secret = await own.add('Ring', { isPrivate: true, stock: { locationId: shed } });
  const binned = await own.add('Old ring', { isPrivate: true });
  await own.change([binned.id], { action: 'trash' });
  const drill = await add('Drill', { stock: { locationId: shed } });
  await own.send('post', `/assets/${drill.id}/links`, { assetId: secret.id, kind: 'accessory' });

  // Moving the drill with everything that goes with it leaves the ring, which is not theirs to see.
  await send('post', `/assets/${drill.id}/move`, { to: house, together: true });
  expect((await own.get(`/assets/${secret.id}`)).stock[0].locationId).toBe(shed);
  await own.send('post', `/assets/${drill.id}/move`, { to: shed, together: true });

  expect((await admin.delete(`${base}/locations/${shed}`)).status).toBe(204);
  expect((await own.get(`/assets/${secret.id}`)).stock[0].locationId).toBe(house);
  const [latest] = (await own.get(`/assets/${secret.id}/history`)).entries;
  expect(latest).toMatchObject({ action: 'asset.moved', actorName: 'Alex' });
  expect((await admin.delete(`${base}/trash`)).status).toBe(204);
  expect((await own.get('/assets?view=trash')).total).toBe(1);
  expect(JSON.stringify((await get('/activity')).entries)).not.toMatch(/ring/i);
});

test('private things wait for somebody who left, until an administrator deletes them', async () => {
  const { server, admin, householdId, base, as, get } = await openHousehold();
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  await as(sam).add('Ring', { isPrivate: true, tags: ['gold'] });
  const [mine] = await get('/private-items');
  expect(mine).toMatchObject({ name: 'Sam', isMember: true, assets: 1 });
  const drop = () => admin.delete(`${base}/private-items/${mine.userId}`);
  expect((await drop()).body.error.code).toBe('still_member');

  const leave = async () => {
    const found = (await get('/members')).find((m: { name: string }) => m.name === 'Sam');
    expect((await admin.delete(`${base}/members/${found.id}`)).status).toBe(204);
  };
  await leave();
  expect((await sam.get(`${base}/assets`)).status).toBe(404);
  expect((await get('/private-items'))[0]).toMatchObject({ isMember: false, assets: 1 });
  expect((await get('/assets')).total).toBe(0);

  const invite = (await admin.post(`${base}/invitations`, { role: 'read_only' })).body.token;
  expect((await sam.post(`/invitations/${invite}/accept`)).status).toBeLessThan(300);
  expect((await as(sam).get('/assets')).assets.map((a: Asset) => a.name)).toEqual(['Ring']);

  await leave();
  expect((await drop()).status).toBe(204);
  expect(await get('/private-items')).toEqual([]);
  expect((await drop()).status).toBe(404);
  const [entry] = (await get('/activity')).entries;
  expect(entry).toMatchObject({
    action: 'private.deleted',
    targetName: 'Sam',
    detail: { count: 1 },
  });
});
