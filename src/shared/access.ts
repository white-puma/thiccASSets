/** Household roles, from most to least access. */
export const ROLES = ['household_admin', 'member', 'read_only', 'guest'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Everything a household role can be allowed to do. Add new ones as features arrive.
 * `assets` covers what assets need too: locations, categories, statuses and tags.
 */
export const CAPABILITIES = [
  'household.read',
  'household.manage',
  'members.read',
  'members.manage',
  'people.read',
  'people.write',
  'assets.read',
  'assets.write',
  'trash.empty',
  'audit.read',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

const MEMBER_READ: readonly Capability[] = [
  'household.read',
  'members.read',
  'people.read',
  'assets.read',
];

/**
 * The single source of truth for what each role may do. The server enforces it, and the
 * interface reads it only to hide controls that would be refused.
 *
 * A guest sees the household's name and nothing else until something is shared with them.
 */
export const ROLE_CAPABILITIES: Readonly<Record<Role, readonly Capability[]>> = {
  household_admin: CAPABILITIES,
  member: [...MEMBER_READ, 'people.write', 'assets.write'],
  read_only: MEMBER_READ,
  guest: ['household.read'],
};

export function roleCan(role: Role, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role].includes(capability);
}
