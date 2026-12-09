import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowDown, ArrowUp, History, Link2, Play, Plus, SkipForward, StepBack, Trash2, X, SlidersHorizontal, MessageSquare, Printer, Square } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, uid } from '../db/repo';
import type { Cue, CueCategory, CueRun } from '../db/types';
import { Badge, Button, EmptyState, Field, IconButton, Modal, PageHeader, Select, TextInput, confirmAction, cx, toast } from '../ui/kit';
import { LinkPicker } from '../ui/LinkPicker';
import { fmtDateTime } from '../lib/format';
import { escapeHtml } from '../lib/sanitize';
import { printHtml } from '../lib/download';

export const CUE_CATEGORY: Record<CueCategory, [string, string, string]> = {
  light: ['Світло', 'СВ', '#C29A57'],
  sound: ['Звук', 'ЗВ', '#4F86B0'],
  music: ['Музика', 'МУЗ', '#8A79B8'],
  video: ['Відео', 'ВІД', '#4E9C95'],
  stage: ['Зміна декорацій', 'ЗМ', '#9C7A5B'],
  entrance: ['Вихід актора', 'ВИХ', '#91435A'],
  prop: ['Реквізит', 'РЕК', '#7F8C5A'],
  effect: ['Спецефект', 'ЕФ', '#B65B60'],
};
const STATUS: Record<Cue['status'], [string, 'neutral' | 'accent' | 'success' | 'warning']> = {
  draft: ['Чернетка', 'neutral'],
  prepared: ['Підготовлено', 'accent'],
  rehearsed: ['Відрепетирувано', 'warning'],
  final: ['Остаточний', 'success'],
};

export function nextCode(cues: Cue[], cat: CueCategory): string {
  const prefix = CUE_CATEGORY[cat][1];
  const nums = cues.filter((c) => c.code.startsWith(prefix + '-')).map((c) => Number(c.code.slice(prefix.length + 1)) || 0);
  return `${prefix}-${(nums.length ? Math.max(...nums) : 0) + 1}`;
}

export default function Cues() {
  const { production } = useProduction();
  const cues = (useRows<Cue>('cues', production?.id) ?? []).sort((a, b) => a.order - b.order);
  const [params, setParams] = useSearchParams();
  const [cat, setCat] = useState<CueCategory | 'all'>('all');
  const [running, setRunning] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  if (!production) return <div className="p-8 text-text-3">Завантаження…</div>;
  const sel = cues.find((c) => c.id === params.get('id'));
  const visible = cues.filter((c) => cat === 'all' || c.category === cat);

  const add = async (category: CueCategory) => {
    const c: Cue = {
      id: uid(),
      productionId: production.id,
      order: (cues.at(-1)?.order ?? -1) + 1,
      code: nextCode(cues, category),
      category,
      description: '',
      trigger: '',
      scene: '',
      responsible: '',
      prepNotes: '',
      duration: '',
      status: 'draft',
    };
    await db.cues.add(c);
    setParams({ id: c.id });
  };
  const move = async (c: Cue, d: -1 | 1) => {
    const i = cues.findIndex((x) => x.id === c.id);
    const o = cues[i + d];
    if (!o) return;
    await db.transaction('rw', db.cues, async () => {
      await db.cues.update(c.id, { order: o.order });
      await db.cues.update(o.id, { order: c.order });
    });
  };
  const print = () =>
    printHtml(
      `${production.title} — технічна партитура`,
      `<h1>${escapeHtml(production.title)}</h1><h2>Технічна партитура</h2><table><tr><th>№</th><th>Код</th><th>Категорія</th><th>Сигнал (на що)</th><th>Опис</th><th>Сцена</th><th>Відповідальний</th><th>Трив.</th></tr>${cues
        .map(
          (c, i) =>
            `<tr><td>${i + 1}</td><td>${escapeHtml(c.code)}</td><td>${CUE_CATEGORY[c.category][0]}</td><td>${escapeHtml(c.trigger)}</td><td>${escapeHtml(c.description)}</td><td>${escapeHtml(c.scene)}</td><td>${escapeHtml(c.responsible)}</td><td>${escapeHtml(c.duration)}</td></tr>`,
        )
        .join('')}</table>`,
    );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Технічна підготовка"
        title="Технічна партитура"
        subtitle="Єдина послідовність сигналів світла, звуку, музики, відео, змін, виходів і реквізиту. ПОМРЕЖ не керує театральним обладнанням — це партитура з ручним підтвердженням."
        actions={
          <>
            <IconButton icon={History} label="Історія виконання" onClick={() => setHistoryOpen(true)} />
            <IconButton icon={Printer} label="Друк партитури" onClick={print} />
            <Button variant="primary" icon={Play} disabled={!cues.length} onClick={() => setRunning(true)}>
              Режим вистави
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {(Object.keys(CUE_CATEGORY) as CueCategory[]).map((k) => (
          <Button key={k} size="sm" icon={Plus} onClick={() => void add(k)}>
            {CUE_CATEGORY[k][0]}
          </Button>
        ))}
        <select className="field !ml-auto !h-7 !w-44 !py-0 text-[12.5px]" value={cat} onChange={(e) => setCat(e.target.value as CueCategory | 'all')} aria-label="Фільтр категорії">
          <option value="all">Усі категорії</option>
          {Object.entries(CUE_CATEGORY).map(([k, [l]]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        {cues.length === 0 ? (
          <EmptyState icon={SlidersHorizontal} title="Сигналів ще немає" text="Додайте перший сигнал кнопками категорій вище." />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="bg-bg-2 text-[11px] uppercase tracking-wide text-text-3">
                <tr>
                  <th className="px-2 py-2">№</th>
                  <th className="px-2 py-2">Код</th>
                  <th className="px-2 py-2">Сигнал (на що)</th>
                  <th className="px-2 py-2">Опис</th>
                  <th className="px-2 py-2">Сцена</th>
                  <th className="px-2 py-2">Статус</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visible.map((c) => (
                  <tr key={c.id} className={cx('cursor-pointer', sel?.id === c.id ? 'bg-surface' : 'hover:bg-surface/50')} onClick={() => setParams({ id: c.id })}>
                    <td className="px-2 py-2 text-text-3">{cues.indexOf(c) + 1}</td>
                    <td className="px-2 py-2 font-medium" style={{ color: CUE_CATEGORY[c.category][2] }}>
                      {c.code}
                    </td>
                    <td className="max-w-48 truncate px-2 py-2">{c.trigger || <span className="text-text-3">—</span>}</td>
                    <td className="max-w-64 truncate px-2 py-2 text-text-2">{c.description}</td>
                    <td className="px-2 py-2 text-text-3">{c.scene}</td>
                    <td className="px-2 py-2">
                      <Badge tone={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge>
                    </td>
                    <td className="px-1 py-1" onClick={(e) => e.stopPropagation()}>
                      <div className="flex">
                        <IconButton icon={ArrowUp} label="Вище" className="h-6 w-6" onClick={() => void move(c, -1)} />
                        <IconButton icon={ArrowDown} label="Нижче" className="h-6 w-6" onClick={() => void move(c, 1)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {sel ? <CueEditor key={sel.id} c={sel} all={cues} productionId={production.id} onClose={() => setParams({})} /> : <div className="hidden rounded-lg border border-dashed border-border p-4 text-[13px] text-text-3 xl:block">Оберіть сигнал для редагування.</div>}
      </div>
      {running && <RunMode cues={cues} productionId={production.id} onExit={() => setRunning(false)} />}
      <RunHistory open={historyOpen} onClose={() => setHistoryOpen(false)} productionId={production.id} />
    </div>
  );
}

function CueEditor({ c, all, productionId, onClose }: { c: Cue; all: Cue[]; productionId: string; onClose: () => void }) {
  const [pick, setPick] = useState(false);
  const p = (patch: Partial<Cue>) => void db.cues.update(c.id, patch);
  const dup = all.some((x) => x.id !== c.id && x.code.trim().toLowerCase() === c.code.trim().toLowerCase());
  return (
    <aside className="fade-in rounded-lg border border-border bg-bg-2 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: CUE_CATEGORY[c.category][2] }} />
        <span className="flex-1 font-display text-lg">{c.code}</span>
        <IconButton icon={X} label="Закрити" onClick={onClose} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Код (унікальний)">
          <TextInput value={c.code} onCommit={(v) => p({ code: v.trim() || c.code })} />
          {dup && <span className="mt-1 block text-[12px] text-danger">Такий код уже є</span>}
        </Field>
        <Field label="Категорія">
          <Select ariaLabel="Категорія" value={c.category} options={Object.entries(CUE_CATEGORY).map(([k, v]) => [k as CueCategory, v[0]] as const)} onChange={(v) => p({ category: v })} />
        </Field>
      </div>
      <Field label="Сигнал / тригер (на що спрацьовує)" className="mt-3">
        <TextInput value={c.trigger} onCommit={(v) => p({ trigger: v })} placeholder="напр. після репліки «…»" />
      </Field>
      <Field label="Опис" className="mt-3">
        <TextInput multiline value={c.description} onCommit={(v) => p({ description: v })} />
      </Field>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Field label="Сцена">
          <TextInput value={c.scene} onCommit={(v) => p({ scene: v })} />
        </Field>
        <Field label="Тривалість">
          <TextInput value={c.duration} onCommit={(v) => p({ duration: v })} placeholder="напр. 3 с" />
        </Field>
      </div>
      <Field label="Відповідальний" className="mt-3">
        <TextInput value={c.responsible} onCommit={(v) => p({ responsible: v })} />
      </Field>
      <Field label="Нотатки з підготовки" className="mt-3">
        <TextInput multiline value={c.prepNotes} onCommit={(v) => p({ prepNotes: v })} />
      </Field>
      <Field label="Статус" className="mt-3">
        <Select ariaLabel="Статус сигналу" value={c.status} options={Object.entries(STATUS).map(([k, v]) => [k as Cue['status'], v[0]] as const)} onChange={(v) => p({ status: v })} />
      </Field>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {c.blockRef ? (
          <span className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[12px]">
            <a href={`#/script?block=${c.blockRef.blockId}`} className="max-w-56 truncate hover:underline">
              {c.blockRef.label}
            </a>
            <button type="button" aria-label="Відв’язати" onClick={() => p({ blockRef: undefined })}>
              <X size={11} />
            </button>
          </span>
        ) : (
          <Button size="sm" variant="ghost" icon={Link2} onClick={() => setPick(true)}>
            Фрагмент тексту
          </Button>
        )}
        <IconButton
          icon={Trash2}
          label="Видалити сигнал"
          className="ml-auto"
          onClick={async () => {
            if (await confirmAction('Видалити сигнал?', `Сигнал ${c.code} буде видалено.`, { confirmLabel: 'Видалити' })) {
              await db.cues.delete(c.id);
              onClose();
            }
          }}
        />
      </div>
      <LinkPicker
        productionId={productionId}
        open={pick}
        onClose={() => setPick(false)}
        kinds={['block']}
        onPick={async (l) => {
          const versions = await db.scriptVersions.where('productionId').equals(productionId).toArray();
          const v = versions.find((x) => x.blocks.some((b) => b.id === l.id));
          p({ blockRef: { versionId: v?.id ?? '', blockId: l.id, label: l.label } });
        }}
      />
    </aside>
  );
}

function RunMode({ cues, productionId, onExit }: { cues: Cue[]; productionId: string; onExit: () => void }) {
  const [idx, setIdx] = useState(0);
  const [run, setRun] = useState<CueRun | null>(null);
  const [now, setNow] = useState(Date.now());
  const [note, setNote] = useState('');

  useEffect(() => {
    const r: CueRun = { id: uid(), productionId, label: `Прогін ${new Date().toLocaleString('uk-UA')}`, startedAt: nowIso(), log: [] };
    void db.cueRuns.add(r).then(() => setRun(r));
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [productionId]);

  const log = async (action: CueRun['log'][number]['action'], extra?: string) => {
    if (!run) return;
    const c = cues[idx];
    if (!c) return;
    const entry = { cueId: c.id, code: c.code, action, at: nowIso(), note: extra };
    const next = { ...run, log: [...run.log, entry] };
    setRun(next);
    await db.cueRuns.put(next);
  };
  const go = async () => {
    if (idx >= cues.length) return;
    await log('go');
    setIdx((i) => Math.min(cues.length, i + 1));
  };
  const skip = async () => {
    await log('skip');
    setIdx((i) => Math.min(cues.length, i + 1));
  };
  const back = async () => {
    if (idx === 0) return;
    setIdx((i) => i - 1);
  };
  const finish = async () => {
    if (run) await db.cueRuns.put({ ...run, endedAt: nowIso() });
    toast('Прогін збережено в історії виконання');
    onExit();
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        void go();
      } else if (e.key === 'ArrowLeft') void back();
      else if (e.key === 'ArrowRight') void skip();
      else if (e.key === 'Escape') void finish();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const cur = cues[idx];
  const prev = cues[idx - 1];
  const next = cues[idx + 1];
  const elapsed = run ? Math.floor((now - new Date(run.startedAt).getTime()) / 1000) : 0;
  const executed = useMemo(() => new Set(run?.log.filter((l) => l.action === 'go').map((l) => l.cueId)), [run]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg" role="dialog" aria-modal="true" aria-label="Режим вистави">
      <div className="flex items-center gap-3 border-b border-border px-4 py-2">
        <span className="font-display text-lg">Режим вистави</span>
        <span className="text-[13px] tabular-nums text-text-2">
          {String(Math.floor(elapsed / 60)).padStart(2, '0')}:{String(elapsed % 60).padStart(2, '0')}
        </span>
        <span className="hidden text-[12px] text-text-3 md:inline">Ручне підтвердження. Обладнання не керується. Пробіл — виконано, → пропустити, ← назад, Esc — завершити.</span>
        <Button className="ml-auto" icon={Square} onClick={() => void finish()}>
          Завершити
        </Button>
      </div>
      <div className="grid min-h-0 flex-1 gap-4 p-4 md:grid-cols-[1fr_320px]">
        <div className="flex min-h-0 flex-col gap-3">
          <CueCard c={prev} label="Попередній" dim done={!!prev && executed.has(prev.id)} />
          {cur ? (
            <div className="rounded-xl border-2 p-6" style={{ borderColor: CUE_CATEGORY[cur.category][2] }} aria-live="assertive">
              <div className="text-[12px] uppercase tracking-[0.2em] text-text-3">
                Поточний · {idx + 1} з {cues.length}
              </div>
              <div className="mt-1 font-display text-5xl" style={{ color: CUE_CATEGORY[cur.category][2] }}>
                {cur.code}
              </div>
              <div className="mt-1 text-text-2">{CUE_CATEGORY[cur.category][0]}</div>
              <div className="mt-4 text-2xl">{cur.trigger || '—'}</div>
              <div className="mt-2 text-lg text-text-2">{cur.description}</div>
              <div className="mt-3 text-[13px] text-text-3">
                {[cur.scene && `Сцена: ${cur.scene}`, cur.responsible && `Відповідальний: ${cur.responsible}`, cur.duration && `Тривалість: ${cur.duration}`].filter(Boolean).join(' · ')}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border p-8 text-center font-display text-2xl">Партитуру завершено</div>
          )}
          <CueCard c={next} label="Наступний" />
          <div className="mt-auto flex flex-wrap gap-2">
            <Button icon={StepBack} onClick={() => void back()} disabled={idx === 0}>
              Назад
            </Button>
            <Button icon={SkipForward} onClick={() => void skip()} disabled={!cur}>
              Пропустити
            </Button>
            <Button variant="primary" className="!h-14 flex-1 !text-lg" onClick={() => void go()} disabled={!cur}>
              ВИКОНАНО (пробіл)
            </Button>
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              void log('note', note.trim());
              setNote('');
            }}
          >
            <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Нотатка до поточного сигналу (збій, затримка…)" aria-label="Нотатка" />
            <Button type="submit" icon={MessageSquare}>
              Записати
            </Button>
          </form>
        </div>
        <div className="min-h-0 overflow-y-auto rounded-lg border border-border p-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-text-3">Журнал виконання</div>
          <ol className="space-y-1 text-[12.5px]">
            {[...(run?.log ?? [])].reverse().map((l, i) => (
              <li key={i} className="flex gap-2">
                <span className="tabular-nums text-text-3">{new Date(l.at).toLocaleTimeString('uk-UA')}</span>
                <span className="font-medium">{l.code}</span>
                <span className={l.action === 'skip' ? 'text-warning' : l.action === 'note' ? 'text-text-2' : 'text-success'}>{l.action === 'go' ? 'виконано' : l.action === 'skip' ? 'пропущено' : l.note}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

function CueCard({ c, label, dim, done }: { c?: Cue; label: string; dim?: boolean; done?: boolean }) {
  return (
    <div className={cx('rounded-lg border border-border px-4 py-2.5', dim && 'opacity-60')}>
      <div className="text-[11px] uppercase tracking-wide text-text-3">
        {label} {done && '· виконано'}
      </div>
      {c ? (
        <div className="flex items-baseline gap-3">
          <span className="font-display text-xl" style={{ color: CUE_CATEGORY[c.category][2] }}>
            {c.code}
          </span>
          <span className="truncate">{c.trigger}</span>
          <span className="truncate text-text-3">{c.description}</span>
        </div>
      ) : (
        <div className="text-text-3">—</div>
      )}
    </div>
  );
}

function RunHistory({ open, onClose, productionId }: { open: boolean; onClose: () => void; productionId: string }) {
  const runs = useLiveQuery(() => (open ? db.cueRuns.where('productionId').equals(productionId).toArray() : Promise.resolve([] as CueRun[])), [open, productionId]) ?? [];
  return (
    <Modal open={open} onClose={onClose} title="Історія виконання" wide>
      {runs.length === 0 ? (
        <p className="text-text-3">Прогонів у режимі вистави ще не було.</p>
      ) : (
        <ul className="space-y-3">
          {[...runs]
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
            .map((r) => (
              <li key={r.id} className="rounded-md border border-border p-3">
                <div className="flex items-center gap-2">
                  <span className="flex-1 font-medium">{r.label}</span>
                  <span className="text-[12px] text-text-3">
                    {fmtDateTime(r.startedAt)} {r.endedAt ? `— ${fmtDateTime(r.endedAt)}` : '(не завершено)'}
                  </span>
                  <IconButton icon={Trash2} label="Видалити запис" className="h-6 w-6" onClick={() => void db.cueRuns.delete(r.id)} />
                </div>
                <div className="mt-1 text-[12.5px] text-text-2">
                  Виконано: {r.log.filter((l) => l.action === 'go').length} · пропущено: {r.log.filter((l) => l.action === 'skip').length} · нотаток: {r.log.filter((l) => l.action === 'note').length}
                </div>
                {r.log.some((l) => l.action !== 'go') && (
                  <ul className="mt-1 text-[12px] text-text-3">
                    {r.log
                      .filter((l) => l.action !== 'go')
                      .map((l, i) => (
                        <li key={i}>
                          {new Date(l.at).toLocaleTimeString('uk-UA')} · {l.code}: {l.action === 'skip' ? 'пропущено' : l.note}
                        </li>
                      ))}
                  </ul>
                )}
              </li>
            ))}
        </ul>
      )}
    </Modal>
  );
}
