import { expect, test } from 'vitest';
import type { AssetSummary, Policy } from '../src/shared/schemas.ts';
import { openHousehold } from './helpers.ts';

test('a policy covers everything, one location, or what somebody chose', async () => {
  const { admin, base, add, send, get, place } = await openHousehold();
  const home = await place('Home');
  const garage = await place('Garage', home);
  const office = await place('Office');
  const at = (locationId: string) => ({ stock: { locationId } });
  const tv = await add('TV', { ...at(home), replacementValue: 90_000, purchasePrice: 1 });
  const drill = await add('Drill', { ...at(garage), purchasePrice: 20_000 });
  await add('Chair', at(garage));
  await add('Radio', { ...at(garage), currency: 'USD', replacementValue: 5 });
  await add('Desk', { ...at(office), currentValue: 7000 });
  const statuses = await get('/statuses');
  const sold = statuses.find((s: { isGone: boolean }) => s.isGone).id;
  const bike = await add('Sold bike', {
    ...at(garage),
    statusId: sold,
    replacementValue: 1_000_000,
  });
  // Lent out, but it belongs at home.
  await send('post', `/assets/${drill.id}/move`, { to: office, makeHome: false });

  const everything: Policy = await send('post', '/insurance', {
    name: 'Contents',
    covers: 'everything',
    sumInsured: 10_000_000,
    renewsOn: '2027-03-01',
  });
  expect(everything).toMatchObject({
    currency: 'AUD',
    covered: { assets: 5, value: 117_000, unvalued: 2 },
  });
  const house: Policy = await send('post', '/insurance', {
    name: 'House',
    covers: 'location',
    locationId: home,
  });
  expect(house.covered).toEqual({ assets: 4, value: 110_000, unvalued: 2 });
  const chosen: Policy = await send('post', '/insurance', { name: 'Valuables' });
  expect(chosen).toMatchObject({ covers: 'chosen', covered: { assets: 0, value: 0, unvalued: 0 } });

  const insure = (policyId: string, insured = true) =>
    admin.post(`${base}/assets/bulk`, {
      ids: [tv.id],
      change: { action: 'insure', policyId, insured },
    });
  expect((await insure(house.id)).status).toBe(400);
  expect((await insure('missing')).status).toBe(404);
  expect((await insure(chosen.id)).status).toBe(204);
  const covering = async (id: string) =>
    (await get(`/insurance?assetId=${id}`)).map((policy: Policy) => policy.name);
  expect(await covering(tv.id)).toEqual(['Contents', 'House', 'Valuables']);
  expect(await covering(drill.id)).toEqual(['Contents', 'House']);
  expect(await covering(bike.id)).toEqual([]);
  const found = async (policy: Policy) =>
    (await get(`/assets?policyId=${policy.id}`)).assets.map((a: AssetSummary) => a.name);
  expect(await found(house)).toEqual(['Chair', 'Drill', 'Radio', 'TV']);
  expect(await found(chosen)).toEqual(['TV']);
  await insure(chosen.id, false);
  expect(await found(chosen)).toEqual([]);
  const { entries } = await get(`/assets/${tv.id}/history`);
  expect(entries.slice(0, 2)).toMatchObject([
    { action: 'asset.uninsured', detail: { policy: 'Valuables' } },
    { action: 'asset.insured', detail: { policy: 'Valuables' } },
  ]);
});

test('a policy can be changed and deleted, and outlives its location', async () => {
  const { admin, base, add, send, get, place } = await openHousehold();
  const home = await place('Home');
  const garage = await place('Garage', home);
  await add('Drill', { stock: { locationId: garage } });
  const input = { name: 'Garage', covers: 'location', locationId: garage };
  const policy: Policy = await send('post', '/insurance', input);
  for (const body of [
    { name: 'No location', covers: 'location' },
    { name: 'Wrong location', covers: 'location', locationId: 'missing' },
    { name: '' },
  ]) {
    expect((await admin.post(`${base}/insurance`, body)).status).toBe(400);
  }
  const path = `/insurance/${policy.id}`;
  const changed = await send('put', path, { ...input, insurer: 'NRMA', excess: 500, version: 1 });
  expect(changed).toMatchObject({ insurer: 'NRMA', excess: 500, version: 2 });
  expect((await admin.put(`${base}${path}`, { ...input, version: 1 })).status).toBe(409);

  // What is in a deleted location moves up, and so does the cover.
  await admin.delete(`${base}/locations/${garage}`);
  expect(await get(path)).toMatchObject({ locationId: home, covered: { assets: 1 } });
  await admin.delete(`${base}/locations/${home}`);
  expect(await get(path)).toMatchObject({ locationId: null, covered: { assets: 0 } });

  expect((await admin.delete(`${base}${path}`)).status).toBe(204);
  expect((await admin.get(`${base}${path}`)).status).toBe(404);
  expect((await get('/assets')).total).toBe(1);
});

test('policies, links and copies of another household cannot be used', async () => {
  const { server, admin, base, add, send } = await openHousehold();
  const other = await admin.post('/households', {
    name: 'Other',
    currency: 'AUD',
    timeZone: 'UTC',
    dateFormat: 'dd/MM/yyyy',
    timeFormat: '24h',
    measurementSystem: 'metric',
  });
  expect(other.status, JSON.stringify(other.body)).toBeLessThan(300);
  const away = `/households/${other.body.id}`;
  const own = await add('Own');
  const second = await add('Second');
  const policy = await send('post', '/insurance', { name: 'Own' });
  const [link] = await send('post', `/assets/${own.id}/links`, {
    assetId: second.id,
    kind: 'part',
  });
  const there = (await admin.post(`${away}/assets`, { name: 'There' })).body;
  const insure = { action: 'insure', policyId: policy.id, insured: true };
  const answers = [
    await admin.get(`${away}/insurance/${policy.id}`),
    await admin.delete(`${away}/insurance/${policy.id}`),
    await admin.get(`${away}/assets?policyId=${policy.id}`),
    await admin.post(`${away}/assets/bulk`, { ids: [there.id], change: insure }),
    await admin.get(`${away}/assets/${own.id}/links`),
    await admin.delete(`${away}/links/${link.id}`),
    await admin.post(`${away}/assets/${there.id}/links`, { assetId: own.id, kind: 'part' }),
    await admin.post(`${away}/assets/copies/different`, { ids: [own.id, second.id] }),
    await admin.post(`${away}/assets/${own.id}/valuations`, { day: '2020-01-01', amount: 1 }),
  ];
  expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 404));
  expect((await admin.get(`${base}/insurance`)).body).toHaveLength(1);
  await server.running.stop();
});
