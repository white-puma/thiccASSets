import { useQuery } from '@tanstack/react-query';
import { createContext, type ReactNode, use, useMemo } from 'react';
import type { AssetStatus, Category, CustomField, Location, Person } from '../../shared/schemas.ts';
import { queries } from '../lib/queries.ts';
import { useHousehold } from './Shell.tsx';
import { LoadFailed, Loading } from './ui.tsx';

export interface Catalog {
  locations: Location[];
  categories: Category[];
  statuses: AssetStatus[];
  people: Person[];
  /** The details this household has added, in the order they are shown. */
  fields: CustomField[];
  /** The locations directly inside one, or at the top for null. */
  inside: (locationId: string | null) => Location[];
  /** From the outermost location to this one. */
  trail: (locationId: string | null) => Location[];
  /** "Garage › Workbench › Drawer 4" */
  path: (locationId: string | null) => string | null;
  /** Assets here and in everything inside. */
  totalIn: (locationId: string) => number;
}

const CatalogContext = createContext<Catalog | null>(null);

export function buildCatalog(
  locations: Location[],
  categories: Category[],
  statuses: AssetStatus[],
  people: Person[],
  fields: CustomField[],
): Catalog {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const children = Map.groupBy(locations, (l) => l.parentId);
  const inside = (id: string | null) => children.get(id) ?? [];
  const trail = (id: string | null) => {
    const found: Location[] = [];
    for (let next = byId.get(id ?? ''); next; next = byId.get(next.parentId ?? '')) {
      found.unshift(next);
    }
    return found;
  };
  const totals = new Map<string, number>();
  const totalIn = (id: string): number => {
    const known = totals.get(id);
    if (known !== undefined) return known;
    const own = byId.get(id)?.assetCount ?? 0;
    const total = inside(id).reduce((sum, child) => sum + totalIn(child.id), own);
    totals.set(id, total);
    return total;
  };
  const path = (id: string | null) =>
    trail(id)
      .map((l) => l.name)
      .join(' › ') || null;
  return { locations, categories, statuses, people, fields, inside, trail, path, totalIn };
}

/** Loads the names that assets refer to, once for every page about assets and locations. */
export function CatalogProvider({ children }: { children: ReactNode }) {
  const { household } = useHousehold();
  const locations = useQuery(queries.locations(household.id));
  const categories = useQuery(queries.categories(household.id));
  const statuses = useQuery(queries.statuses(household.id));
  const people = useQuery(queries.people(household.id));
  const fields = useQuery(queries.fields(household.id));
  const all = [locations, categories, statuses, people, fields];
  const catalog = useMemo(
    () =>
      locations.data && categories.data && statuses.data && people.data && fields.data
        ? buildCatalog(locations.data, categories.data, statuses.data, people.data, fields.data)
        : null,
    [locations.data, categories.data, statuses.data, people.data, fields.data],
  );
  if (catalog) return <CatalogContext value={catalog}>{children}</CatalogContext>;
  const failed = all.find((query) => query.error);
  if (failed) {
    return (
      <LoadFailed error={failed.error} retry={() => all.forEach((query) => void query.refetch())} />
    );
  }
  return <Loading />;
}

export function useCatalog(): Catalog {
  const catalog = use(CatalogContext);
  if (!catalog) throw new Error('This page needs the catalogue');
  return catalog;
}
