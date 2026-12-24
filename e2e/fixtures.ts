import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';

export const PASSWORD = 'correct horse battery';

/** Starts the real server on empty data for each test, exactly as a new user would. */
export const test = base.extend<{ server: undefined }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the first argument's shape
  baseURL: ({}, use, { parallelIndex }) => use(`http://127.0.0.1:${8181 + parallelIndex}`),
  server: [
    async ({ baseURL }, use) => {
      const dir = mkdtempSync(join(tmpdir(), 'thicc-e2e-'));
      const { port } = new URL(baseURL ?? '');
      const child: ChildProcess = spawn(process.execPath, ['src/server/main.ts'], {
        env: {
          ...process.env,
          DATA_DIR: dir,
          PORT: port,
          HOST: '127.0.0.1',
          TZ: 'Australia/Sydney',
          LOG_LEVEL: 'warn',
        },
        stdio: 'inherit',
      });
      await expect(async () => {
        expect((await fetch(`${baseURL}/healthz`)).ok).toBe(true);
      }).toPass({ timeout: 20_000 });
      await use(undefined);
      const stopped = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await stopped;
      rmSync(dir, { recursive: true, force: true });
    },
    { auto: true },
  ],
});
export { expect };

/** Checks the page against WCAG 2.2 AA, and that nothing makes it scroll sideways. */
export async function checkPage(page: Page, name: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
    `Accessibility of ${name}`,
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  if (process.env.SCREENSHOTS) {
    const project = test.info().project.name;
    await page.screenshot({ path: `${process.env.SCREENSHOTS}/${project}-${name}.png` });
  }
}

export async function setUp(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Your name').fill('Alex Peach');
  await page.getByLabel('Email address').fill('alex@example.com');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Household name').fill('Peach Street');
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Alex Peach' })).toBeVisible();
}

/** On a phone, some pages are behind "More". */
export async function openMenu(page: Page, name: string): Promise<void> {
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu).toBeVisible();
  const link = menu.getByRole('link', { name });
  if (await link.isVisible()) return link.click();
  await menu.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name }).click();
}

/** Sends a request as the person signed in, to prepare what a test is not about. */
export function send<T>(page: Page, method: string, path: string, body?: unknown): Promise<T> {
  return page.evaluate(
    async ([method, path, body]) => {
      const response = await fetch(`/api/v1${path}`, {
        method: String(method),
        ...(body !== undefined && {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.status === 204 ? null : response.json();
    },
    [method, path, body],
  );
}

/** The address of the first household of the person signed in. */
export async function householdPath(page: Page): Promise<string> {
  const me = await send<{ memberships: { household: { id: string } }[] }>(page, 'GET', '/me');
  return `/households/${me.memberships[0]?.household.id}`;
}

/** Lets somebody else join the household, and gives a browser window that they are signed in to. */
export async function addMember(page: Page, name: string, role: string): Promise<Page> {
  const path = `${await householdPath(page)}/invitations`;
  const { token } = await send<{ token: string }>(page, 'POST', path, { role });
  const { viewport, isMobile, hasTouch, colorScheme } = test.info().project.use;
  const context = await page
    .context()
    .browser()
    ?.newContext({
      baseURL: new URL(page.url()).origin,
      ...(viewport !== undefined && { viewport }),
      ...(isMobile !== undefined && { isMobile }),
      ...(hasTouch !== undefined && { hasTouch }),
      ...(colorScheme !== undefined && { colorScheme }),
    });
  if (!context) throw new Error('This browser cannot open another window');
  const other = await context.newPage();
  await other.goto('/');
  const email = `${name.toLowerCase()}@example.com`;
  await send(other, 'POST', `/invitations/${token}/register`, { name, email, password: PASSWORD });
  await other.goto('/');
  await expect(other.getByRole('heading', { name: `Hello, ${name}` })).toBeVisible();
  return other;
}
