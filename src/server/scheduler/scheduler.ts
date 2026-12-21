import { and, eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/client.ts';
import { job } from '../db/schema.ts';

export const BACKUP_JOB = 'backup';

const TICK_MS = 30_000;
const RETRY_MS = 60 * 60 * 1000;

export interface JobDefinition {
  key: string;
  /** When to run next, given the current time. */
  next: (now: Date) => Date;
  run: () => Promise<void> | void;
}

/** The next time the clock on the wall shows `time`, whatever daylight saving does in between. */
export function nextDailyRun(time: string, timeZone: string, now: Date): Date {
  const current = Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(
    timeZone,
  );
  const at = (date: Temporal.PlainDate) =>
    date.toZonedDateTime({ timeZone, plainTime: Temporal.PlainTime.from(time) });
  let next = at(current.toPlainDate());
  if (Temporal.ZonedDateTime.compare(next, current) <= 0) {
    next = at(current.toPlainDate().add({ days: 1 }));
  }
  return new Date(next.epochMilliseconds);
}

export interface Scheduler {
  /** Runs everything that is due. Exposed so tests do not have to wait for the clock. */
  tick: (now?: Date) => Promise<void>;
  start: () => void;
  stop: () => Promise<void>;
}

export function createScheduler(
  db: Db,
  definitions: JobDefinition[],
  log: FastifyBaseLogger,
): Scheduler {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;

  /** Keeps a stored time that is still sensible, so a run missed while stopped is caught up. */
  function register(now: Date): void {
    for (const { key, next } of definitions) {
      const nextRunAt = next(now);
      const existing = db.select().from(job).where(eq(job.key, key)).get();
      if (!existing) db.insert(job).values({ key, nextRunAt }).run();
      else if (existing.nextRunAt > nextRunAt) {
        db.update(job).set({ nextRunAt }).where(eq(job.key, key)).run();
      }
    }
  }

  async function runDue(now: Date): Promise<void> {
    for (const { key, next, run } of definitions) {
      const due = db.select().from(job).where(eq(job.key, key)).get();
      if (!due || due.nextRunAt > now) continue;
      // Moving the time first claims the run: a crash half way cannot make it repeat.
      const claimed = db
        .update(job)
        .set({ nextRunAt: next(now), lastRunAt: now, lastError: null })
        .where(and(eq(job.key, key), eq(job.nextRunAt, due.nextRunAt)))
        .run();
      if (claimed.changes === 0) continue;
      try {
        await run();
        log.info({ job: key }, 'Scheduled work finished');
      } catch (error) {
        log.error({ job: key, err: error }, 'Scheduled work failed and will be tried again');
        const retryAt = new Date(Math.min(now.getTime() + RETRY_MS, next(now).getTime()));
        db.update(job)
          .set({ nextRunAt: retryAt, lastError: (error as Error).message })
          .where(eq(job.key, key))
          .run();
      }
    }
  }

  function tick(now = new Date()): Promise<void> {
    running ??= runDue(now).finally(() => {
      running = undefined;
    });
    return running;
  }

  return {
    tick,
    start() {
      register(new Date());
      const safeTick = () =>
        void tick().catch((error) => log.error({ err: error }, 'The scheduler failed'));
      timer = setInterval(safeTick, TICK_MS);
      safeTick();
    },
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
