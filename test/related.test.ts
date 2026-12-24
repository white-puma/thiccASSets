import { expect, test } from 'vitest';
import type { AssetLink, AuditEntry, Copies } from '../src/shared/schemas.ts';
import { openHousehold } from './helpers.ts';

const shown = (links: AssetLink[]) =>
  links.map(({ kind, reverse, asset }) => `${reverse ? 'of ' : ''}${kind} ${asset.name}`);

test('assets know what goes with them, and what they go with', async () => {
  const { admin, base, add, send, get } = await openHousehold();
  const [drill, battery, bit] = [await add('Drill'), await add('Battery'), await add('Bit')];
  await send('post', `/assets/${drill.id}/links`, { assetId: battery.id, kind: 'accessory' });
  const links = await send('post', `/assets/${bit.id}/links`, {
    assetId: drill.id,
    kind: 'consumable',
    reverse: true,
  });
  expect(shown(links)).toEqual(['of consumable Drill']);
  expect(shown(await get(`/assets/${drill.id}/links`))).toEqual([
    'accessory Battery',
    'consumable Bit',
  ]);
  expect(shown(await get(`/assets/${battery.id}/links`))).toEqual(['of accessory Drill']);

  // Twice, the other way around, or with itself makes no sense.
  for (const [from, to] of [
    [drill, battery],
    [battery, drill],
    [drill, drill],
  ] as const) {
    const body = { assetId: to.id, kind: 'part' };
    const refused = await admin.post(`${base}/assets/${from.id}/links`, body);
    expect(refused.body.error.code).toBe('already_linked');
  }

  // In the trash it is out of sight. It comes back with everything it had.
  await admin.delete(`${base}/assets/${battery.id}`);
  expect(shown(await get(`/assets/${drill.id}/links`))).toEqual(['consumable Bit']);
  await send('post', '/assets/bulk', { ids: [battery.id], change: { action: 'restore' } });
  const [first] = await get(`/assets/${drill.id}/links`);
  expect(first.asset.name).toBe('Battery');
  expect((await admin.delete(`${base}/links/${first.id}`)).status).toBe(204);
  expect((await admin.delete(`${base}/links/${first.id}`)).status).toBe(404);
  expect(shown(await get(`/assets/${battery.id}/links`))).toEqual([]);

  const { entries } = await get(`/assets/${battery.id}/history`);
  const about = entries.filter((entry: AuditEntry) => entry.action.endsWith('linked'));
  expect(about).toMatchObject([
    { action: 'asset.unlinked', detail: { kind: 'accessory', reverse: true, name: 'Drill' } },
    { action: 'asset.linked', detail: { kind: 'accessory', reverse: true, name: 'Drill' } },
  ]);
});

test('moving something can take along what belongs to it', async () => {
  const { add, send, get, place } = await openHousehold();
  const [study, attic, shed] = [await place('Study'), await place('Attic'), await place('Shed')];
  const at = (locationId: string) => ({ stock: { locationId } });
  const computer = await add('Computer', at(study));
  const parts = {
    disk: await add('Disk', at(study)),
    cable: await add('Cable', at(study)),
    screws: await add('Screws', {
      tracking: 'quantity',
      stock: { locationId: study, quantity: 9 },
    }),
    spare: await add('Spare fan', at(study)),
    away: await add('Speaker', at(shed)),
  };
  const link = (from: string, to: string, kind: string) =>
    send('post', `/assets/${from}/links`, { assetId: to, kind });
  await link(computer.id, parts.disk.id, 'part');
  await link(parts.disk.id, parts.cable.id, 'accessory');
  // A circle does not go round for ever.
  await link(parts.cable.id, computer.id, 'accessory');
  await link(computer.id, parts.screws.id, 'kit');
  await link(computer.id, parts.spare.id, 'spare');
  await link(computer.id, parts.away.id, 'part');
  const where = async () =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(parts).map(async ([name, { id }]) => [
          name,
          (await get(`/assets/${id}`)).stock[0].locationId,
        ]),
      ),
    );

  await send('post', `/assets/${computer.id}/move`, { to: attic });
  expect(await where()).toMatchObject({ disk: study, cable: study });
  await send('post', `/assets/${computer.id}/move`, { to: study });

  await send('post', `/assets/${computer.id}/move`, { to: attic, together: true });
  expect(await where()).toEqual({
    disk: attic,
    cable: attic,
    screws: attic,
    // It stays on its shelf until it is needed.
    spare: study,
    // It was somewhere else, so nobody carried it.
    away: shed,
  });
});

test('putting something back leaves what belongs where it was', async () => {
  const { add, send, get, place } = await openHousehold();
  const [study, attic] = [await place('Study'), await place('Attic')];
  const lives = (id: string) => ({ homeLocationId: id, stock: { locationId: id } });
  const laptop = await add('Laptop', lives(study));
  const charger = await add('Charger', lives(study));
  const screen = await add('Screen', lives(attic));
  for (const { id } of [charger, screen]) {
    await send('post', `/assets/${laptop.id}/links`, { assetId: id, kind: 'accessory' });
  }
  const where = async (id: string) => (await get(`/assets/${id}`)).stock[0].locationId;
  const move = (to: string) =>
    send('post', `/assets/${laptop.id}/move`, { to, makeHome: false, together: true });
  await move(attic);
  expect(await where(charger.id)).toBe(attic);
  await move(study);
  expect(await where(charger.id)).toBe(study);
  // The laptop only visited the screen.
  expect(await where(screen.id)).toBe(attic);
});

test('things that were added twice are found, and told apart once', async () => {
  const { admin, base, add, send, get } = await openHousehold();
  const saw = { name: 'Saw', brand: 'Bosch', model: 'GKS 18' };
  const groups = async () =>
    (await get('/assets/copies')).map(({ reason, assets }: Copies[number]) => [
      reason,
      assets.map((asset) => asset.number),
    ]);
  await add('Saw', saw);
  await add('saw', { ...saw, brand: 'BOSCH' });
  await add('Saw', { ...saw, model: 'other' });
  expect(await groups()).toEqual([['name', [1, 2]]]);

  // The same serial number under another name. Each of these differs from the others.
  await add('Phone', { serialNumber: 'SN-1' });
  await add('Old phone', { serialNumber: 'sn-1' });
  await add('Chair', { serialNumber: 'A' });
  await add('Chair', { serialNumber: 'B' });
  await add('Beans', { barcode: '123' });
  await add('Tin of beans', { barcode: '123' });
  expect(await groups()).toEqual([
    ['serialNumber', [4, 5]],
    ['name', [1, 2]],
    ['barcode', [8, 9]],
  ]);

  const [phones, saws, beans] = (await get('/assets/copies')) as Copies;
  const ids = (group?: Copies[number]) => group?.assets.map((asset) => asset.id) ?? [];
  await admin.post(`${base}/assets/copies/different`, { ids: ids(saws) });
  await admin.post(`${base}/assets/copies/different`, { ids: ids(saws).toReversed() });
  await admin.delete(`${base}/assets/${ids(phones)[0]}`);
  expect(await groups()).toEqual([['barcode', [8, 9]]]);

  // A third one brings the question back, because it can be a copy of either.
  await add('Saw', saw);
  expect(await groups()).toEqual([
    ['name', [1, 2, 10]],
    ['barcode', [8, 9]],
  ]);
  expect(ids(beans)).toHaveLength(2);

  const similar = async (query: string) =>
    (await get(`/assets/similar?${query}`)).map((asset: { number: number }) => asset.number);
  expect(await similar('name=SAW&brand=bosch&model=gks 18')).toEqual([1, 2, 10]);
  expect(await similar('serialNumber=SN-1')).toEqual([5]);
  expect(await similar('name=Chair&serialNumber=C')).toEqual([]);
  expect(await similar('name=Chair')).toEqual([6, 7]);
  expect(await similar('name=')).toEqual([]);
  await expect(send('post', '/assets/copies/different', { ids: ['x', 'y'] })).rejects.toThrow();
});
