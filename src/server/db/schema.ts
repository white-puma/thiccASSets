import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type { Role } from '../../shared/access.ts';
import type {
  AssetFilters,
  Condition,
  DateFormat,
  Depreciation,
  FieldType,
  FileKind,
  HouseholdSettings,
  LinkKind,
  LocationType,
  PolicyInput,
  Theme,
  TimeFormat,
  Tracking,
} from '../../shared/schemas.ts';
import { newId } from './id.ts';

const primaryId = () => text('id').primaryKey().$defaultFn(newId);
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
  /** Numbers are never used twice, even after an asset is deleted for good. */
  nextAssetNumber: integer('next_asset_number').notNull().default(1),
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
    /** The only account that may read this line. It is about something private. */
    privateTo: text('private_to').references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_log_household_idx').on(t.householdId, t.id),
    index('audit_log_target_idx').on(t.householdId, t.targetId, t.id),
  ],
);

/** What server administrators choose in the interface. What is not here has its usual value. */
export const serverSetting = sqliteTable('server_setting', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
});

// Locations and assets -------------------------------------------------------

/** One tree for everything from a property down to a box on a shelf, as deep as people like. */
export const location = sqliteTable(
  'location',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => location.id),
    type: text('type').$type<LocationType>().notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('location_household_idx').on(t.householdId),
    index('location_parent_idx').on(t.parentId),
  ],
);

/** A category, or a subcategory when it has a parent. There are only these two levels. */
export const category = sqliteTable(
  'category',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => category.id),
    name: text('name').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('category_household_idx').on(t.householdId),
    index('category_parent_idx').on(t.parentId),
  ],
);

/** Every household has at least one. The first is what a new asset gets. */
export const status = sqliteTable(
  'status',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Sold, donated, thrown away: the household no longer has it. */
    isGone: integer('is_gone', { mode: 'boolean' }).notNull().default(false),
    position: integer('position').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('status_household_idx').on(t.householdId, t.position)],
);

export const asset = sqliteTable(
  'asset',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    assetTag: text('asset_tag').notNull().default(''),
    categoryId: text('category_id').references(() => category.id),
    statusId: text('status_id')
      .notNull()
      .references(() => status.id),
    condition: text('condition').$type<Condition>(),
    manufacturer: text('manufacturer').notNull().default(''),
    brand: text('brand').notNull().default(''),
    model: text('model').notNull().default(''),
    serialNumber: text('serial_number').notNull().default(''),
    barcode: text('barcode').notNull().default(''),
    tracking: text('tracking').$type<Tracking>().notNull().default('single'),
    unit: text('unit').notNull().default(''),
    minQuantity: integer('min_quantity'),
    ownerId: text('owner_id').references(() => person.id, { onDelete: 'set null' }),
    /** Where one item belongs. Where it is now is in `stock`, and the two can differ. */
    homeLocationId: text('home_location_id').references(() => location.id),
    // Money is stored in the currency's smallest unit, such as cents.
    currency: text('currency').notNull(),
    purchaseDate: text('purchase_date'),
    purchasePrice: integer('purchase_price'),
    retailer: text('retailer').notNull().default(''),
    currentValue: integer('current_value'),
    replacementValue: integer('replacement_value'),
    /** What it is worth follows from this and the price, unless `currentValue` says otherwise. */
    depreciation: text('depreciation', { mode: 'json' }).$type<Depreciation>(),
    warrantyUntil: text('warranty_until'),
    disposedOn: text('disposed_on'),
    disposalValue: integer('disposal_value'),
    notes: text('notes').notNull().default(''),
    /** The asset's own words without capitals or accents, written with every change. */
    searchText: text('search_text').notNull(),
    archivedAt: timestamp('archived_at'),
    /** Set while the asset is in the trash. */
    deletedAt: timestamp('deleted_at'),
    /** The account that added it, and the only one that may make it private. */
    addedBy: text('added_by').references(() => user.id, { onDelete: 'set null' }),
    /**
     * The only account that may know about it. `services/visibility.ts` sees to that. It goes with
     * the account, because without it everybody would see it.
     */
    privateTo: text('private_to').references(() => user.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('asset_number_idx').on(t.householdId, t.number),
    uniqueIndex('asset_tag_idx').on(t.householdId, t.assetTag).where(sql`${t.assetTag} <> ''`),
    index('asset_category_idx').on(t.categoryId),
    index('asset_status_idx').on(t.statusId),
    index('asset_owner_idx').on(t.ownerId),
    index('asset_home_idx').on(t.homeLocationId),
    index('asset_deleted_idx').on(t.deletedAt),
    index('asset_private_idx').on(t.privateTo).where(sql`${t.privateTo} is not null`),
    check('asset_tracking_check', sql`${t.tracking} in ('single', 'quantity')`),
  ],
);

/**
 * Where an asset is, and how many of it are there. One item has exactly one row. A quantity can
 * be spread over several, and a row with nothing left still says where it is kept.
 */
export const stock = sqliteTable(
  'stock',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    /** Empty when nobody has said where it is. */
    locationId: text('location_id').references(() => location.id),
    quantity: integer('quantity').notNull(),
    /** The exact position, such as "behind the paint". */
    spot: text('spot').notNull().default(''),
  },
  (t) => [
    uniqueIndex('stock_asset_location_idx').on(t.assetId, t.locationId),
    index('stock_location_idx').on(t.locationId),
    check('stock_quantity_check', sql`${t.quantity} >= 0`),
  ],
);

/** People who own an asset together with its main owner. */
export const coOwner = sqliteTable(
  'co_owner',
  {
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.assetId, t.personId] }),
    index('co_owner_person_idx').on(t.personId),
  ],
);

export const tag = sqliteTable(
  'tag',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('tag_name_idx').on(t.householdId, sql`lower(${t.name})`)],
);

export const tagging = sqliteTable(
  'tagging',
  {
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tag.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.assetId, t.tagId] }), index('tagging_tag_idx').on(t.tagId)],
);

/** A detail that a household keeps about its assets, besides the ones every asset has. */
export const customField = sqliteTable(
  'custom_field',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type').$type<FieldType>().notNull(),
    unit: text('unit').notNull().default(''),
    choices: text('choices', { mode: 'json' }).$type<{ id: string; name: string }[]>().notNull(),
    /** For every asset. Otherwise `field_category` says for which ones. */
    everywhere: integer('everywhere', { mode: 'boolean' }).notNull(),
    position: integer('position').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('custom_field_household_idx').on(t.householdId, t.position)],
);

export const fieldCategory = sqliteTable(
  'field_category',
  {
    fieldId: text('field_id')
      .notNull()
      .references(() => customField.id, { onDelete: 'cascade' }),
    categoryId: text('category_id')
      .notNull()
      .references(() => category.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.fieldId, t.categoryId] }),
    index('field_category_category_idx').on(t.categoryId),
  ],
);

/** What an asset has in a custom field. The form of each type is in `shared/fields.ts`. */
export const fieldValue = sqliteTable(
  'field_value',
  {
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    fieldId: text('field_id')
      .notNull()
      .references(() => customField.id, { onDelete: 'cascade' }),
    value: text('value').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.assetId, t.fieldId] }),
    index('field_value_field_idx').on(t.fieldId, t.value),
  ],
);

/** What a new asset can start with. */
export const template = sqliteTable(
  'template',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Read with `templateInputSchema`. It can mention things that were deleted since. */
    content: text('content', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('template_household_idx').on(t.householdId)],
);

/** What somebody said an asset was worth on a day. The latest is also in `asset.current_value`. */
export const valuation = sqliteTable(
  'valuation',
  {
    id: primaryId(),
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    amount: integer('amount').notNull(),
    note: text('note').notNull().default(''),
  },
  (t) => [uniqueIndex('valuation_asset_day_idx').on(t.assetId, t.day)],
);

/** Something that goes with an asset: `other_id` is, for example, a part of `asset_id`. */
export const assetLink = sqliteTable(
  'asset_link',
  {
    id: primaryId(),
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    otherId: text('other_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<LinkKind>().notNull(),
  },
  (t) => [
    uniqueIndex('asset_link_pair_idx').on(t.assetId, t.otherId),
    index('asset_link_other_idx').on(t.otherId),
    check('asset_link_self_check', sql`${t.assetId} <> ${t.otherId}`),
  ],
);

/** Two assets that look the same, but somebody said that they are not. The lower ID goes first. */
export const notCopy = sqliteTable(
  'not_copy',
  {
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    otherId: text('other_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.assetId, t.otherId] }),
    index('not_copy_other_idx').on(t.otherId),
  ],
);

export const policy = sqliteTable(
  'policy',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    insurer: text('insurer').notNull().default(''),
    number: text('number').notNull().default(''),
    contact: text('contact').notNull().default(''),
    covers: text('covers').$type<PolicyInput['covers']>().notNull(),
    /** Only with `location`. Covers nothing once that location is gone. */
    locationId: text('location_id').references(() => location.id, { onDelete: 'set null' }),
    currency: text('currency').notNull(),
    sumInsured: integer('sum_insured'),
    excess: integer('excess'),
    premium: integer('premium'),
    renewsOn: text('renews_on'),
    notes: text('notes').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('policy_household_idx').on(t.householdId),
    index('policy_location_idx').on(t.locationId),
  ],
);

/** What a policy covers if it only covers chosen assets. */
export const insuredAsset = sqliteTable(
  'insured_asset',
  {
    policyId: text('policy_id')
      .notNull()
      .references(() => policy.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.policyId, t.assetId] }),
    index('insured_asset_asset_idx').on(t.assetId),
  ],
);

/** A photo or document of an asset. The files are in the folder `files/<id>`. */
export const assetFile = sqliteTable(
  'asset_file',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => asset.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<FileKind>().notNull(),
    name: text('name').notNull(),
    /** Worked out from the content, never from the name. */
    mediaType: text('media_type').notNull(),
    /** Everything it takes up on the disk, with its smaller pictures. */
    sizeBytes: integer('size_bytes').notNull(),
    isPicture: integer('is_picture', { mode: 'boolean' }).notNull(),
    /** Photos are shown from low to high. The first one stands for the asset. */
    position: integer('position').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('asset_file_asset_idx').on(t.assetId, t.kind, t.position),
    index('asset_file_household_idx').on(t.householdId),
  ],
);

/** Recurring background work. The next run time lives here, so a restart loses nothing. */
/** What a guest may see: one asset, or a location with everything in it. */
export const share = sqliteTable(
  'share',
  {
    id: primaryId(),
    /** The guest's place in the household. When that ends, so does this. */
    membershipId: text('membership_id')
      .notNull()
      .references(() => membership.id, { onDelete: 'cascade' }),
    assetId: text('asset_id').references(() => asset.id, { onDelete: 'cascade' }),
    locationId: text('location_id').references(() => location.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('share_asset_idx').on(t.membershipId, t.assetId),
    uniqueIndex('share_location_idx').on(t.membershipId, t.locationId),
    index('share_by_asset_idx').on(t.assetId),
    index('share_by_location_idx').on(t.locationId),
    check('share_target_check', sql`(${t.assetId} is null) <> (${t.locationId} is null)`),
  ],
);

/** A search with its filters, kept under a name. */
export const savedView = sqliteTable(
  'saved_view',
  {
    id: primaryId(),
    householdId: text('household_id')
      .notNull()
      .references(() => household.id, { onDelete: 'cascade' }),
    /** Who saved it. It goes with the account. */
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    filters: text('filters', { mode: 'json' }).$type<AssetFilters>().notNull(),
    /** Whether the others in the household see it too. */
    shared: integer('shared', { mode: 'boolean' }).notNull().default(false),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('saved_view_household_idx').on(t.householdId)],
);

export const job = sqliteTable('job', {
  key: text('key').primaryKey(),
  nextRunAt: timestamp('next_run_at').notNull(),
  lastRunAt: timestamp('last_run_at'),
  lastError: text('last_error'),
});
