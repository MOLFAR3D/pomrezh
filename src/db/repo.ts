import { db, PRODUCTION_TABLES, type ProductionTable } from './db';
import type { Production, Revision, RoadmapStage } from './types';
import { DEFAULT_ROADMAP } from './roadmapTemplate';

export function uid(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayIso(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function makeRoadmap(productionId: string): RoadmapStage[] {
  return DEFAULT_ROADMAP.map((s, i) => ({
    id: uid(),
    productionId,
    order: i,
    title: s.title,
    description: s.description,
    objectives: s.objectives,
    checklist: s.checklist.map((text) => ({ id: uid(), text, done: false })),
    completionCriteria: s.criteria,
    questions: [],
    notes: '',
    dependencies: [],
    status: 'not_started' as const,
    module: s.module,
    links: [],
    updatedAt: nowIso(),
  }));
}

export async function createProduction(input: Partial<Production> & { title: string }): Promise<Production> {
  const id = uid();
  const p: Production = {
    id,
    title: input.title,
    author: input.author ?? '',
    director: input.director ?? '',
    description: input.description ?? '',
    status: input.status ?? 'idea',
    customMeta: input.customMeta ?? [],
    isDemo: input.isDemo ?? false,
    premiereDate: input.premiereDate,
    defenseDate: input.defenseDate,
    dashboard: { hidden: [] },
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  const stages = makeRoadmap(id);
  p.currentStageId = stages[0]?.id;
  await db.transaction('rw', db.productions, db.roadmap, async () => {
    await db.productions.add(p);
    await db.roadmap.bulkAdd(stages);
  });
  return p;
}

export async function updateProduction(id: string, patch: Partial<Production>): Promise<void> {
  await db.productions.update(id, { ...patch, updatedAt: nowIso() });
}

/** Deletes a production and every record that belongs to it. */
export async function deleteProduction(id: string): Promise<void> {
  const tables = [db.productions, ...PRODUCTION_TABLES.map((t) => db.table(t))];
  await db.transaction('rw', tables, async () => {
    for (const t of PRODUCTION_TABLES) {
      await db.table(t).where('productionId').equals(id).delete();
    }
    await db.productions.delete(id);
  });
}

/** Marks a production as recently touched so the dashboard can show recent work. */
export async function touchProduction(id: string): Promise<void> {
  await db.productions.update(id, { updatedAt: nowIso() });
}

const REVISION_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Stores a snapshot of the record *before* changing it, at most once per interval
 * (or always when force=true). Used for restoring earlier versions of creative texts.
 */
export async function snapshotBefore(table: ProductionTable, recordId: string, reason: string, force = false): Promise<void> {
  const current = (await db.table(table).get(recordId)) as { productionId?: string } | undefined;
  if (!current || !current.productionId) return;
  if (!force) {
    const last = await db.revisions.where('recordId').equals(recordId).reverse().sortBy('at');
    const latest = last[0];
    if (latest && Date.now() - new Date(latest.at).getTime() < REVISION_INTERVAL_MS) return;
  }
  const rev: Revision = {
    id: uid(),
    productionId: current.productionId,
    table,
    recordId,
    at: nowIso(),
    reason,
    snapshot: structuredClone(current),
  };
  await db.revisions.add(rev);
}

/** Update a record, capturing a revision snapshot first. */
export async function updateWithHistory<T extends object>(
  table: ProductionTable,
  recordId: string,
  patch: Partial<T>,
  reason = 'Редагування',
  force = false,
): Promise<void> {
  await snapshotBefore(table, recordId, reason, force);
  await db.table(table).update(recordId, { ...patch, updatedAt: nowIso() });
}

export async function restoreRevision(rev: Revision): Promise<void> {
  await snapshotBefore(rev.table as ProductionTable, rev.recordId, 'Перед відновленням', true);
  await db.table(rev.table).put(rev.snapshot);
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key);
  return (s?.value as T) ?? fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value });
}

export const INITIAL_PRODUCTION_TITLE = 'Невчасно';

/**
 * First launch: create the user's empty production «Невчасно».
 * Nothing about its plot, author, genre or concept is invented — all fields stay empty.
 */
export async function ensureInitialData(): Promise<void> {
  const initialized = await getSetting('initialized', false);
  if (initialized) return;
  const count = await db.productions.count();
  if (count === 0) {
    const p = await createProduction({ title: INITIAL_PRODUCTION_TITLE, status: 'preparation' });
    await setSetting('activeProductionId', p.id);
  }
  await setSetting('initialized', true);
}
