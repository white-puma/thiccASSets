import { and, count, eq, or } from 'drizzle-orm';
import { type Role, roleCan } from '../../shared/access.ts';
import type { SavedView, SavedViewInput } from '../../shared/schemas.ts';
import type { Db, Tx } from '../db/client.ts';
import { savedView, user } from '../db/schema.ts';
import { AppError, notFound, staleVersion } from '../errors.ts';
import { byName } from './locations.ts';

const MAX_VIEWS = 100;

interface Member {
  householdId: string;
  userId: string;
  role: Role;
}

/** Their own, and what others have shared with the household. */
export function listViews(db: Tx, { householdId, userId, role }: Member): SavedView[] {
  return db
    .select({ view: savedView, by: user.name })
    .from(savedView)
    .innerJoin(user, eq(user.id, savedView.userId))
    .where(
      and(
        eq(savedView.householdId, householdId),
        or(eq(savedView.userId, userId), eq(savedView.shared, true)),
      ),
    )
    .all()
    .map(({ view: { id, name, filters, shared, version, userId: owner }, by }) => ({
      id,
      name,
      filters,
      shared,
      by,
      // Administrators can tidy up after somebody who left.
      editable: owner === userId || roleCan(role, 'household.manage'),
      version,
    }))
    .toSorted(byName);
}

function getView(tx: Tx, member: Member, viewId: string): SavedView {
  const found = listViews(tx, member).find((view) => view.id === viewId);
  if (!found) throw notFound('That view');
  return found;
}

function assertMayShare({ role }: Member, { shared }: SavedViewInput): void {
  if (shared && !roleCan(role, 'assets.write')) {
    throw new AppError('forbidden', 'Your role does not allow sharing a view with the others.');
  }
}

export function createView(db: Db, member: Member, input: SavedViewInput): SavedView {
  assertMayShare(member, input);
  return db.transaction((tx) => {
    const { householdId, userId } = member;
    const own = and(eq(savedView.householdId, householdId), eq(savedView.userId, userId));
    const { n = 0 } = tx.select({ n: count() }).from(savedView).where(own).get() ?? {};
    if (n >= MAX_VIEWS) {
      throw new AppError('too_many', `There can be ${MAX_VIEWS} saved views. Delete one first.`);
    }
    const { id } = tx
      .insert(savedView)
      .values({ ...input, householdId, userId })
      .returning()
      .get();
    return getView(tx, member, id);
  });
}

export function updateView(
  db: Db,
  member: Member,
  viewId: string,
  { version, ...input }: SavedViewInput & { version: number },
): SavedView {
  assertMayShare(member, input);
  return db.transaction((tx) => {
    const before = getEditable(tx, member, viewId);
    if (before.version !== version) throw staleVersion();
    tx.update(savedView)
      .set({ ...input, version: version + 1 })
      .where(eq(savedView.id, viewId))
      .run();
    // Somebody else's view that is no longer shared is out of sight, also for an administrator.
    return { ...before, ...input, version: version + 1 };
  });
}

function getEditable(tx: Tx, member: Member, viewId: string): SavedView {
  const view = getView(tx, member, viewId);
  if (!view.editable) {
    throw new AppError('forbidden', 'Only whoever saved this view can change it.');
  }
  return view;
}

export function deleteView(db: Db, member: Member, viewId: string): void {
  db.transaction((tx) => {
    getEditable(tx, member, viewId);
    tx.delete(savedView).where(eq(savedView.id, viewId)).run();
  });
}
