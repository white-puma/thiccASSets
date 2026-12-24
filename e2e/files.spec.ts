import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { checkPage, expect, householdPath, openMenu, send, setUp, test } from './fixtures.ts';

/** A picture of one colour, as a file to choose. */
async function picture(name: string, color: string) {
  const buffer = await sharp({
    create: { width: 1200, height: 900, channels: 3, background: color },
  })
    .jpeg()
    .toBuffer();
  return { name, mimeType: 'image/jpeg', buffer };
}
const receipt = {
  name: 'Receipt.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\ntrailer<</Root 1 0 R>>',
  ),
};

/** Presses a button that opens the file chooser, and chooses these. */
async function choose(page: Page, button: string, files: Parameters<Page['setInputFiles']>[1]) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  await (await chooser).setFiles(files);
}

async function openDrill(page: Page) {
  const path = `${await householdPath(page)}/assets`;
  const { id } = await send<{ id: string }>(page, 'POST', path, { name: 'Drill' });
  await page.goto(`/assets/${id}`);
  return `${path}/${id}`;
}

test('photos are added, looked through and put in order', async ({ page }) => {
  await setUp(page);
  await openDrill(page);
  await expect(page.getByText('No photos yet')).toBeVisible();
  await choose(page, 'Add photos', [
    await picture('front.jpg', '#c43'),
    await picture('back.jpg', '#37a'),
    { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a picture') },
    await picture('side.jpg', '#3a6'),
  ]);
  await expect(page.getByText(/notes.jpg was not added. This file is not a picture/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Open photo/ })).toHaveCount(3);
  await checkPage(page, 'asset-photos');

  await page.getByRole('button', { name: 'Open photo 2 of 3' }).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByText('Photo 2 of 3 · back.jpg')).toBeVisible();
  await expect(viewer.getByRole('img', { name: 'back.jpg' })).toBeInViewport();
  await checkPage(page, 'photo');
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('Photo 3 of 3 · side.jpg')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Next photo' })).toBeDisabled();
  const download = page.waitForEvent('download');
  await viewer.getByRole('link', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('side.jpg');

  await viewer.getByRole('button', { name: 'Actions for side.jpg' }).click();
  await page.getByRole('menuitem', { name: 'Use as the main photo' }).click();
  await expect(viewer.getByText('Photo 1 of 3 · side.jpg')).toBeVisible();
  await viewer.getByRole('button', { name: 'Actions for side.jpg' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(viewer.getByText('Photo 1 of 2 · front.jpg')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  // Back where it was opened from: the photo of the back, which is still the second one.
  await expect(page.getByRole('button', { name: 'Open photo 2 of 2' })).toBeFocused();
  await expect(page.getByText('Photo deleted: side.jpg')).toBeVisible();

  await openMenu(page, 'Assets');
  const row = page.getByRole('listitem').filter({ hasText: 'Drill' });
  await expect(row.locator('img')).toHaveJSProperty('naturalWidth', 320);
  await checkPage(page, 'assets-photos');
});

test('documents are kept with an asset', async ({ page, context }) => {
  await setUp(page);
  await openDrill(page);
  await page.getByRole('button', { name: 'Add document' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Kind')).toHaveValue('receipt');
  await checkPage(page, 'document-add');
  await choose(page, 'Choose files', [receipt, await picture('IMG_7.jpg', '#eee')]);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Receipt.pdf', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'IMG_7.jpg', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Actions for IMG_7.jpg' }).click();
  await page.getByRole('menuitem', { name: 'Change name or kind' }).click();
  await dialog.getByLabel('Name').fill('Warranty card.jpg');
  await dialog.getByLabel('Kind').selectOption('Warranty');
  await checkPage(page, 'document-edit');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  const card = page.getByRole('link', { name: 'Warranty card.jpg', exact: true });
  await expect(card).toBeVisible();
  await expect(page.getByText(/^Warranty · /)).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await checkPage(page, 'asset-documents');

  const tab = context.waitForEvent('page');
  await card.click();
  const opened = await tab;
  await expect(opened.locator('img')).toHaveJSProperty('naturalWidth', 1200);
  await opened.close();

  await page.getByRole('button', { name: 'Actions for Receipt.pdf' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Delete Receipt.pdf?' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Receipt deleted: Receipt.pdf')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Receipt.pdf', exact: true })).toHaveCount(0);
});

test('a new asset takes its photos along', async ({ page }) => {
  await setUp(page);
  await page.goto('/assets/new');
  await page.getByLabel('Name').fill('Ladder');
  await choose(page, 'Choose photos', [
    await picture('one.jpg', '#c43'),
    await picture('two.jpg', '#37a'),
  ]);
  await choose(page, 'Choose photos', await picture('three.jpg', '#3a6'));
  await page.getByRole('button', { name: 'Remove two.jpg' }).click();
  await expect(page.getByRole('img', { name: 'three.jpg' })).toHaveJSProperty('width', 256);
  await choose(page, 'Choose photos', {
    name: 'IMG_4.HEIC',
    mimeType: 'image/heic',
    buffer: readFileSync('test/fixtures/photo.heic'),
  });
  // This browser cannot show that kind, so its name stands in until the server has converted it.
  await expect(page.getByText('IMG_4.HEIC')).toBeVisible();
  await page.getByRole('button', { name: 'Choose photos' }).scrollIntoViewIfNeeded();
  await checkPage(page, 'asset-add-photos');
  await page.getByRole('button', { name: 'Add asset' }).click();
  await expect(page.getByRole('heading', { name: 'Ladder', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: /Open photo/ })).toHaveCount(3);
});

test('the storage page says what takes room', async ({ page }) => {
  await setUp(page);
  await openDrill(page);
  await choose(page, 'Add photos', await picture('front.jpg', '#c43'));
  await expect(page.getByRole('button', { name: 'Open photo 1 of 1' })).toBeVisible();
  await openMenu(page, 'Server');
  await page.getByRole('link', { name: 'Storage' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Peach Street' })).toContainText(
    '1 photo or document',
  );
  await expect(page.getByText(/One file can be up to 100 MB/)).toBeVisible();
  await checkPage(page, 'storage');
});
