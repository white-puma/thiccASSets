import { z } from 'zod';
import { ROLES } from './access.ts';
import { MAX_IMPORT_ROWS, SHEET_COLUMNS } from './spreadsheet.ts';

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export const MEASUREMENT_SYSTEMS = ['metric', 'imperial'] as const;
export const DATE_FORMATS = ['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd', 'd MMM yyyy'] as const;
export const TIME_FORMATS = ['12h', '24h'] as const;
export const THEMES = ['system', 'light', 'dark'] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];
export type TimeFormat = (typeof TIME_FORMATS)[number];
export type Theme = (typeof THEMES)[number];

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(120);
const isoDate = z.iso.datetime();
export const roleSchema = z.enum(ROLES);
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const passwordSchema = z.string().min(PASSWORD_MIN).max(PASSWORD_MAX);

// Household settings ---------------------------------------------------------

export const householdSettingsSchema = z.object({
  name,
  currency: z.string().regex(/^[A-Z]{3}$/),
  timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone'),
  dateFormat: z.enum(DATE_FORMATS),
  timeFormat: z.enum(TIME_FORMATS),
  measurementSystem: z.enum(MEASUREMENT_SYSTEMS),
});
export type HouseholdSettings = z.infer<typeof householdSettingsSchema>;

export const householdSchema = householdSettingsSchema.extend({
  id,
  version: z.number().int(),
  createdAt: isoDate,
});
export type Household = z.infer<typeof householdSchema>;

export const versionSchema = z.number().int().positive();
export const updateHouseholdSchema = householdSettingsSchema.extend({ version: versionSchema });

// Setup and accounts ---------------------------------------------------------

export const newAccountSchema = z.object({ name, email: emailSchema, password: passwordSchema });
export type NewAccount = z.infer<typeof newAccountSchema>;

export const setupSchema = z.object({
  account: newAccountSchema,
  household: householdSettingsSchema,
});
export type SetupInput = z.infer<typeof setupSchema>;

export const statusSchema = z.object({
  setupComplete: z.boolean(),
  version: z.string(),
  /** Changes every time the application starts, so the interface can tell a restart finished. */
  instanceId: z.string(),
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX),
});

export const meSchema = z.object({
  id,
  name: z.string(),
  email: z.string(),
  isSystemAdmin: z.boolean(),
  theme: z.enum(THEMES),
  canCreateHouseholds: z.boolean(),
  memberships: z.array(z.object({ household: householdSchema, role: roleSchema })),
});
export type Me = z.infer<typeof meSchema>;

export const updateMeSchema = z.object({ name: name.optional(), theme: z.enum(THEMES).optional() });
export const changeEmailSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX),
});
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX),
  newPassword: passwordSchema,
});

/** For what cannot be undone. */
export const confirmPasswordSchema = z.object({
  password: z.string().min(1).max(PASSWORD_MAX),
});

export const accountDeletionSchema = z.object({
  /** Nobody else belongs to these, so they are deleted with everything in them. */
  households: z.array(z.object({ id, name: z.string() })),
  /** The names of households that need another administrator first. */
  onlyAdminOf: z.array(z.string()),
  /** The server needs another administrator first. */
  lastSystemAdmin: z.boolean(),
});
export type AccountDeletion = z.infer<typeof accountDeletionSchema>;

export const deleteAccountSchema = confirmPasswordSchema.extend({
  /** The households that go with it, to be sure that whoever confirms this knows about them. */
  householdIds: z.array(id).max(1000),
});

export const sessionSchema = z.object({
  id,
  current: z.boolean(),
  userAgent: z.string().nullable(),
  createdAt: isoDate,
  lastSeenAt: isoDate,
  expiresAt: isoDate,
});
export type SessionInfo = z.infer<typeof sessionSchema>;

// Members, invitations and people --------------------------------------------

export const memberSchema = z.object({
  id,
  userId: id,
  name: z.string(),
  email: z.string(),
  role: roleSchema,
  joinedAt: isoDate,
});
export type Member = z.infer<typeof memberSchema>;

/** How many assets nobody but one account can see. That is all that anybody else learns of them. */
export const privateCountSchema = z.object({
  userId: id,
  name: z.string(),
  /** Whether they still belong to the household. */
  isMember: z.boolean(),
  assets: z.number().int(),
});
export type PrivateCount = z.infer<typeof privateCountSchema>;

export const createInvitationSchema = z.object({
  role: roleSchema,
  /** Shown to administrators so they remember who the link was for. */
  note: z.string().trim().max(120).default(''),
  /** Links the new account to someone already in the household's list of people. */
  personId: id.nullable().default(null),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

export const invitationSchema = z.object({
  id,
  role: roleSchema,
  note: z.string(),
  personId: id.nullable(),
  createdAt: isoDate,
  expiresAt: isoDate,
});
export type Invitation = z.infer<typeof invitationSchema>;

export const createdInvitationSchema = invitationSchema.extend({ token: z.string() });

export const invitationPreviewSchema = z.object({
  householdName: z.string(),
  role: roleSchema,
  invitedBy: z.string(),
  expiresAt: isoDate,
});

export const personInputSchema = z.object({
  name,
  relationship: z.string().trim().max(80).default(''),
  contact: z.string().trim().max(200).default(''),
  notes: z.string().trim().max(2000).default(''),
});
export type PersonInput = z.infer<typeof personInputSchema>;
export const updatePersonSchema = personInputSchema.extend({ version: versionSchema });

export const personSchema = z.object({
  id,
  name: z.string(),
  relationship: z.string(),
  contact: z.string(),
  notes: z.string(),
  hasAccount: z.boolean(),
  version: z.number().int(),
});
export type Person = z.infer<typeof personSchema>;

// Audit log ------------------------------------------------------------------

export const auditEntrySchema = z.object({
  id,
  action: z.string(),
  actorName: z.string(),
  targetType: z.string().nullable(),
  targetName: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()),
  createdAt: isoDate,
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const pageQuerySchema = z.object({
  before: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const auditPageSchema = z.object({
  entries: z.array(auditEntrySchema),
  nextBefore: z.string().nullable(),
});

// Locations ------------------------------------------------------------------

export const LOCATION_TYPES = [
  'property',
  'building',
  'floor',
  'room',
  'area',
  'furniture',
  'shelf',
  'container',
  'vehicle',
  'other',
] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export const locationInputSchema = z.object({
  name,
  type: z.enum(LOCATION_TYPES).default('other'),
  parentId: id.nullable().default(null),
  description: z.string().trim().max(2000).default(''),
});
export type LocationInput = z.infer<typeof locationInputSchema>;
export const updateLocationSchema = locationInputSchema.extend({ version: versionSchema });

export const locationSchema = z.object({
  id,
  parentId: id.nullable(),
  type: z.enum(LOCATION_TYPES),
  name: z.string(),
  description: z.string(),
  /** Assets kept exactly here, without those in locations inside it. */
  assetCount: z.number().int(),
  version: z.number().int(),
});
export type Location = z.infer<typeof locationSchema>;

// Categories, statuses and tags ----------------------------------------------

export const categoryInputSchema = z.object({ name, parentId: id.nullable().default(null) });
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export const updateCategorySchema = categoryInputSchema.extend({ version: versionSchema });
export const categorySchema = z.object({
  id,
  parentId: id.nullable(),
  name: z.string(),
  assetCount: z.number().int(),
  version: z.number().int(),
});
export type Category = z.infer<typeof categorySchema>;

export const statusInputSchema = z.object({ name, isGone: z.boolean().default(false) });
export type StatusInput = z.infer<typeof statusInputSchema>;
export const updateStatusSchema = statusInputSchema.extend({ version: versionSchema });
export const assetStatusSchema = z.object({
  id,
  name: z.string(),
  isGone: z.boolean(),
  assetCount: z.number().int(),
  version: z.number().int(),
});
export type AssetStatus = z.infer<typeof assetStatusSchema>;

export const tagSchema = z.object({ id, name: z.string(), assetCount: z.number().int() });
export type Tag = z.infer<typeof tagSchema>;

/** The new order of a list, by ID. Whatever is left out comes after it. */
export const orderSchema = z.object({ ids: z.array(id).min(1).max(200) });

// Custom fields ---------------------------------------------------------------

export const FIELD_TYPES = ['text', 'number', 'date', 'yesNo', 'choice', 'link'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

const fieldBase = z.object({
  name,
  /** Shown after a number, such as "W" or "cm". */
  unit: z.string().trim().max(20).default(''),
  /** What a choice offers. With its ID, a choice can get another name and keep its assets. */
  choices: z
    .array(z.object({ id: id.nullable().default(null), name }))
    .max(100)
    .default([]),
  /** The categories whose assets have this field, with their subcategories. Null for all. */
  categoryIds: z.array(id).max(200).nullable().default(null),
});
export const createFieldSchema = fieldBase.extend({ type: z.enum(FIELD_TYPES) });
export type CreateField = z.infer<typeof createFieldSchema>;
/** The type stays, because what assets already have would not fit another one. */
export const updateFieldSchema = fieldBase.extend({ version: versionSchema });
export type UpdateField = z.infer<typeof updateFieldSchema>;
export const customFieldSchema = z.object({
  id,
  name: z.string(),
  type: z.enum(FIELD_TYPES),
  unit: z.string(),
  choices: z.array(z.object({ id, name: z.string() })),
  categoryIds: z.array(id).nullable(),
  assetCount: z.number().int(),
  version: z.number().int(),
});
export type CustomField = z.infer<typeof customFieldSchema>;

// Photos and documents --------------------------------------------------------

/** A photo is shown as a picture. The others are papers, which can be photographed as well. */
export const FILE_KINDS = [
  'photo',
  'receipt',
  'warranty',
  'manual',
  'service',
  'certificate',
  'other',
] as const;
export type FileKind = (typeof FILE_KINDS)[number];

const fileName = z.string().trim().min(1).max(200);
export const uploadQuerySchema = z.object({ kind: z.enum(FILE_KINDS), name: fileName });
export const updateFileSchema = z.object({ kind: z.enum(FILE_KINDS), name: fileName });
export const assetFileSchema = z.object({
  id,
  kind: z.enum(FILE_KINDS),
  name: z.string(),
  mediaType: z.string(),
  sizeBytes: z.number().int(),
  /** Whether there are smaller pictures of it to show. */
  isPicture: z.boolean(),
  createdAt: isoDate,
});
export type AssetFile = z.infer<typeof assetFileSchema>;

/** A small square for lists, one that fills a screen, or the whole file. */
export const FILE_SIZES = ['thumb', 'view', 'full'] as const;
export type FileSize = (typeof FILE_SIZES)[number];

// Assets ---------------------------------------------------------------------

export const CONDITIONS = ['new', 'good', 'fair', 'poor', 'broken'] as const;
export type Condition = (typeof CONDITIONS)[number];
export const TRACKING = ['single', 'quantity'] as const;
export type Tracking = (typeof TRACKING)[number];

const line = z.string().trim().max(120).default('');
const longText = z.string().trim().max(10_000).default('');
const day = z.iso.date().nullable().default(null);
/** In the currency's smallest unit, such as cents, so that sums are exact. */
const cents = z.number().int().min(0).max(1_000_000_000_000);
const money = cents.nullable().default(null);
const amount = z.number().int().min(0).max(1_000_000_000);

export const stockSchema = z.object({
  /** Empty when nobody has said where it is. */
  locationId: id.nullable().default(null),
  quantity: amount.default(1),
  /** The exact position, such as "behind the paint". */
  spot: line,
});
export type Stock = z.infer<typeof stockSchema>;

/** How something loses value: the same amount every year, or the same share of what is left. */
export const depreciationSchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('straight'),
    /** How long it takes until only `residual` is left. */
    years: z.number().int().min(1).max(100),
    residual: cents.default(0),
  }),
  z.object({
    method: z.literal('declining'),
    /** Percent a year. */
    rate: z.number().min(0.1).max(99),
    residual: cents.default(0),
  }),
]);
export type Depreciation = z.infer<typeof depreciationSchema>;

export const assetInputSchema = z.object({
  name,
  description: longText,
  /** The number on a sticker, for people who use them. No two assets can share one. */
  assetTag: z.string().trim().max(60).default(''),
  categoryId: id.nullable().default(null),
  /** Leave it out for the household's first status. */
  statusId: id.nullable().default(null),
  condition: z.enum(CONDITIONS).nullable().default(null),
  manufacturer: line,
  brand: line,
  model: line,
  serialNumber: line,
  barcode: line,
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  tracking: z.enum(TRACKING).default('single'),
  unit: z.string().trim().max(20).default(''),
  minQuantity: amount.nullable().default(null),
  ownerId: id.nullable().default(null),
  coOwnerIds: z.array(id).max(20).default([]),
  /** Where one item belongs, which can differ from where it is now. */
  homeLocationId: id.nullable().default(null),
  /** Leave it out for the household's currency. */
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable()
    .default(null),
  purchaseDate: day,
  purchasePrice: money,
  retailer: line,
  currentValue: money,
  replacementValue: money,
  /** Works out what it is worth while nobody has said so. Needs a price and a date. */
  depreciation: depreciationSchema.nullable().default(null),
  warrantyUntil: day,
  disposedOn: day,
  disposalValue: money,
  notes: longText,
  /**
   * The household's own fields, by ID. Always text: "12.5", "2026-12-24", "true", or the ID of a
   * choice. An empty text and a field left out both mean that there is nothing.
   */
  fields: z.record(id, z.string().max(1000)).default({}),
});
export type AssetInput = z.infer<typeof assetInputSchema>;

/** A new asset also says where it is. Afterwards, moving it is a separate step. */
export const createAssetSchema = assetInputSchema.extend({
  stock: stockSchema.default({ locationId: null, quantity: 1, spot: '' }),
  /** Only whoever adds it will see it, not even the household's administrators. */
  isPrivate: z.boolean().default(false),
});
export type CreateAsset = z.infer<typeof createAssetSchema>;
export const updateAssetSchema = assetInputSchema.extend({ version: versionSchema });

export const valuationInputSchema = z.object({
  day: z.iso.date(),
  amount: cents,
  note: line,
});
export type ValuationInput = z.infer<typeof valuationInputSchema>;
export const valuationSchema = z.object({
  id,
  day: z.string(),
  amount: z.number().int(),
  note: z.string(),
});
export type Valuation = z.infer<typeof valuationSchema>;

export const assetSummarySchema = z.object({
  id,
  number: z.number().int(),
  name: z.string(),
  assetTag: z.string(),
  brand: z.string(),
  model: z.string(),
  categoryId: id.nullable(),
  statusId: id,
  ownerId: id.nullable(),
  tracking: z.enum(TRACKING),
  unit: z.string(),
  minQuantity: z.number().int().nullable(),
  homeLocationId: id.nullable(),
  stock: z.array(stockSchema),
  /** The photo that stands for the asset in lists. */
  photoId: id.nullable(),
  archived: z.boolean(),
  /** Nobody else sees it. */
  isPrivate: z.boolean(),
  deletedAt: isoDate.nullable(),
  version: z.number().int(),
});
export type AssetSummary = z.infer<typeof assetSummarySchema>;

export const assetSchema = assetSummarySchema.extend({
  description: z.string(),
  condition: z.enum(CONDITIONS).nullable(),
  manufacturer: z.string(),
  serialNumber: z.string(),
  barcode: z.string(),
  tags: z.array(z.string()),
  coOwnerIds: z.array(id),
  currency: z.string(),
  purchaseDate: z.string().nullable(),
  purchasePrice: z.number().int().nullable(),
  retailer: z.string(),
  /** What somebody last said it is worth. */
  currentValue: z.number().int().nullable(),
  /** What people said it was worth, the latest day first. */
  valuations: z.array(valuationSchema),
  replacementValue: z.number().int().nullable(),
  depreciation: depreciationSchema.nullable(),
  warrantyUntil: z.string().nullable(),
  disposedOn: z.string().nullable(),
  disposalValue: z.number().int().nullable(),
  notes: z.string(),
  fields: z.record(z.string(), z.string()),
  /** Photos first, in the order they are shown. */
  files: z.array(assetFileSchema),
  /** Whether whoever is asking added it, and so may make it private. */
  isYours: z.boolean(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type Asset = z.infer<typeof assetSchema>;

/** How long the trash keeps an asset before it is deleted for good. */
export const TRASH_DAYS = 30;

/** Which assets to list: the ones at home, the ones put aside, or one of the special groups. */
export const ASSET_VIEWS = ['current', 'gone', 'archived', 'trash'] as const;
export type AssetView = (typeof ASSET_VIEWS)[number];
export const ASSET_SORTS = ['name', 'newest', 'updated', 'value', 'number'] as const;
export type AssetSort = (typeof ASSET_SORTS)[number];

/** Stands for "has none" in the location, category and owner filters. */
export const NONE = 'none';

/** What the list of assets can be narrowed down to. Also what a saved view remembers. */
export const assetFiltersSchema = z
  .object({
    q: z.string().trim().max(200),
    view: z.enum(ASSET_VIEWS),
    locationId: z.string().max(64),
    /** Also what is in locations inside the chosen one. Yes, unless it says no. */
    inside: z.boolean(),
    categoryId: z.string().max(64),
    statusId: id,
    ownerId: z.string().max(64),
    tag: z.string().max(40),
    /** One of the household's own fields, for the three below. */
    fieldId: id,
    /** Part of a text or link, `true` or `false`, the ID of a choice, or `none` for an empty one. */
    fieldIs: z.string().trim().max(200),
    /** For numbers and dates, which can also be open at one end. */
    fieldFrom: z.string().trim().max(20),
    fieldTo: z.string().trim().max(20),
    /** Only quantities at or below their minimum. */
    low: z.boolean(),
    /** Only what nobody else sees. */
    isPrivate: z.boolean(),
    /** Only what an insurance policy covers. */
    policyId: id,
    /** One of these, or `field:` with the ID of one of the household's own fields. */
    sort: z.union([z.enum(ASSET_SORTS), z.templateLiteral(['field:', id])]),
  })
  .partial();
export type AssetFilters = z.infer<typeof assetFiltersSchema>;

const yesNo = z.enum(['true', 'false']).transform((value) => value === 'true');
export const assetQuerySchema = assetFiltersSchema.extend({
  q: z.string().trim().max(200).default(''),
  view: z.enum(ASSET_VIEWS).default('current'),
  inside: yesNo.default(true),
  low: yesNo.default(false),
  isPrivate: yesNo.default(false),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type AssetQuery = z.infer<typeof assetQuerySchema>;
export const assetPageSchema = z.object({
  assets: z.array(assetSummarySchema),
  total: z.number().int(),
});
export const assetExportSchema = z.object({
  assets: z.array(assetSchema),
  total: z.number().int(),
});

export const moveAssetSchema = z.object({
  /** Where it is taken from. Only needed for a quantity kept in several locations. */
  from: id.nullable().optional(),
  to: id.nullable(),
  /** Leave it out to move everything. */
  quantity: amount.min(1).nullable().default(null),
  spot: line,
  /** False for a short stay elsewhere: the asset still belongs where it did. */
  makeHome: z.boolean().default(true),
  /** Also moves its parts, its accessories and what is in its kit, if they are in the same place. */
  together: z.boolean().default(false),
});
export type MoveAsset = z.infer<typeof moveAssetSchema>;

export const setStockSchema = z.object({
  stock: z.array(stockSchema).min(1).max(200),
  version: versionSchema,
});

export const bulkAssetsSchema = z.object({
  ids: z.array(id).min(1).max(1000),
  change: z.discriminatedUnion('action', [
    z.object({ action: z.literal('move'), to: id.nullable(), makeHome: z.boolean().default(true) }),
    z.object({ action: z.literal('status'), statusId: id }),
    z.object({ action: z.literal('category'), categoryId: id.nullable() }),
    z.object({ action: z.literal('owner'), ownerId: id.nullable() }),
    z.object({ action: z.literal('archive') }),
    z.object({ action: z.literal('unarchive') }),
    z.object({ action: z.literal('trash') }),
    z.object({ action: z.literal('restore') }),
    /** Adds assets to an insurance policy that covers only chosen ones, or takes them off it. */
    z.object({ action: z.literal('insure'), policyId: id, insured: z.boolean() }),
    /** Hides what somebody added themselves from everybody else, or shows it to the household. */
    z.object({ action: z.literal('privacy'), isPrivate: z.boolean() }),
  ]),
});
export type BulkChange = z.infer<typeof bulkAssetsSchema>['change'];

// Sharing with guests ---------------------------------------------------------

/** What a guest may see: one asset, or a location with everything in it. */
export const shareInputSchema = z
  .object({
    /** The guest, as a member of the household. */
    memberId: id,
    assetId: id.nullable().default(null),
    locationId: id.nullable().default(null),
  })
  .refine((share) => (share.assetId === null) !== (share.locationId === null), {
    error: 'Choose an asset or a location',
    path: ['assetId'],
  });
export type ShareInput = z.infer<typeof shareInputSchema>;
export const shareSchema = z.object({
  id,
  memberId: id,
  assetId: id.nullable(),
  locationId: id.nullable(),
  /** What the asset or location is called. */
  name: z.string(),
});
export type Share = z.infer<typeof shareSchema>;

/** Papers that help somebody use a thing. Receipts and the like stay in the household. */
export const GUEST_FILE_KINDS = ['photo', 'manual'] as const satisfies FileKind[];

export const sharedQuerySchema = z.object({
  q: z.string().trim().max(200).default(''),
  /** Only what is in this location, or in one inside it. */
  locationId: id.optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type SharedQuery = z.infer<typeof sharedQuerySchema>;

/** What a guest sees of an asset. No prices, serial numbers, owners, notes or history. */
export const sharedSummarySchema = z.object({
  id,
  name: z.string(),
  brand: z.string(),
  model: z.string(),
  category: z.string().nullable(),
  tracking: z.enum(TRACKING),
  unit: z.string(),
  /** Locations are named from the shared one inwards. Null for any that is not shared. */
  places: z.array(
    z.object({ location: z.string().nullable(), quantity: z.number().int(), spot: z.string() }),
  ),
  photoId: id.nullable(),
});
export type SharedSummary = z.infer<typeof sharedSummarySchema>;
export const sharedAssetSchema = sharedSummarySchema.extend({
  description: z.string(),
  condition: z.enum(CONDITIONS).nullable(),
  files: z.array(assetFileSchema),
});
export type SharedAsset = z.infer<typeof sharedAssetSchema>;
export const sharedPageSchema = z.object({
  assets: z.array(sharedSummarySchema),
  total: z.number().int(),
  /** The shared locations and everything inside them. The shared ones have no parent here. */
  locations: z.array(z.object({ id, parentId: id.nullable(), name: z.string() })),
});
export type SharedPage = z.infer<typeof sharedPageSchema>;

// Saved views -------------------------------------------------------------------

export const savedViewInputSchema = z.object({
  name,
  filters: assetFiltersSchema,
  /** Whether the others in the household see it too. */
  shared: z.boolean().default(false),
});
export type SavedViewInput = z.infer<typeof savedViewInputSchema>;
export const updateSavedViewSchema = savedViewInputSchema.extend({ version: versionSchema });
export const savedViewSchema = z.object({
  id,
  name: z.string(),
  filters: assetFiltersSchema,
  shared: z.boolean(),
  /** Who saved it. */
  by: z.string(),
  /** Whether whoever is asking may change or delete it. */
  editable: z.boolean(),
  version: z.number().int(),
});
export type SavedView = z.infer<typeof savedViewSchema>;

// Related assets ---------------------------------------------------------------

/** What the other asset is to the main one. */
export const LINK_KINDS = ['part', 'accessory', 'spare', 'consumable', 'kit'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const linkInputSchema = z.object({
  /** The other asset. */
  assetId: id,
  kind: z.enum(LINK_KINDS),
  /** Turns it around: the asset in the address is, for example, a part of the other one. */
  reverse: z.boolean().default(false),
});
export type LinkInput = z.infer<typeof linkInputSchema>;
export const assetLinkSchema = z.object({
  id,
  kind: z.enum(LINK_KINDS),
  /** The other one is the main one, and this asset is, for example, a part of it. */
  reverse: z.boolean(),
  asset: assetSummarySchema,
});
export type AssetLink = z.infer<typeof assetLinkSchema>;

/** Why assets look like the same thing added twice. */
export const COPY_REASONS = ['serialNumber', 'barcode', 'name'] as const;
export const copiesSchema = z.array(
  z.object({ reason: z.enum(COPY_REASONS), assets: z.array(assetSummarySchema) }),
);
export type Copies = z.infer<typeof copiesSchema>;
export const notCopiesSchema = z.object({ ids: z.array(id).min(2).max(50) });
export const similarQuerySchema = z.object({
  name: z.string().trim().max(120).default(''),
  brand: z.string().trim().max(120).default(''),
  model: z.string().trim().max(120).default(''),
  serialNumber: z.string().trim().max(120).default(''),
});
export type SimilarQuery = z.infer<typeof similarQuerySchema>;

// Insurance --------------------------------------------------------------------

/** Everything the household has, everything in one location, or only what somebody chose. */
export const POLICY_COVERS = ['everything', 'location', 'chosen'] as const;
export const policyInputSchema = z.object({
  name,
  insurer: line,
  /** The number on the policy. */
  number: line,
  /** A telephone number, an email address or a person to call. */
  contact: line,
  covers: z.enum(POLICY_COVERS).default('chosen'),
  /** With `location`: what belongs there, or in a location inside it, is covered. */
  locationId: id.nullable().default(null),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable()
    .default(null),
  /** The most it pays. */
  sumInsured: money,
  /** What the household pays itself with each claim. */
  excess: money,
  /** The price for a year. */
  premium: money,
  renewsOn: day,
  notes: longText,
});
export type PolicyInput = z.infer<typeof policyInputSchema>;
export const updatePolicySchema = policyInputSchema.extend({ version: versionSchema });
export const policySchema = policyInputSchema.extend({
  id,
  currency: z.string(),
  version: z.number().int(),
  /** What is covered, without what is gone, archived or in the trash. */
  covered: z.object({
    assets: z.number().int(),
    /** What it would cost to buy all of that again, as far as anybody has said. */
    value: z.number().int(),
    /** Assets that are not in `value`, because they have no value or another currency. */
    unvalued: z.number().int(),
  }),
});
export type Policy = z.infer<typeof policySchema>;

// Spreadsheets ---------------------------------------------------------------

/** What a column holds: a detail of an asset, one of the household's own fields, or `keep`. */
const sheetKey = z.union([
  z.enum(SHEET_COLUMNS),
  /** Goes in the notes, with the name of the column in front of it. */
  z.literal('keep'),
  z.string().max(80).startsWith('fields.'),
]);
export const importSchema = z.object({
  columns: z
    .array(z.object({ key: sheetKey, header: z.string().trim().max(200) }))
    .min(1)
    .max(200),
  /** One value for each column. Numbers from a spreadsheet are best sent as numbers. */
  rows: z
    .array(z.array(z.union([z.string().max(32_767), z.number(), z.null()])).max(200))
    .min(1)
    .max(MAX_IMPORT_ROWS),
  /** Adds the locations, categories and people that are not there yet. */
  addMissing: z.boolean().default(true),
  /** The location that new locations go in. */
  parentId: id.nullable().default(null),
  /** Also adds what looks the same as an asset that is there already. */
  addDuplicates: z.boolean().default(false),
  /** Only whoever imports them will see them. */
  isPrivate: z.boolean().default(false),
});
export type ImportInput = z.infer<typeof importSchema>;

/**
 * Why a value goes in the notes instead of its own place: there is nothing by that name, there are
 * several, it cannot be read as a date, price or number, it is too long, or it is already in use.
 */
export const IMPORT_REMARKS = ['unknown', 'several', 'unreadable', 'tooLong', 'taken'] as const;
export type ImportRemark = (typeof IMPORT_REMARKS)[number];
export const importReportSchema = z.object({
  rows: z.array(
    z.object({
      /** `joined` belongs to another row with the same number, and is in another location. */
      outcome: z.enum(['add', 'duplicate', 'noName', 'joined']),
      name: z.string(),
      category: z.string().nullable(),
      location: z.string().nullable(),
      quantity: z.number().int().nullable(),
      unit: z.string(),
      purchaseDate: z.string().nullable(),
      purchasePrice: z.number().int().nullable(),
      currency: z.string(),
      /** What it looks the same as: an asset, or an earlier row of the spreadsheet. */
      sameAs: z.object({ id, number: z.number().int(), name: z.string() }).nullable(),
      sameAsRow: z.number().int().nullable(),
      remarks: z.array(z.object({ column: z.number().int(), reason: z.enum(IMPORT_REMARKS) })),
    }),
  ),
  /** What would be added. */
  assets: z.number().int(),
  locations: z.array(z.string()),
  categories: z.array(z.string()),
  people: z.array(z.string()),
});
export type ImportReport = z.infer<typeof importReportSchema>;
export const importedSchema = z.object({ assets: z.number().int() });

// Templates ------------------------------------------------------------------

/** What a new asset starts with. The name is the template's own. */
export const templateInputSchema = assetInputSchema.omit({
  assetTag: true,
  serialNumber: true,
  purchaseDate: true,
  warrantyUntil: true,
  disposedOn: true,
  disposalValue: true,
});
export type TemplateInput = z.infer<typeof templateInputSchema>;
export const updateTemplateSchema = templateInputSchema.extend({ version: versionSchema });
export const templateSchema = templateInputSchema.extend({ id, version: z.number().int() });
export type Template = z.infer<typeof templateSchema>;

// System administration ------------------------------------------------------

export const adminUserSchema = z.object({
  id,
  name: z.string(),
  email: z.string(),
  isSystemAdmin: z.boolean(),
  disabled: z.boolean(),
  householdCount: z.number().int(),
  createdAt: isoDate,
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const updateAdminUserSchema = z
  .object({ isSystemAdmin: z.boolean(), disabled: z.boolean() })
  .partial();

export const serverSettingsSchema = z.object({
  /** Whether everybody with an account can create a household, or only server administrators. */
  openHouseholds: z.boolean(),
});
export type ServerSettings = z.infer<typeof serverSettingsSchema>;
export const updateServerSettingsSchema = serverSettingsSchema.partial();

export const resetLinkSchema = z.object({ token: z.string(), expiresAt: isoDate });

export const adminHouseholdSchema = z.object({
  id,
  name: z.string(),
  memberCount: z.number().int(),
  createdAt: isoDate,
});

export const BACKUP_KINDS = [
  'scheduled',
  'manual',
  'pre-upgrade',
  'pre-restore',
  'uploaded',
] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

export const backupSchema = z.object({
  name: z.string(),
  kind: z.enum(BACKUP_KINDS),
  sizeBytes: z.number().int(),
  createdAt: isoDate,
});
export type Backup = z.infer<typeof backupSchema>;

export const backupDownloadSchema = z.object({ token: z.string(), expiresAt: isoDate });

export const backupStatusSchema = z.object({
  backups: z.array(backupSchema),
  schedule: z.object({
    enabled: z.boolean(),
    time: z.string(),
    timeZone: z.string(),
    keep: z.number().int(),
    nextRunAt: isoDate.nullable(),
    lastRunAt: isoDate.nullable(),
    lastError: z.string().nullable(),
  }),
});

export const storageSchema = z.object({
  /** The disk that holds the data. */
  freeBytes: z.number().int(),
  totalBytes: z.number().int(),
  databaseBytes: z.number().int(),
  households: z.array(
    z.object({ id, name: z.string(), files: z.number().int(), sizeBytes: z.number().int() }),
  ),
  /** The backups can be on another disk. */
  backups: z.object({
    count: z.number().int(),
    sizeBytes: z.number().int(),
    freeBytes: z.number().int(),
  }),
  /** The largest photo or document that can be added. */
  uploadLimit: z.number().int(),
});

// Errors ---------------------------------------------------------------------

export const ERROR_CODES = [
  'validation',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'rate_limited',
  'bad_origin',
  'setup_complete',
  'invalid_credentials',
  'wrong_password',
  'email_taken',
  'link_invalid',
  'already_member',
  'last_household_admin',
  'last_system_admin',
  'has_account',
  'backup_invalid',
  'no_space',
  'no_memory',
  'tag_taken',
  'inside_itself',
  'already_linked',
  'not_yours',
  'still_member',
  'last_status',
  'too_many',
  'not_a_picture',
  'file_too_large',
  'internal',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});
