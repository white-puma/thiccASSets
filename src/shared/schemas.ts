import { z } from 'zod';
import { ROLES } from './access.ts';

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

export const resetLinkSchema = z.object({ token: z.string(), expiresAt: isoDate });

export const adminHouseholdSchema = z.object({
  id,
  name: z.string(),
  memberCount: z.number().int(),
  createdAt: isoDate,
});

export const BACKUP_KINDS = ['scheduled', 'manual', 'pre-upgrade', 'pre-restore'] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

export const backupSchema = z.object({
  name: z.string(),
  kind: z.enum(BACKUP_KINDS),
  sizeBytes: z.number().int(),
  createdAt: isoDate,
});
export type Backup = z.infer<typeof backupSchema>;

export const downloadBackupSchema = z.object({
  password: z.string().min(1).max(PASSWORD_MAX),
});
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
