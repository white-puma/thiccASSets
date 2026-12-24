import { expect, test } from 'vitest';
import type { Member, SharedPage } from '../src/shared/schemas.ts';
import { openHousehold } from './helpers.ts';

/** A household with a guest, and a short way to share things with them. */
async function withGuest() {
  const house = await openHousehold();
  const { server, admin, householdId, base, get, send } = house;
  const guest = await server.addMember(admin, householdId, 'guest', 'Gus');
  const members: Member[] = await get('/members');
  const memberId = members.find((m) => m.name === 'Gus')?.id ?? '';
  const share = (what: { assetId: string } | { locationId: string }) =>
    send('post', '/shares', { memberId, ...what });
  const shared = async (query = ''): Promise<SharedPage> =>
    (await guest.get(`${base}/shared${query}`)).body;
  const names = async (query = '') => (await shared(query)).assets.map((a) => a.name);
  return { ...house, guest, memberId, share, shared, names };
}

test('a guest sees a shared location with what is inside, and nothing else', async () => {
  const { place, add, get, change, share, shared, names, guest, base } = await withGuest();
  const home = await place('Home');
  const garage = await place('Garage', home);
  const shelf = await place('Shelf', garage);
  const attic = await place('Attic', home);
  const at = (locationId: string, spot = '') => ({ stock: { locationId, spot } });
  const [category] = await get('/categories');
  const drill = await add('Drill', {
    ...at(shelf, 'At the back'),
    brand: 'Makita',
    model: 'DF333',
    categoryId: category.id,
    description: 'The key is in the case.',
    condition: 'good',
    serialNumber: 'SN-1',
    notes: 'Bought for less than it is worth',
    purchasePrice: 12_900,
    assetTag: 'T-1',
    tags: ['tools'],
  });
  const ladder = await add('Ladder', at(garage));
  await add('Suitcase', at(attic));
  await add('Lost sock');
  await add('Diary', { ...at(garage), isPrivate: true });
  const statuses = await get('/statuses');
  const sold = statuses.find((s: { isGone: boolean }) => s.isGone).id;
  await add('Sold bike', { ...at(garage), statusId: sold });
  const archived = await add('Old bike', at(garage));
  await change([archived.id], { action: 'archive' });
  const binned = await add('Broken bike', at(garage));
  await change([binned.id], { action: 'trash' });

  expect(await shared()).toEqual({ assets: [], total: 0, locations: [] });
  await share({ locationId: garage });
  expect(await names()).toEqual(['Drill', 'Ladder']);
  // This is everything a guest is told, so a new detail has to be added here on purpose.
  expect(await shared('?q=drill')).toEqual({
    assets: [
      {
        id: drill.id,
        name: 'Drill',
        brand: 'Makita',
        model: 'DF333',
        category: category.name,
        tracking: 'single',
        unit: '',
        photoId: null,
        // From the shared location inwards: that the garage is at home is not theirs to know.
        places: [{ location: 'Garage › Shelf', quantity: 1, spot: 'At the back' }],
      },
    ],
    total: 1,
    locations: [
      { id: garage, parentId: null, name: 'Garage' },
      { id: shelf, parentId: garage, name: 'Shelf' },
    ],
  });
  expect((await guest.get(`${base}/shared/assets/${drill.id}`)).body).toEqual({
    ...(await shared('?q=drill')).assets[0],
    description: 'The key is in the case.',
    condition: 'good',
    files: [],
  });
  expect(await names(`?locationId=${shelf}`)).toEqual(['Drill']);
  // A search says nothing about what a guest does not see, and neither does a location.
  expect(await names('?q=SN-1')).toEqual([]);
  expect(await names('?q=worth')).toEqual([]);
  expect(await names(`?locationId=${home}`)).toEqual([]);
  expect(await names(`?locationId=${attic}`)).toEqual([]);

  // What moves out of the location is out of sight.
  await change([ladder.id], { action: 'move', to: attic, makeHome: false });
  expect(await names()).toEqual(['Drill']);
  const gone = await guest.get(`${base}/shared/assets/${ladder.id}`);
  expect(gone.status).toBe(404);
  expect(gone.body).toEqual((await guest.get(`${base}/shared/assets/no-such-thing`)).body);
});

test('a guest opens photos and manuals of what is shared, and no other papers', async () => {
  const { add, attach, share, guest, base } = await withGuest();
  const drill = await add('Drill');
  const other = await add('Safe');
  const photo = await attach(drill.id, 'photo', 'drill.png');
  const manual = await attach(drill.id, 'manual', 'manual.pdf');
  const receipt = await attach(drill.id, 'receipt', 'receipt.pdf');
  const safe = await attach(other.id, 'photo', 'safe.png');
  await share({ assetId: drill.id });

  const open = async (id: string, size = 'full') =>
    (await guest.get(`${base}/shared/files/${id}/${size}`)).status;
  expect(await open(photo.id)).toBe(200);
  expect(await open(photo.id, 'thumb')).toBe(200);
  expect(await open(manual.id)).toBe(200);
  expect(await open(receipt.id)).toBe(404);
  expect(await open(safe.id)).toBe(404);
  // The way that members use stays closed.
  expect((await guest.get(`${base}/files/${photo.id}/full`)).status).toBe(403);
  const { files } = (await guest.get(`${base}/shared/assets/${drill.id}`)).body;
  expect(files.map((f: { name: string }) => f.name)).toEqual(['drill.png', 'manual.pdf']);
});

test('something shared by itself does not say where it is', async () => {
  const { place, add, send, share, shared } = await withGuest();
  const cellar = await place('Cellar');
  const shed = await place('Shed');
  const wine = await add('Wine', {
    tracking: 'quantity',
    unit: 'bottles',
    stock: { locationId: cellar, quantity: 10, spot: 'Behind the shelf' },
  });
  await send('post', `/assets/${wine.id}/move`, { from: cellar, to: shed, quantity: 4 });
  await share({ assetId: wine.id });
  expect((await shared()).assets[0]?.places).toEqual([
    { location: null, quantity: 6, spot: '' },
    { location: null, quantity: 4, spot: '' },
  ]);
  expect((await shared()).locations).toEqual([]);

  // With the shed as well, they see that some are there.
  await share({ locationId: shed });
  expect((await shared()).assets[0]?.places).toEqual([
    { location: null, quantity: 6, spot: '' },
    { location: 'Shed', quantity: 4, spot: '' },
  ]);
});

test('sharing is only with guests, can be taken back, and is in the history', async () => {
  const house = await withGuest();
  const { server, admin, householdId, base, add, place, get, share, names, memberId, as } = house;
  const sam = await server.addMember(admin, householdId, 'member', 'Sam');
  const rita = await server.addMember(admin, householdId, 'read_only', 'Rita');
  const second = await server.addMember(admin, householdId, 'guest', 'Gil');
  const members: Member[] = await get('/members');
  const idOf = (name: string) => members.find((m) => m.name === name)?.id;
  const tent = await add('Tent');
  const shed = await place('Shed');

  const body = { memberId, assetId: tent.id };
  const refused = await admin.post(`${base}/shares`, { ...body, memberId: idOf('Rita') });
  expect(refused).toMatchObject({
    status: 400,
    body: { error: { fields: { memberId: 'Not a guest' } } },
  });
  expect((await admin.post(`${base}/shares`, { memberId })).status).toBe(400);
  expect((await admin.post(`${base}/shares`, { ...body, locationId: shed })).status).toBe(400);
  expect((await rita.post(`${base}/shares`, body)).status).toBe(403);

  // Any member can share, and twice is the same as once.
  const own = as(sam);
  const first = await own.send('post', '/shares', body);
  expect(await own.send('post', '/shares', body)).toEqual(first);
  await share({ locationId: shed });
  expect(await get('/shares')).toMatchObject([{ name: 'Shed' }, { name: 'Tent', memberId }]);
  expect(await names()).toEqual(['Tent']);
  expect((await second.get(`${base}/shared`)).body.total).toBe(0);
  const history = (await get(`/assets/${tent.id}/history`)).entries;
  expect(history[0]).toMatchObject({ action: 'asset.shared', detail: { guest: 'Gus' } });
  expect(history).toHaveLength(2);

  expect((await admin.delete(`${base}/shares/${first.id}`)).status).toBe(204);
  expect((await admin.delete(`${base}/shares/${first.id}`)).status).toBe(404);
  expect(await names()).toEqual([]);

  // Making something private ends it, also when it is shown to the household again.
  const book = await own.add('Book');
  await share({ assetId: book.id });
  expect(await names()).toEqual(['Book']);
  await own.change([book.id], { action: 'privacy', isPrivate: true });
  expect(await names()).toEqual([]);
  await own.change([book.id], { action: 'privacy', isPrivate: false });
  expect(await names()).toEqual([]);

  // Somebody who was more than a guest for a while starts again with nothing.
  await share({ assetId: book.id });
  await admin.patch(`${base}/members/${memberId}`, { role: 'member' });
  await admin.patch(`${base}/members/${memberId}`, { role: 'guest' });
  expect(await names()).toEqual([]);
  expect(await get('/shares')).toEqual([]);
});
