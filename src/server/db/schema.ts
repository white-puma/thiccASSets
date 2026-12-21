import { randomUUIDv7 } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { Role } from '../../shared/access.ts';
import type { DateFormat, HouseholdSettings, Theme, TimeFormat } from '../../shared/schemas.ts';

// UUIDv7 values sort by creation time, which keeps indexes compact and paging simple.
const primaryId = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => randomUUIDv7());
const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const createdAt = () =>
  timestamp('created_at')
    .notNull()
    .$defaultFn(() => new Date());
const updatedAt = () =>
  timestamp('updated_at')
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date());

// Accounts and sessions. Better Auth reads and writes these four tables. ------

export const user = sqliteTable('user', {
  id: primaryId(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  isSystemAdmin: integer('is_system_admin', { mode: 'boolean' }).notNull().default(false),
  disabledAt: timestamp('disabled_at'),
  theme: text('theme').$type<Theme>().notNull().default('system'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = sqliteTable(
  'session',
  {
    id: primaryId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('session_user_idx').on(t.userId)],
);

export const account = sqliteTable(
  'account',
  {
    id: primaryId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    password: text('password'),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('account_user_idx').on(t.userId),
    uniqueIndex('account_provider_idx').on(t.providerId, t.accountId),
  ],
);

export const verification = sqliteTable(
  'verification',
  {
    id: primaryId(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

/** One-time links that let somebody choose a new password. Only the token's hash is kept. */
export const passwordReset = sqliteTable(
  'password_reset',
  {
    id: primaryId(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('password_reset_user_idx').on(t.userId)],
);

// Households. Every household-owned table carries household_id. ---------------

export const household = sqliteTable('household', {
  id: primaryId(),
  name: text('name').notNull(),
  currency: text('currency').notNull(),
  timeZone: text('time_zone').notNull(),
  dateFormat: text('date_format').$type<DateFormat>().notNull(),
  timeFormat: text('time_format').$type<TimeFormat>().notNull(),
  measurementSystem: text('measurement_system')
    .$type<HouseholdSettings['measurementSystem']>()
    .notNull(),
  version: integer('version').notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const membership = sqliteTable(
  'membership',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').$type<Role>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('membership_household_user_idx').on(t.householdId, t.userId),
    index('membership_user_idx').on(t.userId),
    check(
      'membership_role_check',
      sql`${t.role} in ('household_admin', 'member', 'read_only', 'guest')`,
    ),
  ],
);

/**
 * Anyone who can own, borrow or be assigned something, with or without an account.
 * When somebody leaves the household, their person record stays so history still makes sense.
 */
export const person = sqliteTable(
  'person',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    relationship: text('relationship').notNull().default(''),
    contact: text('contact').notNull().default(''),
    notes: text('notes').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('person_household_idx').on(t.householdId, t.name),
    uniqueIndex('person_household_user_idx').on(t.householdId, t.userId),
  ],
);

export const invitation = sqliteTable(
  'invitation',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    role: text('role').$type<Role>().notNull(),
    note: text('note').notNull().default(''),
    personId: text('person_id').references(() => person.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('invitation_household_idx').on(t.householdId)],
);

/**
 * What happened, who did it and when. Names are copied in, so an entry still reads correctly
 * after the person or record is gone. System-wide entries have no household.
 */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: primaryId(),
    householdId: text('household_id').references(() => household.id, { onDelete: 'cascade' }),
    actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    targetName: text('target_name'),
    detail: text('detail', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_household_idx').on(t.householdId, t.id)],
);

/** Recurring background work. The next run time lives here, so a restart loses nothing. */
export const job = sqliteTable('job', {
  key: text('key').primaryKey(),
  nextRunAt: timestamp('next_run_at').notNull(),
  lastRunAt: timestamp('last_run_at'),
  lastError: text('last_error'),
});
