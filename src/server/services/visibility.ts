import { and, eq, isNull, or, type SQL } from 'drizzle-orm';
import { asset } from '../db/schema.ts';
import type { Actor } from './audit.ts';

/**
 * Who is looking, and in which household. Everything that reads assets, or counts them, asks for
 * this instead of a household's ID, so that it cannot forget about private ones.
 */
export interface Viewer {
  householdId: string;
  /** Null for the server itself, which has no private assets. */
  userId: string | null;
}

export const viewing = (householdId: string, actor: Pick<Actor, 'id'>): Viewer => ({
  householdId,
  userId: actor.id,
});

/** For names only, where nobody sees how many assets there are. */
export const nobody = (householdId: string): Viewer => ({ householdId, userId: null });

/**
 * The only condition that says which assets somebody may know about: those of the household, and
 * among the private ones only their own. A role changes nothing about that.
 */
export const visibleTo = ({ householdId, userId }: Viewer): SQL =>
  and(eq(asset.householdId, householdId), notHiddenFrom(userId)) as SQL;

/** The part of it that is about private ones. */
export const notHiddenFrom = (userId: string | null): SQL =>
  or(isNull(asset.privateTo), userId ? eq(asset.privateTo, userId) : undefined) as SQL;

/** The same for a row that has been read already. */
export const canSee = ({ userId }: Viewer, row: { privateTo: string | null }): boolean =>
  row.privateTo === null || row.privateTo === userId;
