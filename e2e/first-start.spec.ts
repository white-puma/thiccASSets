import { checkPage, expect, householdPath, PASSWORD, send, setUp, test } from './fixtures.ts';

test('a new user sets up ThiccASSets from an empty server', async ({ page }) => {
  await page.goto('/people');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await checkPage(page, 'setup-account');

  // Mistakes are explained beside the field, and the first one gets the cursor.
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Your name')).toBeFocused();
  await expect(page.getByLabel('Your name')).toHaveAccessibleDescription('Fill this in.');
  await page.getByLabel('Your name').fill('Alex Peach');
  await page.getByLabel('Email address').fill('not an address');
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter an email address, such as sam@example.com.')).toBeVisible();
  await expect(page.getByText('Use at least 10 characters.')).toBeVisible();
  await checkPage(page, 'setup-mistakes');

  await page.getByLabel('Email address').fill('alex@example.com');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();

  // Guessed from the browser, which these tests place in Sydney.
  await expect(page.getByLabel('Currency')).toHaveValue('AUD');
  await expect(page.getByLabel('Time zone')).toHaveValue('Australia/Sydney');
  await expect(page.getByLabel('Date format')).toHaveValue('dd/MM/yyyy');
  await page.getByLabel('Household name').fill('Peach Street');
  await checkPage(page, 'setup-household');
  await page.getByRole('button', { name: 'Finish setup' }).click();

  await expect(page.getByRole('heading', { name: 'Hello, Alex Peach' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Get your household ready' })).toBeVisible();
  await checkPage(page, 'home');
  await page.goto('/setup');
  await expect(page).toHaveURL('/');
});

test('signing out and in again', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'Sign out' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await checkPage(page, 'sign-in');

  await page.getByLabel('Email address').fill('alex@example.com');
  await page.getByLabel('Password', { exact: true }).fill('the wrong password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('That email and password do not match.');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Hello, Alex Peach' })).toBeVisible();
});

test('the dark theme is readable and remembered', async ({ page }) => {
  await setUp(page);
  await page.goto('/settings');
  await page.getByLabel('Theme').selectOption('Dark');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved')).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const { id } = await send<{ id: string }>(page, 'POST', `${await householdPath(page)}/assets`, {
    name: 'Cordless drill',
    purchasePrice: 24950,
    tags: ['power tools'],
  });
  for (const path of [
    '/',
    '/assets',
    '/assets/new',
    `/assets/${id}`,
    '/locations',
    '/people',
    '/settings',
    '/settings/lists',
    '/settings/members',
    '/server/backups',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveCount(0);
    await checkPage(page, `dark${path.replace(id, 'one').replaceAll('/', '-')}`);
  }
});

test('an address that does not exist says so', async ({ page }) => {
  await setUp(page);
  await page.goto('/no/such/page');
  await expect(page.getByRole('heading', { name: 'There is nothing here' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page).toHaveURL('/');
});
