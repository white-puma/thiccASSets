import type { Page } from '@playwright/test';
import { checkPage, expect, householdPath, send, setUp, test } from './fixtures.ts';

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
/** A panel or group on the page, found by its heading. */
const panel = (page: Page, title: string) =>
  page.locator('section', { has: page.getByRole('heading', { name: title, exact: true }) });

test('an asset loses value each year, until somebody says what it is worth', async ({ page }) => {
  await setUp(page);
  const bought = new Date(Date.now() - 2 * 365.25 * 86_400_000).toISOString().slice(0, 10);
  await page.goto('/assets/new');
  await page.getByLabel('Name', { exact: true }).fill('Laptop');
  await page.getByRole('heading', { name: 'Money and warranty' }).click();
  await page.getByLabel('Loses value').selectOption('The same amount each year');
  await page.getByLabel('For how many years').fill('4');
  await expect(page.getByText('Fill in the price and the day you bought it')).toBeVisible();
  await page.getByLabel('Price paid').fill('2000');
  await page.getByLabel('Bought on').fill(bought);
  await expect(
    page.getByText(/^That makes it worth about \$(999|1,000)\.\d\d today\.$/),
  ).toBeVisible();
  await page.getByLabel('But never less than').fill('1200');
  await expect(
    page.getByText(/^That makes it worth about \$(1,599|1,600)\.\d\d today\.$/),
  ).toBeVisible();
  await checkPage(page, 'loses-value');
  await page.getByLabel('For how many years').fill('');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByLabel('For how many years')).toBeFocused();
  await page.getByLabel('For how many years').fill('4');
  await page.getByRole('button', { name: 'Add asset' }).click();

  const money = panel(page, 'Money and warranty');
  await expect(money.getByText(/^\$(1,599|1,600)\.\d\d \(estimated\)$/)).toBeVisible();
  await expect(money.getByText('Over 4 years, down to $1,200.00')).toBeVisible();

  const value = async (amount: string, day: string | null, note = '') => {
    await money.getByRole('button', { name: 'Add a value' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Worth').fill(amount);
    if (day) await dialog.getByLabel('On', { exact: true }).fill(day);
    await dialog.getByLabel('Where that comes from').fill(note);
    if (note) await checkPage(page, 'add-value');
    await dialog.getByRole('button', { name: 'Add a value' }).click();
    await expect(dialog).toBeHidden();
  };
  await value('1450', null, 'A similar one for sale');
  await expect(money.getByText('$1,450.00')).toHaveCount(2);
  await expect(money.getByText('estimated')).toHaveCount(0);
  await value('1900', bought);
  // The latest day counts, not what was entered last.
  await expect(money.getByText('$1,450.00')).toHaveCount(2);
  await expect(money.getByRole('listitem')).toHaveCount(2);
  await checkPage(page, 'values');

  await money
    .getByRole('button', { name: /Delete the value of/ })
    .first()
    .click();
  await expect(money.getByRole('listitem')).toHaveCount(1);
  await expect(money.getByText('$1,900.00')).toHaveCount(2);
  const history = panel(page, 'History');
  await expect(history.getByText(/^Deleted the value of .*, which was \$1,450\.00$/)).toBeVisible();
  await expect(history.getByText(/^Worth \$1,900\.00 on /)).toBeVisible();
});

test('parts and accessories belong to something, and move along with it', async ({ page }) => {
  await setUp(page);
  const [study, attic] = [await place(page, 'Study'), await place(page, 'Attic')];
  const at = (locationId: string) => ({ homeLocationId: locationId, stock: { locationId } });
  const computer = await add(page, 'Computer', at(study));
  const disk = await add(page, 'Disk', { ...at(study), brand: 'Samsung' });
  await add(page, 'Printer', at(study));
  await add(page, 'Ink', { tracking: 'quantity', stock: { locationId: study, quantity: 3 } });

  await page.goto(`/assets/${computer}`);
  await page.getByRole('button', { name: 'Add related asset' }).click();
  const dialog = page.getByRole('dialog');
  // It cannot belong to itself.
  await expect(dialog.getByRole('listitem')).toHaveCount(3);
  await dialog.getByRole('button', { name: /^Disk/ }).click();
  await expect(dialog.getByRole('button', { name: /^Disk/, pressed: true })).toBeVisible();
  await dialog
    .getByLabel('How they belong together')
    .selectOption('It is an accessory for Computer');
  await dialog.getByLabel('Find an asset').fill('print');
  await expect(dialog.getByRole('listitem')).toHaveCount(1);
  await dialog.getByRole('button', { name: /^Printer/ }).click();
  await expect(dialog.getByRole('button', { name: /^Printer/, pressed: true })).toBeVisible();
  await checkPage(page, 'choose-related');
  await dialog.getByRole('button', { name: 'Done' }).click();

  const related = panel(page, 'Related assets');
  await expect(related.getByRole('heading', { name: 'Parts' })).toBeVisible();
  await expect(related.getByRole('heading', { name: 'Accessories' })).toBeVisible();
  await related.scrollIntoViewIfNeeded();
  await checkPage(page, 'related');

  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await dialog.getByRole('button', { name: /^Move to/ }).click();
  await page.getByRole('button', { name: 'Attic', exact: true }).click();
  await expect(dialog.getByLabel('Take along what belongs to it')).toBeChecked();
  await checkPage(page, 'move-together');
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('Computer was moved')).toBeVisible();

  // The other way around, from the part to what it is in.
  await related.getByRole('link', { name: 'Disk' }).click();
  await expect(page.getByRole('heading', { name: 'Disk', level: 1 })).toBeVisible();
  await expect(panel(page, 'Where it is').getByText('Attic')).toBeVisible();
  await expect(related.getByRole('heading', { name: 'Part of' })).toBeVisible();
  await expect(panel(page, 'History').getByText('Part of: added Computer')).toBeVisible();
  await related.getByRole('button', { name: 'Remove Computer' }).click();
  await expect(page.getByText('Computer no longer belongs with this')).toBeVisible();
  await expect(related.getByRole('listitem')).toHaveCount(0);
  expect(disk && attic).toBeTruthy();
});

test('insurance says what it covers and whether that is enough', async ({ page }) => {
  await setUp(page);
  const home = await place(page, 'Home');
  await add(page, 'Television', { stock: { locationId: home }, replacementValue: 150_000 });
  const ring = await add(page, 'Ring', { purchasePrice: 400_000 });
  await add(page, 'Old chair', { stock: { locationId: home } });

  await page.goto('/assets');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Insurance' }).click();
  await expect(page.getByText('No policies yet')).toBeVisible();
  await checkPage(page, 'insurance-empty');
  await page.getByRole('link', { name: 'Add policy' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Home and contents');
  await page.getByLabel('Everything that belongs in one location').check();
  await page.getByRole('button', { name: 'Add policy' }).click();
  await expect(page.getByRole('button', { name: /^Location:/ })).toBeFocused();
  await page.getByRole('button', { name: /^Location:/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Home' }).click();
  await page.getByLabel('Insurance company').fill('NRMA');
  await page.getByLabel('Insured for').fill('1,000');
  await page.getByLabel('Renews on').fill(new Date().toISOString().slice(0, 10));
  await checkPage(page, 'policy-form');
  await page.getByRole('button', { name: 'Add policy' }).click();

  const short = 'Replacing all of this would cost $500.00 more than you are insured for.';
  await expect(page.getByText(short)).toBeVisible();
  await expect(page.getByText('1 asset is not counted')).toBeVisible();
  await expect(page.getByText('Renews soon')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Television' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ring' })).toHaveCount(0);
  await checkPage(page, 'policy');
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Insured for').fill('2000');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('You are insured for enough')).toBeVisible();

  // A policy for a few things that somebody picks.
  await page.goto('/assets/insurance/new');
  await page.getByLabel('Name', { exact: true }).fill('Valuables');
  await page.getByLabel('Only the assets you choose').check();
  await page.getByRole('button', { name: 'Add policy' }).click();
  await page.getByRole('button', { name: 'Choose assets' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Ring/ }).click();
  await dialog.getByRole('button', { name: /^Old chair/ }).click();
  await expect(dialog.getByRole('button', { pressed: true })).toHaveCount(2);
  await dialog.getByRole('button', { name: /^Old chair/ }).click();
  await expect(dialog.getByRole('button', { pressed: true })).toHaveCount(1);
  await checkPage(page, 'policy-choose');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('link', { name: 'Ring' })).toBeVisible();
  await expect(page.getByText('1 chosen asset')).toBeVisible();

  await page.goto('/assets/insurance');
  await expect(page.getByRole('listitem').filter({ hasText: 'Home and contents' })).toBeVisible();
  await checkPage(page, 'insurance');
  await page.goto(`/assets/${ring}`);
  await expect(
    panel(page, 'Money and warranty').getByRole('link', { name: 'Valuables' }),
  ).toBeVisible();

  // Many at once, from the list of assets and back off the policy.
  await page.goto('/assets');
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByLabel('Select Television').check();
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('menuitem', { name: 'Add to insurance' }).click();
  await dialog.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByText('1 asset changed')).toBeVisible();
  await page.goto('/assets/insurance');
  await page.getByRole('link', { name: 'Valuables' }).click();
  await expect(page.getByText('2 chosen assets')).toBeVisible();
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByLabel('Select Television').check();
  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('menuitem', { name: 'Take off this insurance' }).click();
  await expect(page.getByText('1 chosen asset', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Valuables was deleted')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Valuables' })).toHaveCount(0);
});

test('something that is there already is pointed out, and copies can be tidied', async ({
  page,
}) => {
  await setUp(page);
  await add(page, 'Drill', { brand: 'Ozito', model: 'PXC' });
  await page.goto('/assets/new');
  await page.getByLabel('Name', { exact: true }).fill('drill');
  await page.getByRole('heading', { name: 'Details' }).click();
  await page.getByLabel('Brand').fill('ozito');
  await page.getByLabel('Model').fill('pxc');
  await expect(page.getByText('You may have this already:')).toBeVisible();
  await expect(page.getByRole('link', { name: '#1 · Drill · Ozito PXC' })).toBeVisible();
  await checkPage(page, 'similar');
  await page.getByLabel('Serial number').fill('Z-1');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByRole('heading', { name: 'drill', level: 1 })).toBeVisible();
  await add(page, 'Saw');
  await add(page, 'Saw');

  await page.goto('/assets');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Find copies' }).click();
  await expect(page.getByRole('heading', { name: 'Added twice?' })).toBeVisible();
  const groups = page.locator('section', { hasText: 'The same name, brand and model' });
  await expect(groups).toHaveCount(2);
  await checkPage(page, 'copies');
  await groups
    .filter({ hasText: 'Saw' })
    .getByRole('button', { name: 'These are different things' })
    .click();
  await expect(groups).toHaveCount(1);
  await page.getByRole('button', { name: 'Move drill, number 2, to the trash' }).click();
  await expect(page.getByText('Nothing looks like it was added twice')).toBeVisible();
});
