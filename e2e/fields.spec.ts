import type { Page } from '@playwright/test';
import { checkPage, expect, householdPath, openMenu, send, setUp, test } from './fixtures.ts';

interface Made {
  id: string;
  name: string;
}
interface Category extends Made {
  parentId: string | null;
}

const addField = async (page: Page, field: Record<string, unknown>) =>
  send<Made>(page, 'POST', `${await householdPath(page)}/fields`, { categoryIds: null, ...field });

/** Two main categories, by name. */
async function twoCategories(page: Page) {
  const all = await send<Category[]>(page, 'GET', `${await householdPath(page)}/categories`);
  const [first, second] = all.filter((c) => c.parentId === null);
  if (!first || !second) throw new Error('A new household has categories');
  return [first, second] as const;
}

test('adding fields, and using them on an asset', async ({ page }) => {
  await setUp(page);
  const [vehicles, other] = await twoCategories(page);
  await page.goto('/settings/lists');
  await expect(page.getByText('No fields of your own yet')).toBeVisible();

  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Add field' }).click();
  await dialog.getByLabel('Name').fill('Number plate');
  await dialog.getByLabel('Only some categories').check();
  await dialog.getByLabel(vehicles.name, { exact: true }).check();
  await checkPage(page, 'field-add');
  await dialog.getByRole('button', { name: 'Add field' }).click();
  await expect(page.getByText('Number plate was added')).toBeVisible();

  await page.getByRole('button', { name: 'Add field' }).click();
  await dialog.getByLabel('Name').fill('Battery');
  await dialog.getByLabel('What goes in it').selectOption('One of several choices');
  await dialog.getByRole('button', { name: 'Add field' }).click();
  await expect(dialog.getByText('Fill in at least one choice')).toBeVisible();
  await dialog.getByLabel('Choice 1').fill('AA');
  await page.keyboard.press('Enter');
  await expect(dialog.getByLabel('Choice 2')).toBeFocused();
  await page.keyboard.type('CR2032');
  await dialog.getByRole('button', { name: 'Add a choice' }).click();
  await checkPage(page, 'field-choices');
  await dialog.getByRole('button', { name: 'Add field' }).click();
  await expect(dialog).toHaveCount(0);

  const up = page.getByRole('button', { name: 'Move Battery up' });
  await up.press('Enter');
  await expect(up).toBeDisabled();
  await expect(up).toBeFocused();
  await expect(page.getByRole('button', { name: 'Move Number plate up' })).toBeEnabled();
  await checkPage(page, 'fields');

  await page.goto('/assets/new');
  await page.getByLabel('Name', { exact: true }).fill('Trailer');
  await expect(page.getByLabel('Battery')).toBeVisible();
  await expect(page.getByLabel('Number plate')).toHaveCount(0);
  await page.getByLabel('Category').selectOption(other.id);
  await expect(page.getByLabel('Number plate')).toHaveCount(0);
  await page.getByLabel('Category').selectOption(vehicles.id);
  await page.getByLabel('Number plate').fill('ABC 123');
  await page.getByLabel('Battery').selectOption('CR2032');
  await checkPage(page, 'asset-own-fields');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByRole('heading', { name: 'Trailer', level: 1 })).toBeVisible();
  await expect(page.getByText('ABC 123')).toBeVisible();
  await expect(page.getByText('CR2032')).toBeVisible();

  // What is in it stays in view when the category no longer has the field.
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Category').selectOption(other.id);
  await page.getByLabel('Number plate').fill('XYZ 789');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('XYZ 789').first()).toBeVisible();
  await expect(page.getByText(/Number plate: ABC 123 → XYZ 789/)).toBeVisible();
  await checkPage(page, 'asset-fields-shown');

  await openMenu(page, 'Assets');
  await page.getByRole('searchbox').fill('xyz');
  await expect(page.getByRole('link', { name: 'Trailer' })).toBeVisible();
  await page.getByRole('searchbox').fill('abc 123');
  await expect(page.getByRole('link', { name: 'Trailer' })).toHaveCount(0);

  await page.goto('/settings/lists');
  await page.getByRole('button', { name: 'Edit Number plate' }).click();
  await expect(dialog.getByLabel('What goes in it')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  const sure = page.getByRole('alertdialog');
  await expect(sure.getByText('1 asset has something in it')).toBeVisible();
  await sure.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Number plate was deleted')).toBeVisible();
});

test('every kind of field is checked and shown', async ({ page }) => {
  await setUp(page);
  await addField(page, { name: 'Power', type: 'number', unit: 'W' });
  await addField(page, { name: 'Next service', type: 'date' });
  await addField(page, { name: 'Insured', type: 'yesNo' });
  await addField(page, { name: 'Manual online', type: 'link' });
  await page.goto('/assets/new');
  await page.getByLabel('Name', { exact: true }).fill('Heater');
  await page.getByLabel('Power (W)').fill('lots');
  await page.getByLabel('Next service').fill('2027-03-01');
  await page.getByLabel('Insured').selectOption('Yes');
  await page.getByLabel('Manual online').fill('example.com/heater');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByLabel('Power (W)')).toBeFocused();
  await expect(page.getByLabel('Power (W)')).toHaveAttribute('aria-invalid', 'true');
  await checkPage(page, 'fields-wrong');
  await page.getByLabel('Power (W)').fill('2,400');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByText('2400 W')).toBeVisible();
  await expect(page.getByText(/1 Mar(ch)? 2027|01\/03\/2027/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'example.com/heater' })).toHaveAttribute(
    'href',
    'https://example.com/heater',
  );
  await checkPage(page, 'fields-shown');
});

test('a template fills in a new asset', async ({ page }) => {
  await setUp(page);
  const [category] = await twoCategories(page);
  const field = await addField(page, { name: 'Voltage', type: 'number', unit: 'V' });
  const base = await householdPath(page);
  const { id } = await send<Made>(page, 'POST', `${base}/assets`, {
    name: 'Drill',
    brand: 'Ozito',
    serialNumber: 'SN-1',
    categoryId: category.id,
    tags: ['tools'],
    fields: { [field.id]: '18' },
  });

  await page.goto(`/assets/${id}`);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Save as a template' }).click();
  await expect(page.getByLabel('Name of the template')).toHaveValue('Drill');
  await expect(page.getByLabel('Voltage (V)')).toHaveValue('18');
  await expect(page.getByLabel('Serial number')).toHaveCount(0);
  await page.getByLabel('Name of the template').fill('Ozito 18 V');
  await checkPage(page, 'template');
  await page.getByRole('button', { name: 'Add template' }).click();
  await expect(page.getByRole('link', { name: 'Ozito 18 V' })).toBeVisible();

  await page.goto('/assets/new');
  await page.getByLabel('Start from a template').selectOption('Ozito 18 V');
  await expect(page.getByLabel('Category')).toHaveValue(category.id);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Voltage (V)')).toHaveValue('18');
  await checkPage(page, 'asset-from-template');
  await page.getByLabel('Name', { exact: true }).fill('Sander');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByRole('heading', { name: 'Sander', level: 1 })).toBeVisible();
  await expect(page.getByText('18 V')).toBeVisible();
  await expect(page.getByText('Ozito')).toBeVisible();
  await expect(page.getByText('SN-1')).toHaveCount(0);

  await page.goto('/settings/lists');
  await page.getByRole('link', { name: 'Ozito 18 V' }).click();
  await expect(page.getByRole('heading', { name: 'Edit Ozito 18 V' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Ozito 18 V was deleted')).toBeVisible();
  await expect(page.getByText('No templates yet')).toBeVisible();
});
