import type { Page } from '@playwright/test';
import { checkPage, expect, householdPath, openMenu, send, setUp, test } from './fixtures.ts';

interface Made {
  id: string;
}

/** Home › Garage › Workbench, and a shed. */
async function addLocations(page: Page) {
  const path = `${await householdPath(page)}/locations`;
  const add = async (name: string, type: string, parentId: string | null) =>
    (await send<Made>(page, 'POST', path, { name, type, parentId })).id;
  const home = await add('Home', 'property', null);
  const garage = await add('Garage', 'room', home);
  const workbench = await add('Workbench', 'furniture', garage);
  const shed = await add('Shed', 'building', home);
  return { home, garage, workbench, shed };
}

async function addAsset(page: Page, asset: Record<string, unknown>) {
  const path = `${await householdPath(page)}/assets`;
  return (await send<Made>(page, 'POST', path, asset)).id;
}

/** Picks a location with the button that has this label. */
async function pick(page: Page, label: string, text: string, location: string) {
  await page.getByRole('button', { name: `${label}:` }).click();
  await page.getByLabel('Find a location').fill(text);
  await page.getByRole('button', { name: location, exact: true }).click();
}

test('building a tree of locations', async ({ page }) => {
  await setUp(page);
  await page.getByRole('link', { name: /Add your first location/ }).click();
  await expect(page.getByText('No locations yet')).toBeVisible();
  await checkPage(page, 'locations-empty');

  await page.getByRole('button', { name: 'Add location' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Home');
  await expect(dialog.getByLabel('Kind')).toHaveValue('property');
  await checkPage(page, 'location-add');
  await dialog.getByRole('button', { name: 'Add location' }).click();

  await page.getByRole('link', { name: 'Home', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Add location inside' }).click();
  await dialog.getByLabel('Name').fill('Garage');
  await dialog.getByLabel('Kind').selectOption('Room');
  await dialog.getByRole('button', { name: 'Save and add another' }).click();
  await expect(page.getByText('Garage was added')).toBeVisible();
  await dialog.getByLabel('Name').fill('Hall');
  await dialog.getByRole('button', { name: 'Add location' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('link', { name: 'Garage' }).click();
  await page.getByRole('button', { name: 'Add location inside' }).click();
  await dialog.getByLabel('Name').fill('Workbench');
  await dialog.getByRole('button', { name: 'Add location' }).click();
  await expect(page.getByRole('link', { name: 'Workbench' })).toBeVisible();
  await checkPage(page, 'location');

  await openMenu(page, 'Locations');
  await page.getByRole('button', { name: 'Show what is inside Garage' }).click();
  await expect(page.getByRole('link', { name: 'Workbench' })).toBeVisible();
  await checkPage(page, 'locations');
  await page.getByLabel('Find a location').fill('work');
  await page.getByRole('link', { name: 'Home › Garage › Workbench' }).click();

  // Moving a location takes along whatever is inside it, and never into itself.
  await page.getByRole('navigation', { name: 'Where this is' }).getByText('Garage').click();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Inside: Home' }).click();
  await page.getByLabel('Find a location').fill('work');
  await expect(page.getByText('No location matches')).toBeVisible();
  await checkPage(page, 'location-choose');
  await page.getByLabel('Find a location').fill('hall');
  await page.getByRole('button', { name: 'Home › Hall' }).click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('navigation', { name: 'Where this is' })).toContainText('Hall');

  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('moves up to Home › Hall');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Hall', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Workbench' })).toBeVisible();
});

test('one asset from the first form to the trash', async ({ page }) => {
  await setUp(page);
  await addLocations(page);
  await page.goto('/');
  await page.getByRole('link', { name: /Add your first asset/ }).click();
  await page.getByLabel('Name').fill('Cordless drill');
  await page.getByLabel('Category').selectOption({ label: 'Tools' });
  await pick(page, 'Location', 'bench', 'Home › Garage › Workbench');
  await page.getByLabel('Exact spot').fill('Top drawer');
  await checkPage(page, 'asset-add');
  await page.getByText('Details', { exact: true }).click();
  await page.getByLabel('Brand').fill('Makita');
  await page.getByLabel('Tags').fill('power tools, lendable');
  await page.getByText('Money and warranty').click();
  await page.getByLabel('Price paid').fill('two hundred');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByText('This is not valid.')).toBeVisible();
  await expect(page.getByLabel('Price paid')).toBeFocused();
  await page.getByLabel('Price paid').fill('249.50');
  await checkPage(page, 'asset-add-open');
  await page.getByRole('button', { name: 'Add asset' }).click();

  await expect(page.getByRole('heading', { name: 'Cordless drill' })).toBeVisible();
  await expect(page.getByText('$249.50')).toBeVisible();
  await expect(page.getByText('Top drawer')).toBeVisible();
  await expect(page.getByText('Added in Home › Garage › Workbench')).toBeVisible();
  await checkPage(page, 'asset');

  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Price paid').fill('199');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Price paid: $249.50 → $199.00')).toBeVisible();

  // A short stay somewhere else, and back again.
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await pick(page, 'Move to', 'shed', 'Home › Shed');
  await dialog.getByLabel('It belongs there from now on').uncheck();
  await checkPage(page, 'asset-move');
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('Belongs in Home › Garage › Workbench')).toBeVisible();
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(page.getByText('Moved from Home › Shed to Home › Garage › Workbench')).toBeVisible();

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Move to trash' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Move to trash' }).click();
  await expect(page.getByText('Cordless drill is in the trash')).toBeVisible();
  await expect(page.getByText('No assets yet')).toBeVisible();

  await page.goto('/assets?view=trash');
  await page.getByRole('link', { name: 'Cordless drill' }).click();
  await checkPage(page, 'asset-trash');
  await page.getByRole('button', { name: 'Take out of the trash' }).click();
  await expect(page.getByText('Cordless drill is back')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible();

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Copy' }).click();
  await expect(page.getByLabel('Name')).toHaveValue('Cordless drill');
  await page.getByLabel('Name').fill('Second drill');
  await page.getByRole('button', { name: 'Save and add another' }).click();
  await expect(page.getByText('Second drill was added')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('');
  await openMenu(page, 'Assets');
  await expect(page.getByText('2 assets')).toBeVisible();
});

test('two people changing the same asset do not undo each other', async ({ page }) => {
  await page.clock.install();
  await setUp(page);
  const id = await addAsset(page, { name: 'Ladder' });
  await page.goto(`/assets/${id}/edit`);
  await page.getByLabel('Name').fill('Tall ladder');

  const path = `${await householdPath(page)}/assets`;
  await send(page, 'POST', `${path}/bulk`, { ids: [id], change: { action: 'archive' } });
  // Coming back to the page after a while loads everything again behind the form.
  await page.clock.fastForward(60_000);
  const loaded = page.waitForResponse((response) => response.url().endsWith(`/assets/${id}`));
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await loaded;
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Somebody else changed this since you opened it.')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Tall ladder');
});

test('a number of the same thing in two locations', async ({ page }) => {
  await setUp(page);
  await addLocations(page);
  await page.goto('/assets/new');
  await page.getByLabel('Name').fill('AA batteries');
  await page.getByLabel('A number of the same thing').check();
  await page.getByLabel('How many').fill('10');
  await page.getByLabel('Unit').fill('pcs');
  await page.getByLabel('Running low at').fill('4');
  await pick(page, 'Location', 'garage', 'Home › Garage');
  await checkPage(page, 'asset-add-quantity');
  await page.getByRole('button', { name: 'Add asset' }).click();

  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await pick(page, 'Move to', 'shed', 'Home › Shed');
  await page.getByRole('dialog').getByLabel('How many').fill('7');
  await page.getByRole('dialog').getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('Moved 7 from Home › Garage to Home › Shed')).toBeVisible();
  await expect(page.getByText('10 in all')).toBeVisible();
  await page.getByRole('button', { name: 'One less in Home › Garage' }).click();
  await expect(page.getByText('9 in all')).toBeVisible();
  await checkPage(page, 'asset-quantity');

  await page.getByRole('button', { name: 'Change numbers' }).click();
  await page.getByLabel('How many in Home › Shed').fill('1');
  await checkPage(page, 'asset-numbers');
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Running low', { exact: true })).toBeVisible();
  await expect(page.getByText('Number changed from 9 to 3')).toBeVisible();
});

test('finding assets, and changing many at once', async ({ page }) => {
  await setUp(page);
  const { garage, workbench, shed } = await addLocations(page);
  await addAsset(page, { name: 'Hammer', stock: { locationId: workbench }, tags: ['hand tools'] });
  await addAsset(page, { name: 'Lawn mower', stock: { locationId: shed }, brand: 'Victa' });
  await addAsset(page, { name: 'Ladder', stock: { locationId: garage } });
  await page.goto('/');
  await expect(page.getByText('3 assets · 4 locations · 1 person listed')).toBeVisible();
  await checkPage(page, 'home-filled');

  await page.getByRole('searchbox', { name: 'Search assets' }).fill('victa');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').getByText('1 asset')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Lawn mower' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search assets' }).fill('garage');
  await expect(page.getByRole('link', { name: 'Hammer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Lawn mower' })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search assets' }).fill('');
  await expect(page.getByText('3 assets')).toBeVisible();

  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByLabel('Tags').selectOption('hand tools');
  await expect(page.getByText('1 asset', { exact: true })).toBeVisible();
  await checkPage(page, 'assets-filters');
  await page.getByRole('button', { name: 'Clear filters' }).click();

  await page.getByRole('button', { name: 'Select' }).click();
  await page.getByLabel('Select Hammer').check();
  await page.getByLabel('Select Ladder').check();
  await checkPage(page, 'assets-select');
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await pick(page, 'Move to', 'shed', 'Home › Shed');
  await page.getByRole('dialog').getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('2 assets changed')).toBeVisible();

  await openMenu(page, 'Locations');
  await page.getByLabel('Find a location').fill('shed');
  await page.getByRole('link', { name: 'Home › Shed' }).click();
  await expect(page.getByText('3 assets')).toBeVisible();
  await checkPage(page, 'location-assets');
});

test('changing categories and statuses', async ({ page }) => {
  await setUp(page);
  await page.goto('/settings/lists');
  await checkPage(page, 'lists');
  await page.getByRole('button', { name: 'Add category' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Beekeeping');
  await dialog.getByLabel('Part of').selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByText('Beekeeping was added')).toBeVisible();
  await page.getByRole('button', { name: 'Edit Beekeeping' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Beekeeping was deleted')).toBeVisible();

  await page.getByRole('button', { name: 'Add status' }).click();
  await dialog.getByLabel('Name').fill('Donated');
  await dialog.getByLabel('We no longer have things with this status').check();
  await checkPage(page, 'status-add');
  await dialog.getByRole('button', { name: 'Add status' }).click();
  await page.getByRole('button', { name: 'Edit Donated' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog.getByLabel('Give them')).toBeVisible();
  await checkPage(page, 'status-delete');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Donated was deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Donated' })).toHaveCount(0);
});
