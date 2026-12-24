import { checkPage, expect, openMenu, PASSWORD, setUp, test } from './fixtures.ts';

test('adding, changing and deleting somebody without an account', async ({ page }) => {
  await setUp(page);
  await openMenu(page, 'People');
  await page.getByRole('button', { name: 'Add person' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Robin');
  await dialog.getByLabel('Relationship').fill('Daughter');
  await checkPage(page, 'people-add');
  await dialog.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText('Robin was added')).toBeVisible();

  await page.getByRole('button', { name: 'Edit Robin' }).click();
  await dialog.getByLabel('Phone or email').fill('0400 000 000');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Daughter · 0400 000 000')).toBeVisible();
  await checkPage(page, 'people');

  await page.getByRole('button', { name: 'Edit Robin' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Delete Robin?');
  await checkPage(page, 'people-delete');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Edit Robin' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Robin' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'Edit Robin' })).toHaveCount(0);
});

test('inviting somebody, who then sees only what their role allows', async ({ page, browser }) => {
  await setUp(page);
  await page.goto('/settings/members');
  await page.getByRole('button', { name: 'Invite somebody' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Who is it for?').fill('Sam');
  await dialog.getByLabel('Role').selectOption('Read only');
  await checkPage(page, 'invite-dialog');
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const link = await dialog.getByLabel('Invitation link').inputValue();
  await dialog.getByRole('button', { name: 'Copy link' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Link copied');
  await checkPage(page, 'invite-link');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Sam · Read only')).toBeVisible();

  const context = await browser.newContext();
  const sam = await context.newPage();
  await sam.goto(link);
  await expect(sam.getByRole('heading', { name: 'Join Peach Street' })).toBeVisible();
  await checkPage(sam, 'invite-accept');
  await sam.getByLabel('Your name').fill('Sam');
  await sam.getByLabel('Email address').fill('sam@example.com');
  await sam.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sam.getByRole('button', { name: 'Create account and join' }).click();
  await expect(sam.getByRole('heading', { name: 'Hello, Sam' })).toBeVisible();

  await openMenu(sam, 'People');
  await expect(sam.getByText('Alex Peach')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Add person' })).toHaveCount(0);
  await expect(sam.getByRole('link', { name: 'Server' })).toHaveCount(0);
  await openMenu(sam, 'Assets');
  await expect(sam.getByText('No assets yet')).toBeVisible();
  await expect(sam.getByRole('link', { name: 'Add asset' })).toHaveCount(0);
  await sam.goto('/settings/household');
  await expect(sam.getByLabel('Household name')).toBeDisabled();
  await sam.goto('/server/backups');
  await expect(sam).toHaveURL('/');

  await sam.goto(link);
  await expect(sam.getByRole('heading', { name: 'This invitation cannot be used' })).toBeVisible();

  await page.reload();
  await page.getByLabel('Role of Sam').selectOption('Member');
  await expect(page.getByText('Sam is now: Member')).toBeVisible();
  await checkPage(page, 'members');
  await sam.goto('/people');
  await expect(sam.getByRole('button', { name: 'Add person' })).toBeVisible();

  await page.getByLabel('Role of Sam').selectOption('Guest');
  await expect(page.getByText('Sam is now: Guest')).toBeVisible();
  await sam.goto('/assets');
  await expect(sam.getByText('Nothing has been shared with you yet.')).toBeVisible();
  await expect(sam.getByRole('link', { name: 'Assets', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Remove Sam' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Sam was removed')).toBeVisible();
  await sam.goto('/people');
  await expect(sam.getByText('You do not belong to a household')).toBeVisible();
  await context.close();
});

test('household settings change how dates look', async ({ page }) => {
  await setUp(page);
  await page.goto('/settings/household');
  await page.getByLabel('Household name').fill('Beach House');
  await page.getByLabel('Date format').selectOption({ index: 2 });
  await checkPage(page, 'household');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved')).toBeVisible();
  await page.goto('/settings/activity');
  await expect(page.getByText('changed the household settings')).toBeVisible();
  await expect(page.locator('time').first()).toHaveText(/^\d{4}-\d{2}-\d{2}, \d{1,2}:\d{2}/);
  await checkPage(page, 'activity');
});

test('the whole interface works from the keyboard', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones have no Tab key');
  await setUp(page);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#content')).toBeFocused();

  await page.goto('/people');
  await page.getByRole('button', { name: 'Add person' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add person' })).toBeFocused();
});
