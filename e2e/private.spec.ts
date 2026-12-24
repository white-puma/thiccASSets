import type { Page } from '@playwright/test';
import sharp from 'sharp';
import {
  addMember,
  checkPage,
  expect,
  householdPath,
  openMenu,
  send,
  setUp,
  test,
} from './fixtures.ts';

const add = async (page: Page, name: string, body: object = {}): Promise<string> =>
  (
    await send<{ id: string }>(page, 'POST', `${await householdPath(page)}/assets`, {
      name,
      ...body,
    })
  ).id;
const place = async (page: Page, name: string, parentId: string | null = null): Promise<string> =>
  (
    await send<{ id: string }>(page, 'POST', `${await householdPath(page)}/locations`, {
      name,
      parentId,
    })
  ).id;
const more = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: item }).click();
};
const confirm = (page: Page, button: string) =>
  page.getByRole('alertdialog').getByRole('button', { name: button }).click();

test('something private is there only for whoever added it', async ({ page }) => {
  await setUp(page);
  const sam = await addMember(page, 'Sam', 'member');
  await sam.goto('/assets/new');
  await sam.getByLabel('Name', { exact: true }).fill('Birthday present');
  await sam.getByLabel('Private, only I can see it').check();
  await checkPage(sam, 'private-new');
  await sam.getByRole('button', { name: 'Add asset' }).click();
  await expect(sam.getByRole('heading', { name: 'Birthday present', level: 1 })).toBeVisible();
  await expect(sam.getByText('Private', { exact: true })).toBeVisible();
  await checkPage(sam, 'private-asset');
  const address = sam.url();

  // Not even for the administrator, who only learns that something is there.
  await page.goto('/assets');
  await expect(page.getByText('No assets yet')).toBeVisible();
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'This asset no longer exists' })).toBeVisible();

  await sam.getByRole('button', { name: 'More actions' }).click();
  await expect(sam.getByRole('menuitem', { name: 'Share with guests' })).toHaveCount(0);
  await sam.getByRole('menuitem', { name: 'Show to the household' }).click();
  await confirm(sam, 'Show to the household');
  await expect(sam.getByText('The household sees Birthday present now')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Birthday present', level: 1 })).toBeVisible();
  await expect(page.getByText('Shown to the household')).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeVisible();
  // Only whoever added something can hide it.
  await expect(page.getByRole('menuitem', { name: 'Make private' })).toHaveCount(0);

  await more(sam, 'Make private');
  await checkPage(sam, 'private-ask');
  await confirm(sam, 'Make private');
  await expect(sam.getByText('Birthday present is private now')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'This asset no longer exists' })).toBeVisible();

  // Several at once, and finding them again.
  await add(sam, 'Diary');
  await add(sam, 'Ladder');
  await sam.goto('/assets');
  await sam.getByRole('button', { name: 'Select', exact: true }).click();
  await sam.getByLabel('Select Diary').check();
  await sam.getByRole('button', { name: 'Change' }).click();
  await sam.getByRole('menuitem', { name: 'Make private' }).click();
  await confirm(sam, 'Make private');
  await expect(sam.getByText('1 asset changed')).toBeVisible();
  await sam.getByRole('button', { name: /^Filters/ }).click();
  await sam.getByLabel('Only what is private to me').check();
  await expect(sam.getByText('2 assets', { exact: true })).toBeVisible();
  await expect(sam.getByRole('link', { name: 'Ladder' })).toHaveCount(0);
  await checkPage(sam, 'private-list');
  await page.goto('/assets');
  await expect(page.getByText('1 asset', { exact: true })).toBeVisible();

  // What somebody leaves behind can be deleted, but not looked at.
  await page.goto('/settings/members');
  await page.getByRole('button', { name: 'Remove Sam' }).click();
  await expect(page.getByRole('alertdialog')).toContainText(
    'Nobody else sees their 2 private assets.',
  );
  await confirm(page, 'Remove');
  await expect(page.getByRole('heading', { name: 'Left behind' })).toBeVisible();
  await expect(page.getByText('2 private assets', { exact: true })).toBeVisible();
  await checkPage(page, 'private-left');
  await page.getByRole('button', { name: 'Delete for good what Sam left behind' }).click();
  await confirm(page, 'Delete for good');
  await expect(page.getByText('What Sam left behind is deleted')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Left behind' })).toHaveCount(0);
  await page.goto('/settings/activity');
  await expect(page.getByText('Birthday present')).toHaveCount(0);
});

test('a guest looks only at what is shared with them', async ({ page }) => {
  await setUp(page);
  const garage = await place(page, 'Garage', await place(page, 'Home'));
  const shelf = await place(page, 'Shelf', garage);
  const ladder = await add(page, 'Ladder', {
    brand: 'Peach Tools',
    description: 'Three metres long.',
    notes: 'Hidden behind the door',
    serialNumber: 'SN-1',
    purchasePrice: 12_345,
    stock: { locationId: shelf, spot: 'On top' },
  });
  await add(page, 'Paint', {
    tracking: 'quantity',
    unit: 'tins',
    stock: { locationId: garage, quantity: 4 },
  });
  const tent = await add(page, 'Tent');
  await add(page, 'Safe', { stock: { locationId: garage }, isPrivate: true });
  const buffer = await sharp({
    create: { width: 1200, height: 900, channels: 3, background: '#c43' },
  })
    .jpeg()
    .toBuffer();
  await page.goto(`/assets/${ladder}`);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photos' }).click();
  await (await chooser).setFiles({ name: 'ladder.jpg', mimeType: 'image/jpeg', buffer });
  await expect(page.getByRole('button', { name: /Open photo/ })).toBeVisible();

  // Nobody to share with yet.
  await page.goto(`/assets/${tent}`);
  await more(page, 'Share with guests');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('There are no guests in this household yet.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Invite a guest' })).toBeVisible();

  const kim = await addMember(page, 'Kim', 'guest');
  await expect(kim.getByText('Nothing has been shared with you yet.')).toBeVisible();

  await page.goto(`/locations/${garage}`);
  await page.getByRole('button', { name: 'Share with guests' }).click();
  await dialog.getByLabel('Kim').check();
  await expect(page.getByText('Kim can see Garage now')).toBeVisible();
  await checkPage(page, 'share-location');
  await dialog.getByRole('button', { name: 'Done' }).click();

  await kim.reload();
  await expect(kim.getByText('2 assets', { exact: true })).toBeVisible();
  await expect(kim.getByRole('link', { name: 'Paint' })).toBeVisible();
  await expect(kim.getByText('4 tins')).toBeVisible();
  await expect(kim.getByText('Peach Tools · Garage › Shelf')).toBeVisible();
  await expect(kim.getByText(/Home/)).toHaveCount(1); // Only the menu.
  await checkPage(kim, 'guest-home');
  await kim.getByLabel('Location').selectOption('Garage › Shelf');
  await expect(kim.getByText('1 asset', { exact: true })).toBeVisible();
  await kim.getByLabel('Location').selectOption('All locations');
  await kim.getByRole('searchbox').fill('peach');
  await expect(kim.getByText('1 asset', { exact: true })).toBeVisible();
  await kim.getByRole('link', { name: 'Ladder' }).click();
  await expect(kim.getByText('Three metres long.')).toBeVisible();
  await expect(kim.getByText('On top')).toBeVisible();
  await kim.getByRole('button', { name: /Open photo/ }).click();
  await expect
    .poll(() =>
      kim
        .getByRole('dialog')
        .locator('img')
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBe(1200);
  await kim.keyboard.press('Escape');
  await checkPage(kim, 'guest-asset');
  for (const secret of ['SN-1', 'behind the door', '123.45', 'Edit', 'History']) {
    await expect(kim.getByText(secret)).toHaveCount(0);
  }
  await kim.goto(`/assets/${ladder}`);
  await expect(kim).toHaveURL('/');

  // The other way around: everything that one guest sees.
  await page.goto('/settings/members');
  await expect(page.getByText('Sees: Garage')).toBeVisible();
  await page.getByRole('button', { name: 'Choose what Kim sees' }).click();
  await dialog.getByRole('button', { name: 'Share assets' }).click();
  await dialog.getByRole('button', { name: /Tent/ }).click();
  await expect(page.getByText('Kim can see Tent now')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await checkPage(page, 'guest-access');
  await dialog.getByRole('button', { name: 'Stop sharing Garage' }).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await kim.goto('/');
  await expect(kim.getByText('1 asset', { exact: true })).toBeVisible();
  await kim.goto(`/shared/${ladder}`);
  await expect(
    kim.getByRole('heading', { name: 'This is not shared with you any more' }),
  ).toBeVisible();
  await checkPage(kim, 'guest-gone');
});

test('a search with its filters is kept as a view, also for the others', async ({ page }) => {
  await setUp(page);
  const garage = await place(page, 'Garage');
  const base = await householdPath(page);
  const plate = await send<{ id: string }>(page, 'POST', `${base}/fields`, {
    type: 'text',
    name: 'Number plate',
  });
  const power = await send<{ id: string }>(page, 'POST', `${base}/fields`, {
    type: 'number',
    name: 'Power',
    unit: 'W',
  });
  await add(page, 'Van', { fields: { [plate.id]: 'ABC-123' }, stock: { locationId: garage } });
  await add(page, 'Trailer', { fields: { [plate.id]: 'XYZ-9' }, stock: { locationId: garage } });
  await add(page, 'Drill', { fields: { [power.id]: '700' }, stock: { locationId: garage } });
  await add(page, 'Saw', { fields: { [power.id]: '1200' } });
  const count = (number: number) =>
    expect(
      page.getByText(number === 1 ? '1 asset' : `${number} assets`, { exact: true }),
    ).toBeVisible();

  await page.goto('/assets');
  await count(4);
  await expect(page.getByRole('button', { name: 'Save this view' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByLabel('Own field').selectOption('Number plate');
  await count(2);
  await page.getByLabel('What is in “Number plate”').fill('abc');
  await count(1);
  await page.getByLabel('Only where it is empty').check();
  await count(2);
  await page.getByLabel('Own field').selectOption('Power');
  await count(2);
  await page.getByLabel('Power from').fill('1000');
  await count(1);
  await page.getByLabel('Power from').fill('');
  await count(2);
  await page.getByLabel('Sort by').selectOption('Power');
  await expect(page.getByRole('link', { name: /^(Drill|Saw)$/ })).toHaveText(['Drill', 'Saw']);
  await checkPage(page, 'own-field-filter');

  await page.getByRole('button', { name: 'Save this view' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Power tools');
  await dialog.getByLabel('For everybody in the household').check();
  await checkPage(page, 'view-save');
  await dialog.getByRole('button', { name: 'Save this view' }).click();
  await expect(page.getByText('The view “Power tools” is saved')).toBeVisible();
  const views = page.getByRole('navigation', { name: 'Saved views' });
  const view = views.getByRole('link', { name: 'Power tools' });
  await expect(view).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Save this view' })).toHaveCount(0);
  await checkPage(page, 'view-current');

  await openMenu(page, 'Assets');
  await count(4);
  await expect(view).not.toHaveAttribute('aria-current', 'page');
  await view.click();
  await count(2);

  // Somebody who only looks around can use it, and keep views of their own.
  const robin = await addMember(page, 'Robin', 'read_only');
  await robin.goto('/assets');
  const theirs = robin.getByRole('navigation', { name: 'Saved views' });
  await theirs.getByRole('link', { name: 'Power tools' }).click();
  await expect(robin.getByText('2 assets', { exact: true })).toBeVisible();
  await expect(robin.getByRole('button', { name: /^Change the view/ })).toHaveCount(0);
  await robin.getByRole('searchbox').fill('saw');
  await expect(robin.getByText('1 asset', { exact: true })).toBeVisible();
  await robin.getByRole('button', { name: 'Save this view' }).click();
  await robin.getByRole('dialog').getByLabel('Name').fill('Mine');
  await expect(robin.getByLabel('For everybody in the household')).toHaveCount(0);
  await robin.getByRole('dialog').getByRole('button', { name: 'Save this view' }).click();
  await expect(theirs.getByRole('link', { name: 'Mine' })).toHaveAttribute('aria-current', 'page');

  // Saving it again with other filters, renaming and deleting.
  await page.getByRole('searchbox').fill('drill');
  await count(1);
  await page.getByRole('button', { name: 'Save this view' }).click();
  await dialog.getByLabel('Save as').selectOption('In place of “Power tools”');
  await expect(dialog.getByLabel('Name')).toHaveValue('Power tools');
  await dialog.getByRole('button', { name: 'Save this view' }).click();
  await expect(views.getByRole('listitem')).toHaveCount(1);
  await expect(view).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Change the view “Power tools”' }).click();
  await dialog.getByLabel('Name').fill('Drills');
  await checkPage(page, 'view-edit');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(views.getByRole('link', { name: 'Drills' })).toBeVisible();
  await page.getByRole('button', { name: 'Change the view “Drills”' }).click();
  await dialog.getByRole('button', { name: 'Delete this view' }).click();
  await expect(page.getByText('The view “Drills” is deleted')).toBeVisible();
  await expect(views).toHaveCount(0);
});
