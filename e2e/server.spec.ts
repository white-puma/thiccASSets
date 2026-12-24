import * as tar from 'tar';
import { checkPage, expect, openMenu, PASSWORD, setUp, test } from './fixtures.ts';

test('backing up and restoring from the interface', async ({ page }) => {
  await setUp(page);
  await openMenu(page, 'Server');
  await checkPage(page, 'accounts');
  await page.getByRole('link', { name: 'Backups' }).click();
  await page.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.getByText('Made by hand')).toBeVisible();
  await checkPage(page, 'backups');

  await openMenu(page, 'People');
  await page.getByRole('button', { name: 'Add person' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Added later');
  await page.getByRole('dialog').getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByRole('button', { name: 'Edit Added later' })).toBeVisible();

  await page.goto('/server/backups');
  await page.getByRole('button', { name: /^Restore the backup/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('This page reloads when the server is ready.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 20_000 });

  await page.getByLabel('Email address').fill('alex@example.com');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await openMenu(page, 'People');
  await expect(page.getByRole('button', { name: 'Edit Alex Peach' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Added later' })).toHaveCount(0);
  await page.goto('/server/backups');
  await expect(page.getByText('Before a restore')).toBeVisible();
});

test('downloading a backup after confirming the password', async ({ page }) => {
  await setUp(page);
  await page.goto('/server/backups');
  await page.getByRole('button', { name: 'Back up now' }).click();
  await page.getByRole('button', { name: /^Download the backup/ }).click();
  await checkPage(page, 'backup-download');

  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Current password').fill('a wrong guess');
  await dialog.getByRole('button', { name: 'Download' }).click();
  await expect(dialog.getByText('That is not your current password.')).toBeVisible();

  await dialog.getByLabel('Current password').fill('correct horse battery');
  const arriving = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download' }).click();
  const download = await arriving;
  expect(download.suggestedFilename()).toMatch(/^thiccassets-.+-manual\.tar\.gz$/);
  const names: string[] = [];
  await tar.list({ file: await download.path(), onReadEntry: (entry) => names.push(entry.path) });
  expect(names).toEqual(expect.arrayContaining(['manifest.json', 'database.sqlite']));
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Your download has started')).toBeVisible();

  await page.goto('/server/activity');
  await expect(page.getByText('downloaded a backup')).toBeVisible();
});

test('uploading a backup that was downloaded before', async ({ page }) => {
  await setUp(page);
  await page.goto('/server/backups');
  await page.getByRole('button', { name: 'Back up now' }).click();
  await page.getByRole('button', { name: /^Download the backup/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  const arriving = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download' }).click();
  const file = await (await arriving).path();
  await page.getByRole('button', { name: /^Delete the backup/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('There are no backups yet')).toBeVisible();

  await page.getByRole('button', { name: 'Upload a backup' }).click();
  await checkPage(page, 'backup-upload');
  const wrong = { name: 'holiday.gz', mimeType: 'application/gzip', buffer: Buffer.from('no') };
  await dialog.getByLabel('Backup file').setInputFiles(wrong);
  await dialog.getByRole('button', { name: 'Upload a backup' }).click();
  await expect(dialog.getByText('This backup cannot be used.')).toBeVisible();
  await dialog.getByLabel('Backup file').setInputFiles(file);
  await dialog.getByRole('button', { name: 'Upload a backup' }).click();
  await expect(page.getByText('The backup is ready to restore')).toBeVisible();
  await expect(page.getByText('Uploaded ·')).toBeVisible();

  await page.getByRole('button', { name: /^Restore the backup/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 20_000 });
});

test('a password reset link', async ({ page, browser }) => {
  await setUp(page);
  await page.goto('/server');
  await page.getByRole('button', { name: 'Actions for Alex Peach' }).click();
  await checkPage(page, 'account-menu');
  await page.getByRole('menuitem', { name: 'Create password reset link' }).click();
  const link = await page.getByLabel('Password reset link').inputValue();

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(link);
  await expect(visitor.getByText('For alex@example.com')).toBeVisible();
  await visitor.getByLabel('New password').fill('a brand new password');
  await checkPage(visitor, 'reset');
  await visitor.getByRole('button', { name: 'Save new password' }).click();
  await expect(visitor.getByText('Your password was changed.')).toBeVisible();
  await visitor.getByLabel('Email address').fill('alex@example.com');
  await visitor.getByLabel('Password', { exact: true }).fill('a brand new password');
  await visitor.getByRole('button', { name: 'Sign in' }).click();
  await expect(visitor.getByRole('heading', { name: 'Hello, Alex Peach' })).toBeVisible();
  await context.close();

  // The old session ended with the old password, and the page notices.
  await page.goto('/server');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('the API documentation opens for somebody signed in', async ({ page }) => {
  await setUp(page);
  await page.goto('/api/docs');
  await expect(page.getByRole('heading', { name: /ThiccASSets API/ })).toBeVisible();
});
