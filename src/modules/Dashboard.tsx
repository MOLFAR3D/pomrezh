import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, CalendarDays, CircleHelp, Eye, EyeOff, Flag, AlertTriangle, ListTodo, Clock, Gavel, Compass } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { db } from '../db/db';
import { useProduction } from '../app/hooks';
import { MODULES } from '../app/modules';
import { computeProgress } from '../lib/progress';
import { fmtDate, fmtDateTime, relDays, daysUntil } from '../lib/format';
import { todayIso, updateProduction } from '../db/repo';
import { Badge, Button, PageHeader, Progress, cx } from '../ui/kit';
import type { Decision, JournalEntry, Rehearsal, RoadmapStage } from '../db/types';
import { DECISION_STATUS } from './Journal';

const SECTIONS = [
  ['stage', 'Поточний етап'],
  ['rehearsals', 'Найближчі репетиції'],
  ['deadlines', 'Важливі дати'],
  ['tasks', 'Найближчі завдання'],
  ['questions', 'Відкриті творчі питання'],
  ['problems', 'Невирішені проблеми'],
  ['decisions', 'Останні рішення'],
  ['recent', 'Нещодавно змінене'],
  ['quick', 'Швидкий доступ'],
] as const;
type SectionKey = (typeof SECTIONS)[number][0];

function Panel({ title, icon: Icon, children, className, action }: { title: string; icon: typeof Flag; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cx('min-w-0 rounded-lg border border-border bg-bg-2 p-4', className)}>
      <div className="mb-3 flex items-center gap-2">
        <Icon size={15} className="text-accent-hover" aria-hidden />
        <h2 className="flex-1 text-[12.5px] font-semibold uppercase tracking-wide text-text-2">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-[13px] text-text-3">{children}</p>;
}

export default function Dashboard() {
  const { production } = useProduction();
  const navigate = useNavigate();
  const [customize, setCustomize] = useState(false);
  const pid = production?.id;

  const data = useLiveQuery(async () => {
    if (!pid) return null;
    const by = <T,>(t: string) => db.table(t).where('productionId').equals(pid).toArray() as Promise<T[]>;
    const [stages, rehearsals, journal, decisions] = await Promise.all([
      by<RoadmapStage>('roadmap'),
      by<Rehearsal>('rehearsals'),
      by<JournalEntry>('journal'),
      by<Decision>('decisions'),
    ]);
    const recentTables: [string, string, string, (r: Record<string, unknown>) => string][] = [
      ['journal', 'Журнал', '/journal?entry=', (r) => String(r.title || r.date)],
      ['characters', 'Персонаж', '/characters?id=', (r) => String(r.name)],
      ['interpretations', 'Аналіз', '/dramaturgy?interp=', (r) => String(r.name)],
      ['concepts', 'Концепція', '/concept?id=', (r) => String(r.name)],
      ['diploma', 'Диплом', '/diploma?section=', (r) => String(r.title)],
      ['decisions', 'Рішення', '/journal?tab=decisions&id=', (r) => String(r.title)],
      ['blockings', 'Мізансцена', '/blocking?id=', (r) => String(r.name)],
      ['scriptVersions', 'Текст', '/script?version=', (r) => String(r.name)],
      ['board', 'Матеріал', '/scenography?item=', (r) => String(r.title || 'Матеріал')],
    ];
    const recent: { label: string; kind: string; path: string; at: string }[] = [];
    for (const [t, kind, path, label] of recentTables) {
      const rows = (await db.table(t).where('productionId').equals(pid).toArray()) as Record<string, unknown>[];
      for (const r of rows) if (typeof r.updatedAt === 'string') recent.push({ label: label(r), kind, path: path + String(r.id), at: r.updatedAt });
    }
    recent.sort((a, b) => b.at.localeCompare(a.at));
    return { stages, rehearsals, journal, decisions, recent: recent.slice(0, 7) };
  }, [pid]);

  if (!production || !data) return <div className="p-8 text-text-3">Завантаження…</div>;
  const hidden = new Set(production.dashboard?.hidden ?? []);
  const show = (k: SectionKey) => !hidden.has(k);
  const toggle = (k: SectionKey) => {
    const h = new Set(hidden);
    if (h.has(k)) h.delete(k);
    else h.add(k);
    void updateProduction(production.id, { dashboard: { hidden: [...h] } });
  };

  const progress = computeProgress(data.stages, production.currentStageId);
  const today = todayIso();
  const upcoming = data.rehearsals.filter((r) => r.status === 'planned' && r.date >= today).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const lastDone = data.rehearsals.filter((r) => r.status === 'done').sort((a, b) => b.date.localeCompare(a.date))[0];
  const deadlines = [
    ...(production.premiereDate ? [{ label: 'Прем’єра', date: production.premiereDate }] : []),
    ...(production.defenseDate ? [{ label: 'Захист диплома', date: production.defenseDate }] : []),
    ...data.stages.filter((s) => s.deadline && s.status !== 'done' && s.status !== 'skipped').map((s) => ({ label: s.title, date: s.deadline! })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const openQuestions = [
    ...data.stages.flatMap((s) => s.questions.filter((q) => !q.resolved).map((q) => ({ text: q.text, from: s.title, path: `/roadmap?stage=${s.id}` }))),
    ...data.journal.filter((j) => j.kind === 'question').map((j) => ({ text: j.title, from: 'Журнал', path: `/journal?entry=${j.id}` })),
  ];
  const problems = [
    ...data.journal.filter((j) => j.kind === 'problem').map((j) => ({ text: j.title, from: fmtDate(j.date), path: `/journal?entry=${j.id}` })),
    ...data.rehearsals
      .filter((r) => r.status === 'done' && r.problems.trim())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 3)
      .map((r) => ({ text: r.problems.split('\n')[0]!, from: `Репетиція ${fmtDate(r.date)}`, path: `/rehearsals?id=${r.id}` })),
  ];
  const tasks = [
    ...(progress.current?.checklist.filter((c) => !c.done).map((c) => ({ text: c.text, from: progress.current!.title, path: `/roadmap?stage=${progress.current!.id}` })) ?? []),
    ...(lastDone?.nextAssignments.trim()
      ? lastDone.nextAssignments
          .split('\n')
          .filter(Boolean)
          .map((t) => ({ text: t, from: `Після репетиції ${fmtDate(lastDone.date)}`, path: `/rehearsals?id=${lastDone.id}` }))
      : []),
  ];
  const decisions = [...data.decisions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow={production.isDemo ? 'Демонстраційна постановка' : 'Огляд постановки'}
        title={production.title}
        subtitle={
          <span>
            {[production.author && `Автор: ${production.author}`, production.director && `Режисер: ${production.director}`].filter(Boolean).join(' · ') || (
              <Link to="/settings?tab=production" className="underline">
                Заповніть відомості про постановку
              </Link>
            )}
          </span>
        }
        actions={
          <Button size="sm" variant="ghost" icon={customize ? EyeOff : Eye} onClick={() => setCustomize(!customize)} aria-pressed={customize}>
            {customize ? 'Готово' : 'Налаштувати огляд'}
          </Button>
        }
      />

      {customize && (
        <div className="mb-5 flex flex-wrap gap-2 rounded-lg border border-border p-3" aria-label="Видимі розділи">
          {SECTIONS.map(([k, l]) => (
            <label key={k} className="flex items-center gap-1.5 rounded bg-surface px-2 py-1 text-[13px]">
              <input type="checkbox" checked={show(k)} onChange={() => toggle(k)} /> {l}
            </label>
          ))}
        </div>
      )}

      {show('stage') && (
        <Panel title="Поточний етап і прогрес" icon={Compass} className="mb-4">
          <div className="grid gap-5 md:grid-cols-[1.3fr_1fr]">
            <div>
              {progress.current ? (
                <>
                  <div className="font-display text-xl">{progress.current.title}</div>
                  <p className="mt-1 text-text-2">{progress.current.description}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" icon={ArrowRight} onClick={() => navigate(`/roadmap?stage=${progress.current!.id}`)}>
                      Відкрити етап
                    </Button>
                    {progress.current.module && (
                      <Button size="sm" onClick={() => navigate(`/${progress.current!.module}`)}>
                        Перейти до модуля
                      </Button>
                    )}
                  </div>
                </>
              ) : (
                <Empty>
                  Поточний етап не обрано. <Link className="underline" to="/roadmap">Відкрийте дорожню карту</Link> і позначте етап «у роботі».
                </Empty>
              )}
              {progress.next && (
                <p className="mt-3 text-[13px] text-text-3">
                  Далі: <Link to={`/roadmap?stage=${progress.next.id}`} className="text-text-2 underline">{progress.next.title}</Link>
                </p>
              )}
            </div>
            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="text-[13px] text-text-2">Загальний прогрес</span>
                <span className="font-display text-2xl">{Math.round(progress.ratio * 100)}%</span>
              </div>
              <Progress value={progress.ratio} label="Загальний прогрес постановки" />
              <p className="mt-2 text-[12.5px] text-text-3">
                Етапів завершено: {progress.stagesDone} з {progress.stagesTotal}. Пунктів чек-листів виконано: {progress.itemsDone} з {progress.itemsTotal}. Відсоток рахується лише з виконаних пунктів і завершених етапів.
              </p>
            </div>
          </div>
        </Panel>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {show('rehearsals') && (
          <Panel title="Найближчі репетиції" icon={CalendarDays} action={<Link to="/rehearsals" className="text-[12px] text-text-3 hover:text-text">усі</Link>}>
            {upcoming.length === 0 ? (
              <Empty>Запланованих репетицій немає.</Empty>
            ) : (
              <ul className="space-y-2">
                {upcoming.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link to={`/rehearsals?id=${r.id}`} className="flex items-baseline gap-3 hover:text-text">
                      <span className="w-28 shrink-0 text-[13px] text-text-2">
                        {fmtDate(r.date)} {r.start}
                      </span>
                      <span className="min-w-0 truncate">{r.objectives || r.scenes || 'Репетиція'}</span>
                      <span className="ml-auto shrink-0 text-[12px] text-text-3">{relDays(r.date)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
        {show('deadlines') && (
          <Panel title="Важливі дати" icon={Flag}>
            {deadlines.length === 0 ? (
              <Empty>
                Дати не вказано. Додайте дату прем’єри й захисту в <Link className="underline" to="/settings?tab=production">налаштуваннях постановки</Link>.
              </Empty>
            ) : (
              <ul className="space-y-2">
                {deadlines.slice(0, 6).map((d) => (
                  <li key={d.label + d.date} className="flex items-baseline gap-3">
                    <span className="w-28 shrink-0 text-[13px] text-text-2">{fmtDate(d.date)}</span>
                    <span className="truncate">{d.label}</span>
                    <Badge className="ml-auto" tone={daysUntil(d.date) < 0 ? 'danger' : daysUntil(d.date) < 8 ? 'warning' : 'neutral'}>
                      {relDays(d.date)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
        {show('tasks') && (
          <Panel title="Найближчі завдання" icon={ListTodo}>
            {tasks.length === 0 ? <Empty>Невиконаних пунктів поточного етапу та завдань після репетицій немає.</Empty> : <ItemList items={tasks} />}
          </Panel>
        )}
        {show('questions') && (
          <Panel title="Відкриті творчі питання" icon={CircleHelp}>
            {openQuestions.length === 0 ? <Empty>Відкритих питань немає. Додавайте їх в етапах дорожньої карти або в журналі.</Empty> : <ItemList items={openQuestions} />}
          </Panel>
        )}
        {show('problems') && (
          <Panel title="Невирішені проблеми" icon={AlertTriangle}>
            {problems.length === 0 ? <Empty>Проблем не зафіксовано.</Empty> : <ItemList items={problems} />}
          </Panel>
        )}
        {show('decisions') && (
          <Panel title="Останні рішення" icon={Gavel} action={<Link to="/journal?tab=decisions" className="text-[12px] text-text-3 hover:text-text">реєстр</Link>}>
            {decisions.length === 0 ? (
              <Empty>Рішень ще не зафіксовано.</Empty>
            ) : (
              <ul className="space-y-2">
                {decisions.map((d) => (
                  <li key={d.id} className="flex items-baseline gap-2">
                    <Link to={`/journal?tab=decisions&id=${d.id}`} className="truncate hover:underline">
                      {d.title}
                    </Link>
                    <Badge className="ml-auto" tone={DECISION_STATUS[d.status][1]}>
                      {DECISION_STATUS[d.status][0]}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
        {show('recent') && (
          <Panel title="Нещодавно змінене" icon={Clock}>
            {data.recent.length === 0 ? (
              <Empty>Ще нічого не створено.</Empty>
            ) : (
              <ul className="space-y-2">
                {data.recent.map((r) => (
                  <li key={r.path} className="flex items-baseline gap-2">
                    <span className="w-20 shrink-0 text-[11.5px] uppercase tracking-wide text-text-3">{r.kind}</span>
                    <Link to={r.path} className="truncate hover:underline">
                      {r.label}
                    </Link>
                    <span className="ml-auto shrink-0 text-[12px] text-text-3">{fmtDateTime(r.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
        {show('quick') && (
          <Panel title="Швидкий доступ" icon={ArrowRight}>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {MODULES.filter((m) => m.id !== 'dashboard').map((m) => (
                <Link key={m.id} to={`/${m.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-text-2 hover:bg-surface hover:text-text">
                  <m.icon size={14} aria-hidden /> {m.label}
                </Link>
              ))}
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}

function ItemList({ items }: { items: { text: string; from: string; path: string }[] }) {
  return (
    <ul className="space-y-2">
      {items.slice(0, 6).map((t, i) => (
        <li key={i} className="flex items-baseline gap-2">
          <Link to={t.path} className="min-w-0 flex-1 truncate hover:underline">
            {t.text}
          </Link>
          <span className="max-w-[40%] shrink-0 truncate text-[12px] text-text-3">{t.from}</span>
        </li>
      ))}
      {items.length > 6 && <li className="text-[12px] text-text-3">і ще {items.length - 6}</li>}
    </ul>
  );
}
