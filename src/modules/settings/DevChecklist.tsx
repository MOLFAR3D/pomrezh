import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import manifest from '../../dev/status.json';
import { Badge, Progress, cx } from '../../ui/kit';

/**
 * Development checklist generated from src/dev/status.json (the project status manifest).
 * This is separate from the director's production roadmap.
 */
type Status = 'planned' | 'in_progress' | 'implemented' | 'tested' | 'verified' | 'blocked';
interface Feature {
  id: string;
  title: string;
  status: Status;
  criteria: string[];
  tests: string[];
  notes?: string;
}
interface Group {
  id: string;
  title: string;
  phase: string;
  features: Feature[];
}
interface Manifest {
  updatedAt: string;
  phases: { id: string; title: string; status: Status }[];
  groups: Group[];
  knownIssues: string[];
  blockers: string[];
  nextAction: string;
  testRun: { date: string; unit: string; node?: string; e2e: string };
}

const STATUS: Record<Status, [string, 'neutral' | 'accent' | 'success' | 'warning' | 'danger']> = {
  planned: ['Заплановано', 'neutral'],
  in_progress: ['У роботі', 'accent'],
  implemented: ['Реалізовано', 'accent'],
  tested: ['Протестовано', 'success'],
  verified: ['Перевірено', 'success'],
  blocked: ['Заблоковано', 'danger'],
};
const WEIGHT: Record<Status, number> = { planned: 0, in_progress: 0.25, implemented: 0.6, tested: 0.9, verified: 1, blocked: 0 };

export function DevChecklist() {
  const m = manifest as Manifest;
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const all = m.groups.flatMap((g) => g.features);
  const ratio = all.reduce((n, f) => n + WEIGHT[f.status], 0) / Math.max(1, all.length);
  const counts = useMemo(() => Object.fromEntries((Object.keys(STATUS) as Status[]).map((s) => [s, all.filter((f) => f.status === s).length])), [all]);

  return (
    <div>
      <p className="mb-4 text-[13px] text-text-2">
        Стан розробки ПОМРЕЖ, згенерований із маніфесту <code>src/dev/status.json</code> (оновлено {m.updatedAt}). Функцію позначено «протестовано» лише тоді, коли для неї реально пройшов автоматичний тест. Це не дорожня карта постановки.
      </p>
      <div className="mb-4 flex items-center gap-4">
        <div className="flex-1">
          <Progress value={ratio} label="Загальний стан розробки" />
        </div>
        <span className="text-[13px] text-text-2">{Math.round(ratio * 100)}% (зважено за статусами)</span>
      </div>
      <div className="mb-4 rounded-md border border-border p-3 text-[13px]">
        <div>
          <span className="text-text-3">Останній запуск тестів:</span> {m.testRun.date} · модульні: {m.testRun.unit}{m.testRun.node ? ` · міст і MCP: ${m.testRun.node}` : ''} · e2e: {m.testRun.e2e}
        </div>
        <div className="mt-1">
          <span className="text-text-3">Наступна дія:</span> {m.nextAction}
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {m.phases.map((p) => (
          <span key={p.id} className="rounded border border-border px-2 py-1 text-[12px]">
            {p.title} <Badge tone={STATUS[p.status][1]}>{STATUS[p.status][0]}</Badge>
          </span>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap gap-1">
        {(['all', ...Object.keys(STATUS)] as (Status | 'all')[]).map((s) => (
          <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)} className={cx('rounded px-2 py-1 text-[12.5px]', filter === s ? 'bg-surface text-text' : 'text-text-3 hover:text-text-2')}>
            {s === 'all' ? `Усі · ${all.length}` : `${STATUS[s][0]} · ${counts[s]}`}
          </button>
        ))}
      </div>
      <ul className="space-y-2">
        {m.groups.map((g) => {
          const feats = g.features.filter((f) => filter === 'all' || f.status === filter);
          if (!feats.length) return null;
          const isOpen = open.has(g.id);
          const done = g.features.filter((f) => f.status === 'tested' || f.status === 'verified').length;
          return (
            <li key={g.id} className="rounded-lg border border-border">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left"
                aria-expanded={isOpen}
                onClick={() => {
                  const s = new Set(open);
                  if (s.has(g.id)) s.delete(g.id);
                  else s.add(g.id);
                  setOpen(s);
                }}
              >
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span className="flex-1 font-medium">{g.title}</span>
                <span className="text-[12px] text-text-3">
                  протестовано {done}/{g.features.length}
                </span>
              </button>
              {isOpen && (
                <ul className="divide-y divide-border border-t border-border">
                  {feats.map((f) => (
                    <li key={f.id} className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span className="flex-1 text-[13.5px]">{f.title}</span>
                        <Badge tone={STATUS[f.status][1]}>{STATUS[f.status][0]}</Badge>
                      </div>
                      <ul className="mt-1 list-disc pl-5 text-[12.5px] text-text-2">
                        {f.criteria.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                      <div className="mt-1 text-[12px] text-text-3">Тести: {f.tests.length ? f.tests.join('; ') : 'немає автоматичних тестів'}</div>
                      {f.notes && <div className="mt-1 text-[12px] text-warning">{f.notes}</div>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">Відомі проблеми</h3>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-text-2">
            {m.knownIssues.map((k, i) => (
              <li key={i}>{k}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">Блокери</h3>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-text-2">
            {m.blockers.map((k, i) => (
              <li key={i}>{k}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
