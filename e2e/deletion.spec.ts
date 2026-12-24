import type { Page } from '@playwright/test';
import {
  addMember,
  checkPage,
  expect,
  householdPath,
  openMenu,
  PASSWORD,
  send,
  setUp,
  test,
} from './fixtures.ts';

/** Fills in the dialog that adds a household. */
async function create(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add household' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Household name').fill(name);
  await dialog.getByRole('button', { name: 'Add household' }).click();
  await expect(page.getByText(`${name} was added`)).toBeVisible();
}

test('somebody has a household of their own, and deletes it and their account', async ({
  page,
}) => {
  await setUp(page);
  const sam = await addMember(page, 'Sam', 'member');
  const dialog = sam.getByRole('dialog');
  await sam.goto('/settings/household');
  await expect(sam.getByRole('button', { name: 'Leave household' })).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Add household' })).toHaveCount(0);

  await page.goto('/server/households');
  await page.getByLabel('Everybody with an account can create households').check();
  await expect(page.getByText('Changes saved')).toBeVisible();
  await checkPage(page, 'server-households');

  await sam.reload();
  await create(sam, 'Boat');
  await expect(sam).toHaveURL('/');
  await expect(sam.getByRole('heading', { name: 'Boat' })).toBeVisible();
  await sam.goto('/settings/household');
  await expect(sam.getByLabel('Household name')).toHaveValue('Boat');
  await expect(sam.getByRole('button', { name: 'Leave household' })).toHaveCount(0);
  await checkPage(sam, 'household-alone');
  await sam.getByRole('button', { name: 'Delete household' }).click();
  await dialog.getByLabel('Current password').fill('not this one');
  await dialog.getByRole('button', { name: 'Delete household' }).click();
  await expect(dialog.getByText('That is not your current password.')).toBeVisible();
  await checkPage(sam, 'household-delete');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Delete household' }).click();
  await expect(sam.getByText('Boat is deleted')).toBeVisible();
  await expect(sam.getByRole('heading', { name: 'Peach Street' })).toBeVisible();

  await sam.goto('/settings/household');
  await create(sam, 'Cabin');
  await openMenu(sam, 'Settings');
  await sam.getByRole('button', { name: 'Delete account' }).click();
  await expect(dialog.getByText('Nobody else is in these households')).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveText(['Cabin']);
  await checkPage(sam, 'account-delete');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Delete my account' }).click();
  await expect(sam.getByText('Your account is deleted')).toBeVisible();
  await expect(sam).toHaveURL('/sign-in');
  await sam.goto('/assets');
  await expect(sam).toHaveURL(/\/sign-in/);

  await page.goto('/settings/activity');
  await expect(page.getByText('Sam left the household')).toBeVisible();
  await page.goto('/server/activity');
  await expect(page.getByText('Sam deleted the account of Sam')).toBeVisible();
  await expect(page.getByText('Sam deleted the household Cabin')).toBeVisible();
  await expect(page.getByText("changed the server's settings")).toBeVisible();
});

test('a server administrator deletes an account, unless somebody depends on it', async ({
  page,
}) => {
  await setUp(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('You are the only server administrator.')).toBeVisible();
  await expect(dialog.getByLabel('Current password')).toHaveCount(0);
  await checkPage(page, 'account-needed');
  await page.keyboard.press('Escape');

  const kim = await addMember(page, 'Kim', 'member');
  await page.goto('/server');
  await page.getByRole('button', { name: 'Actions for Alex Peach' }).click();
  await expect(page.getByRole('menuitem', { name: 'Delete account' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const ask = async () => {
    await page.getByRole('button', { name: 'Actions for Kim' }).click();
    await page.getByRole('menuitem', { name: 'Delete account' }).click();
  };

  // Kim becomes the only administrator of another household.
  const base = await householdPath(page);
  const settings = await send<object>(page, 'GET', base);
  const club = await send<{ id: string }>(page, 'POST', '/households', {
    ...settings,
    name: 'Club',
  });
  const path = `/households/${club.id}`;
  const { token } = await send<{ token: string }>(page, 'POST', `${path}/invitations`, {
    role: 'household_admin',
  });
  await send(kim, 'POST', `/invitations/${token}/accept`);
  type Member = { id: string; name: string };
  const members = await send<Member[]>(page, 'GET', `${path}/members`);
  const alex = members.find(({ name }) => name === 'Alex Peach')?.id;
  await send(page, 'PATCH', `${path}/members/${alex}`, { role: 'read_only' });
  await ask();
  await expect(dialog.getByText('Kim is the only administrator of Club.')).toBeVisible();
  await page.keyboard.press('Escape');

  await send(page, 'DELETE', `${path}/membership`);
  await ask();
  await expect(dialog.getByText('Nobody but Kim is in these households')).toBeVisible();
  await expect(dialog.getByRole('listitem')).toHaveText(['Club']);
  await checkPage(page, 'account-delete-other');
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Delete this account' }).click();
  await expect(page.getByText('The account of Kim is deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Actions for Kim' })).toHaveCount(0);
  await kim.reload();
  await expect(kim).toHaveURL(/\/sign-in/);
});
