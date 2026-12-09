import type { RoadmapStage } from '../db/types';

export interface ProgressSummary {
  stagesDone: number;
  stagesTotal: number;
  itemsDone: number;
  itemsTotal: number;
  /** 0..1, derived only from completed checklist items and stages marked done. */
  ratio: number;
  current?: RoadmapStage;
  next?: RoadmapStage;
}

/**
 * Production progress from real work: checklist items ticked, stages marked done.
 * A stage marked "done" counts all its items as done; skipped stages are excluded.
 */
export function computeProgress(stages: RoadmapStage[], currentStageId?: string): ProgressSummary {
  const active = [...stages].sort((a, b) => a.order - b.order).filter((s) => s.status !== 'skipped');
  let itemsDone = 0;
  let itemsTotal = 0;
  let units = 0;
  let unitsDone = 0;
  for (const s of active) {
    const total = s.checklist.length;
    const done = s.status === 'done' ? total : s.checklist.filter((c) => c.done).length;
    itemsTotal += total;
    itemsDone += done;
    // A stage without a checklist counts as one unit.
    units += Math.max(total, 1);
    unitsDone += total === 0 ? (s.status === 'done' ? 1 : 0) : done;
  }
  const current = active.find((s) => s.id === currentStageId) ?? active.find((s) => s.status === 'in_progress');
  const next = active.find((s) => s.status === 'not_started' && s.id !== current?.id);
  return {
    stagesDone: active.filter((s) => s.status === 'done').length,
    stagesTotal: active.length,
    itemsDone,
    itemsTotal,
    ratio: units === 0 ? 0 : unitsDone / units,
    current,
    next,
  };
}
