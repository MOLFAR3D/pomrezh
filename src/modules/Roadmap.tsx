import { useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router';
import { ArrowDown, ArrowUp, Check, CircleDot, Plus, Sparkles, Trash2, Map as MapIcon, CircleHelp, Flag } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, uid, updateProduction } from '../db/repo';
import type { RoadmapStage, StageStatus } from '../db/types';
import { Badge, Button, EmptyState, Field, IconButton, PageHeader, Progress, Section, Select, TextInput, confirmAction, cx } from '../ui/kit';
import { LinkList } from '../ui/LinkPicker';
import { computeProgress } from '../lib/progress';
import { MODULES } from '../app/modules';
import { askAssistant } from '../ai/bus';
import { fmtDate } from '../lib/format';

export const STAGE_STATUS: Record<StageStatus, [string, 'neutral' | 'accent' | 'success' | 'warning']> = {
  not_started: ['Не розпочато', 'neutral'],
  in_progress: ['У роботі', 'accent'],
  done: ['Завершено', 'success'],
  skipped: ['Пропущено', 'warning'],
};

async function patchStage(id: string, patch: Partial<RoadmapStage>) {
  await db.roadmap.update(id, { ...patch, updatedAt: nowIso() });
}

export default function Roadmap() {
  const { production } = useProduction();
  const stages = useRows<RoadmapStage>('roadmap', production?.id);
  const [params, setParams] = useSearchParams();
  if (!production || !stages) return <div className="p-8 text-text-3">Завантаження…</div>;
  const sorted = [...stages].sort((a, b) => a.order - b.order);
  const selected = sorted.find((s) => s.id === params.get('stage')) ?? sorted.find((s) => s.id === production.currentStageId) ?? sorted[0];
  const progress = computeProgress(sorted, production.currentStageId);

  const move = async (s: RoadmapStage, dir: -1 | 1) => {
    const i = sorted.findIndex((x) => x.id === s.id);
    const other = sorted[i + dir];
    if (!other) return;
    await db.transaction('rw', db.roadmap, async () => {
      await db.roadmap.update(s.id, { order: other.order });
      await db.roadmap.update(other.id, { order: s.order });
    });
  };
  const addStage = async () => {
    const id = uid();
    await db.roadmap.add({
      id,
      productionId: production.id,
      order: (sorted.at(-1)?.order ?? -1) + 1,
      title: 'Новий етап',
      description: '',
      objectives: '',
      checklist: [],
      completionCriteria: '',
      questions: [],
      notes: '',
      dependencies: [],
      status: 'not_started',
      links: [],
      updatedAt: nowIso(),
    });
    setParams({ stage: id });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Дорожня карта постановки"
        title="Етапи роботи"
        subtitle="Гнучка послідовність етапів. Це робочий орієнтир, а не обов’язкова методика: змінюйте порядок, назви, додавайте й вилучайте етапи."
        actions={
          <Button icon={Plus} onClick={addStage}>
            Додати етап
          </Button>
        }
      />
      <div className="mb-5 flex items-center gap-4">
        <div className="flex-1">
          <Progress value={progress.ratio} label="Прогрес за дорожньою картою" />
        </div>
        <span className="text-[13px] text-text-2">
          {Math.round(progress.ratio * 100)}% · етапів {progress.stagesDone}/{progress.stagesTotal}
        </span>
      </div>
      {sorted.length === 0 ? (
        <EmptyState icon={MapIcon} title="Етапів немає" text="Додайте перший етап роботи." action={<Button onClick={addStage}>Додати етап</Button>} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
          <ol className="space-y-1" aria-label="Етапи">
            {sorted.map((s, i) => {
              const done = s.checklist.filter((c) => c.done).length;
              const isCurrent = s.id === production.currentStageId;
              return (
                <li key={s.id}>
                  <div
                    className={cx(
                      'group flex items-center gap-2 rounded-md border px-2.5 py-2',
                      selected?.id === s.id ? 'border-accent/70 bg-surface' : 'border-transparent hover:bg-surface/60',
                    )}
                  >
                    <span
                      className={cx(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                        s.status === 'done' ? 'bg-success/25 text-success' : s.status === 'in_progress' ? 'bg-accent text-[#F1EDE6]' : 'bg-surface-2 text-text-3',
                      )}
                      aria-hidden
                    >
                      {s.status === 'done' ? <Check size={12} /> : i + 1}
                    </span>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setParams({ stage: s.id })} aria-current={selected?.id === s.id}>
                      <span className={cx('block truncate text-[13.5px]', s.status === 'skipped' && 'text-text-3 line-through')}>{s.title}</span>
                      <span className="block text-[11.5px] text-text-3">
                        {s.checklist.length > 0 ? `${done}/${s.checklist.length}` : 'без чек-листа'}
                        {isCurrent && ' · поточний'}
                        {s.deadline && ` · до ${fmtDate(s.deadline)}`}
                      </span>
                    </button>
                    <div className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                      <IconButton icon={ArrowUp} label="Вище" disabled={i === 0} onClick={() => void move(s, -1)} className="h-6 w-6" />
                      <IconButton icon={ArrowDown} label="Нижче" disabled={i === sorted.length - 1} onClick={() => void move(s, 1)} className="h-6 w-6" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {selected && <StageDetail key={selected.id} stage={selected} all={sorted} productionId={production.id} isCurrent={selected.id === production.currentStageId} />}
        </div>
      )}
    </div>
  );
}

function StageDetail({ stage: s, all, productionId, isCurrent }: { stage: RoadmapStage; all: RoadmapStage[]; productionId: string; isCurrent: boolean }) {
  const navigate = useNavigate();
  const [newItem, setNewItem] = useState('');
  const [newQ, setNewQ] = useState('');
  const p = (patch: Partial<RoadmapStage>) => void patchStage(s.id, patch);
  const blockedBy = all.filter((x) => s.dependencies.includes(x.id) && x.status !== 'done' && x.status !== 'skipped');
  const mod = MODULES.find((m) => m.id === s.module);

  return (
    <article className="min-w-0 fade-in">
      <div className="mb-4 flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <TextInput value={s.title} onCommit={(v) => p({ title: v || 'Без назви' })} ariaLabel="Назва етапу" className="font-display !text-[22px] !border-transparent !bg-transparent !px-0 hover:!border-border" />
        </div>
        <Select
          ariaLabel="Статус етапу"
          className="!w-40"
          value={s.status}
          options={Object.entries(STAGE_STATUS).map(([k, v]) => [k as StageStatus, v[0]] as const)}
          onChange={(v) => p({ status: v })}
        />
        {!isCurrent ? (
          <Button
            icon={CircleDot}
            onClick={async () => {
              await updateProduction(productionId, { currentStageId: s.id });
              if (s.status === 'not_started') await patchStage(s.id, { status: 'in_progress' });
            }}
          >
            Зробити поточним
          </Button>
        ) : (
          <Badge tone="accent">Поточний етап</Badge>
        )}
        <IconButton
          icon={Trash2}
          label="Видалити етап"
          onClick={async () => {
            if (await confirmAction('Видалити етап?', `Етап «${s.title}» з чек-листом і нотатками буде видалено.`, { confirmLabel: 'Видалити' })) {
              await db.roadmap.delete(s.id);
              for (const o of all) if (o.dependencies.includes(s.id)) await patchStage(o.id, { dependencies: o.dependencies.filter((d) => d !== s.id) });
              navigate('/roadmap');
            }
          }}
        />
      </div>

      {blockedBy.length > 0 && (
        <div className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-[13px] text-warning">
          Залежить від незавершених етапів: {blockedBy.map((b) => b.title).join(', ')}.
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        {mod && (
          <Button size="sm" icon={mod.icon} onClick={() => navigate(`/${mod.id}`)}>
            Відкрити «{mod.label}»
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          icon={Sparkles}
          onClick={() =>
            askAssistant(
              `Я на етапі «${s.title}». Не пропонуй готових художніх рішень. Постав мені кілька запитань, які допоможуть просунутися на цьому етапі, і вкажи, чого бракує в моїх матеріалах.`,
            )
          }
        >
          Обговорити з «Помрежем»
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Опис">
          <TextInput multiline value={s.description} onCommit={(v) => p({ description: v })} />
        </Field>
        <Field label="Цілі">
          <TextInput multiline value={s.objectives} onCommit={(v) => p({ objectives: v })} />
        </Field>
        <Field label="Критерії завершення">
          <TextInput multiline value={s.completionCriteria} onCommit={(v) => p({ completionCriteria: v })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Дедлайн">
            <input type="date" className="field" value={s.deadline ?? ''} onChange={(e) => p({ deadline: e.target.value || undefined })} />
          </Field>
          <Field label="Модуль">
            <Select
              ariaLabel="Пов’язаний модуль"
              value={s.module ?? ''}
              options={[['', '—'] as const, ...MODULES.map((m) => [m.id, m.label] as const)]}
              onChange={(v) => p({ module: v || undefined })}
            />
          </Field>
        </div>
      </div>

      <Section title="Чек-лист" count={s.checklist.length}>
        <ul className="space-y-1">
          {s.checklist.map((c) => (
            <li key={c.id} className="group flex items-center gap-2">
              <input
                type="checkbox"
                checked={c.done}
                aria-label={c.text}
                className="h-4 w-4 accent-[var(--accent-hover)]"
                onChange={() => p({ checklist: s.checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) })}
              />
              <TextInput
                value={c.text}
                ariaLabel="Пункт чек-листа"
                className={cx('!border-transparent !bg-transparent !py-1', c.done && 'text-text-3 line-through')}
                onCommit={(v) => p({ checklist: s.checklist.map((x) => (x.id === c.id ? { ...x, text: v } : x)) })}
              />
              <IconButton icon={Trash2} label="Видалити пункт" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => p({ checklist: s.checklist.filter((x) => x.id !== c.id) })} />
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newItem.trim()) return;
            p({ checklist: [...s.checklist, { id: uid(), text: newItem.trim(), done: false }] });
            setNewItem('');
          }}
        >
          <input className="field" placeholder="Новий пункт…" value={newItem} onChange={(e) => setNewItem(e.target.value)} aria-label="Новий пункт чек-листа" />
          <Button type="submit" icon={Plus}>
            Додати
          </Button>
        </form>
      </Section>

      <Section title="Творчі питання" count={s.questions.filter((q) => !q.resolved).length}>
        <ul className="space-y-1">
          {s.questions.map((q) => (
            <li key={q.id} className="group flex items-center gap-2">
              <CircleHelp size={14} className={q.resolved ? 'text-success' : 'text-warning'} aria-hidden />
              <span className={cx('flex-1', q.resolved && 'text-text-3 line-through')}>{q.text}</span>
              <Button size="sm" variant="ghost" onClick={() => p({ questions: s.questions.map((x) => (x.id === q.id ? { ...x, resolved: !x.resolved } : x)) })}>
                {q.resolved ? 'Відкрити знову' : 'Вирішено'}
              </Button>
              <IconButton icon={Trash2} label="Видалити питання" className="opacity-0 group-hover:opacity-100 focus:opacity-100" onClick={() => p({ questions: s.questions.filter((x) => x.id !== q.id) })} />
            </li>
          ))}
        </ul>
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newQ.trim()) return;
            p({ questions: [...s.questions, { id: uid(), text: newQ.trim(), resolved: false, createdAt: nowIso() }] });
            setNewQ('');
          }}
        >
          <input className="field" placeholder="Нове питання…" value={newQ} onChange={(e) => setNewQ(e.target.value)} aria-label="Нове творче питання" />
          <Button type="submit" icon={Plus}>
            Додати
          </Button>
        </form>
      </Section>

      <Section title="Залежності" defaultOpen={s.dependencies.length > 0}>
        <div className="flex flex-wrap gap-1.5">
          {all
            .filter((x) => x.id !== s.id)
            .map((x) => {
              const on = s.dependencies.includes(x.id);
              return (
                <button
                  key={x.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => p({ dependencies: on ? s.dependencies.filter((d) => d !== x.id) : [...s.dependencies, x.id] })}
                  className={cx('rounded border px-2 py-0.5 text-[12.5px]', on ? 'border-accent-hover bg-accent-soft text-text' : 'border-border text-text-3 hover:text-text-2')}
                >
                  {on && <Flag size={10} className="mr-1 inline" aria-hidden />}
                  {x.title}
                </button>
              );
            })}
        </div>
      </Section>

      <Section title="Пов’язані матеріали" count={s.links.length}>
        <LinkList productionId={productionId} links={s.links} onChange={(links) => p({ links })} />
      </Section>

      <Section title="Нотатки">
        <TextInput multiline rows={5} value={s.notes} onCommit={(v) => p({ notes: v })} placeholder="Робочі нотатки до етапу…" />
      </Section>
    </article>
  );
}
