import { pino } from 'pino';
import { expect, test, vi } from 'vitest';
import { job } from '../src/server/db/schema.ts';
import { createScheduler, nextDailyRun } from '../src/server/scheduler/scheduler.ts';
import { TestServer } from './helpers.ts';

const log = pino({ level: 'silent' });
const HOUR = 60 * 60 * 1000;

test.each([
  ['later today', '2026-06-10T10:00:00+10:00', '2026-06-11T03:00:00+10:00'],
  ['just before', '2026-06-10T02:59:59+10:00', '2026-06-10T03:00:00+10:00'],
  ['exactly now', '2026-06-10T03:00:00+10:00', '2026-06-11T03:00:00+10:00'],
  // Sydney's clocks go forward at 02:00 on 4 October 2026 and back at 03:00 on 5 April 2026.
  ['clocks forward', '2026-10-03T12:00:00+10:00', '2026-10-04T03:00:00+11:00'],
  ['clocks back', '2026-04-04T12:00:00+11:00', '2026-04-05T03:00:00+10:00'],
])('a daily job keeps to the clock on the wall: %s', (_name, now, expected) => {
  const next = nextDailyRun('03:00', 'Australia/Sydney', new Date(now));
  expect(next.toISOString()).toBe(new Date(expected).toISOString());
});

test('a time skipped by daylight saving still runs that day', () => {
  const next = nextDailyRun('02:30', 'Australia/Sydney', new Date('2026-10-03T12:00:00+10:00'));
  expect(next.toISOString()).toBe(new Date('2026-10-04T03:30:00+11:00').toISOString());
});

async function setUp(run: () => Promise<void> | void) {
  const { db } = (await TestServer.start()).running;
  const definitions = [
    { key: 'test', next: (now: Date) => new Date(now.getTime() + 24 * HOUR), run },
  ];
  const create = () => createScheduler(db, definitions, log);
  const state = () =>
    db
      .select()
      .from(job)
      .all()
      .find((j) => j.key === 'test');
  return { db, create, state };
}

test('a run missed while the app was stopped happens once at the next start', async () => {
  const run = vi.fn();
  const { db, create, state } = await setUp(run);
  db.insert(job)
    .values({ key: 'test', nextRunAt: new Date(Date.now() - 50 * HOUR) })
    .run();

  for (let restart = 0; restart < 3; restart++) {
    const scheduler = create();
    scheduler.start();
    await scheduler.tick();
    await scheduler.stop();
  }
  expect(run).toHaveBeenCalledTimes(1);
  expect(state()?.nextRunAt.getTime()).toBeGreaterThan(Date.now());
});

test('two schedulers on one database never run the same job twice', async () => {
  const run = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  const { db, create } = await setUp(run);
  db.insert(job)
    .values({ key: 'test', nextRunAt: new Date(0) })
    .run();
  await Promise.all([create().tick(), create().tick()]);
  expect(run).toHaveBeenCalledTimes(1);
});

test('a failed job is recorded and tried again within the hour', async () => {
  const run = vi.fn().mockRejectedValueOnce(new Error('disk full'));
  const { db, create, state } = await setUp(run);
  db.insert(job)
    .values({ key: 'test', nextRunAt: new Date(0) })
    .run();
  const now = new Date();
  await create().tick(now);
  expect(state()).toMatchObject({ lastError: 'disk full' });
  await create().tick(new Date(now.getTime() + 59 * 60 * 1000));
  expect(run).toHaveBeenCalledTimes(1);
  await create().tick(new Date(now.getTime() + HOUR));
  expect(run).toHaveBeenCalledTimes(2);
  expect(state()?.lastError).toBeNull();
});
