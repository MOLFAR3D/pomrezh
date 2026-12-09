import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { useUi } from './store';
import type { Production } from '../db/types';

/** The active production (falls back to the most recently updated one). */
export function useProduction(): { production: Production | undefined; loading: boolean } {
  const activeId = useUi((s) => s.activeProductionId);
  const result = useLiveQuery(async () => {
    if (activeId) {
      const p = await db.productions.get(activeId);
      if (p) return p;
    }
    const all = await db.productions.orderBy('updatedAt').reverse().toArray();
    return all.find((p) => !p.isDemo) ?? all[0] ?? null;
  }, [activeId]);
  return { production: result ?? undefined, loading: result === undefined };
}

/** All rows of a production-scoped table for the given production, live. */
export function useRows<T>(tableName: string, productionId: string | undefined, sortKey?: keyof T & string): T[] | undefined {
  return useLiveQuery(async () => {
    if (!productionId) return [] as T[];
    const rows = (await db.table(tableName).where('productionId').equals(productionId).toArray()) as T[];
    if (sortKey) rows.sort((a, b) => String(a[sortKey]).localeCompare(String(b[sortKey]), 'uk', { numeric: true }));
    return rows;
  }, [tableName, productionId, sortKey]);
}
