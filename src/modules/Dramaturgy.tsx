import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Copy, Plus, Sparkles, Star, Trash2, ArrowUp, ArrowDown, BookOpenText, History } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, uid, updateWithHistory, restoreRevision } from '../db/repo';
import { ANALYSIS_SECTIONS, type DramaticEvent, type EventKind, type Interpretation } from '../db/types';
import { Badge, Button, EmptyState, Field, IconButton, Modal, PageHeader, Section, Select, Tabs, TextInput, confirmAction, cx, toast } from '../ui/kit';
import { RichText, RichView } from '../ui/RichText';
import { LinkList } from '../ui/LinkPicker';
import { askAssistant } from '../ai/bus';
import { useLiveQuery } from 'dexie-react-hooks';
import { fmtDateTime } from '../lib/format';
import { htmlToText } from '../lib/sanitize';

const EVENT_KIND: Record<EventKind, string> = { initial: 'Вихідна подія', main: 'Головна подія', final: 'Фінальна подія', event: 'Подія' };

async function newInterpretation(productionId: string, name: string, from?: Interpretation): Promise<Interpretation> {
  const i: Interpretation = {
    id: uid(),
    productionId,
    name,
    isPrimary: !from,
    sections: from ? { ...from.sections } : {},
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  await db.interpretations.add(i);
  return i;
}

export default function Dramaturgy() {
  const { production } = useProduction();
  const interps = useRows<Interpretation>('interpretations', production?.id, 'createdAt');
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as 'analysis' | 'events' | 'compare') ?? 'analysis';
  if (!production || !interps) return <div className="p-8 text-text-3">Завантаження…</div>;
  const current = interps.find((i) => i.id === params.get('interp')) ?? interps.find((i) => i.isPrimary) ?? interps[0];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Драматургічний аналіз"
        title="Драматургія"
        subtitle="Розбір п’єси у ваших формулюваннях. Можна вести кілька конкурентних трактувань і порівнювати їх."
        actions={
          <Button
            variant="ghost"
            icon={Sparkles}
            onClick={() =>
              askAssistant(
                'Переглянь мій драматургічний аналіз. Знайди внутрішні суперечності (наприклад, між конфліктом, подієвим рядом і надзавданням) і постав уточнювальні запитання. Не переписуй мої формулювання і не пропонуй власного трактування як готового.',
              )
            }
          >
            Перевірити на суперечності
          </Button>
        }
      />
      <Tabs
        tabs={[
          ['analysis', 'Аналіз'],
          ['events', 'Подієвий ряд і будова'],
          ['compare', 'Порівняння трактувань'],
        ]}
        value={tab}
        onChange={(t) => setParams({ tab: t, ...(current ? { interp: current.id } : {}) })}
      />
      {tab === 'events' ? (
        <EventsEditor productionId={production.id} />
      ) : interps.length === 0 || !current ? (
        <EmptyState
          icon={BookOpenText}
          title="Аналізу ще немає"
          text="Створіть перше трактування — розділи (тема, ідея, жанр, конфлікт…) будуть порожніми, щоб ви заповнили їх самі."
          action={
            <Button variant="primary" onClick={async () => setParams({ interp: (await newInterpretation(production.id, 'Основне трактування')).id })}>
              Почати аналіз
            </Button>
          }
        />
      ) : tab === 'compare' ? (
        <CompareInterpretations interps={interps} />
      ) : (
        <AnalysisEditor interps={interps} current={current} onSelect={(id) => setParams({ interp: id })} productionId={production.id} />
      )}
    </div>
  );
}

function AnalysisEditor({ interps, current, onSelect, productionId }: { interps: Interpretation[]; current: Interpretation; onSelect: (id: string) => void; productionId: string }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const filled = ANALYSIS_SECTIONS.filter(([k]) => htmlToText(current.sections[k] ?? '').length > 0).length;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Select ariaLabel="Трактування" className="!w-64" value={current.id} options={interps.map((i) => [i.id, i.name + (i.isPrimary ? ' ★' : '')] as const)} onChange={onSelect} />
        <Button size="sm" icon={Plus} onClick={async () => onSelect((await newInterpretation(productionId, `Трактування ${interps.length + 1}`)).id)}>
          Порожнє
        </Button>
        <Button size="sm" icon={Copy} onClick={async () => onSelect((await newInterpretation(productionId, `${current.name} (копія)`, current)).id)}>
          Дублювати
        </Button>
        {!current.isPrimary && (
          <Button
            size="sm"
            icon={Star}
            onClick={async () => {
              await db.transaction('rw', db.interpretations, async () => {
                for (const i of interps) await db.interpretations.update(i.id, { isPrimary: i.id === current.id });
              });
              toast('Позначено як основне трактування');
            }}
          >
            Зробити основним
          </Button>
        )}
        <IconButton icon={History} label="Історія змін" onClick={() => setHistoryOpen(true)} />
        {interps.length > 1 && (
          <IconButton
            icon={Trash2}
            label="Видалити трактування"
            onClick={async () => {
              if (await confirmAction('Видалити трактування?', `«${current.name}» буде видалено.`, { confirmLabel: 'Видалити' })) {
                await db.interpretations.delete(current.id);
                onSelect(interps.find((i) => i.id !== current.id)!.id);
              }
            }}
          />
        )}
        <span className="ml-auto text-[12.5px] text-text-3">
          Заповнено розділів: {filled} з {ANALYSIS_SECTIONS.length}
        </span>
      </div>
      <Field label="Назва трактування" className="mb-5 max-w-md">
        <TextInput value={current.name} onCommit={(v) => void db.interpretations.update(current.id, { name: v || 'Без назви', updatedAt: nowIso() })} />
      </Field>
      {ANALYSIS_SECTIONS.map(([key, label]) => (
        <Section key={key} title={label} id={`sec-${key}`} defaultOpen={key === 'theme' || !!current.sections[key]}>
          <RichText
            docKey={`${current.id}-${key}`}
            value={current.sections[key] ?? ''}
            placeholder={`${label}: ваші формулювання, посилання на текст, сумніви…`}
            minHeight={80}
            onSave={async (html) => {
              const fresh = await db.interpretations.get(current.id);
              if (!fresh) return;
              await updateWithHistory<Interpretation>('interpretations', current.id, { sections: { ...fresh.sections, [key]: html } }, `Розділ «${label}»`);
            }}
          />
        </Section>
      ))}
      <RevisionHistory open={historyOpen} onClose={() => setHistoryOpen(false)} recordId={current.id} />
    </>
  );
}

export function RevisionHistory({ open, onClose, recordId }: { open: boolean; onClose: () => void; recordId: string }) {
  const revs = useLiveQuery(() => (open ? db.revisions.where('recordId').equals(recordId).reverse().sortBy('at') : Promise.resolve([] as import('../db/types').Revision[])), [open, recordId]) ?? [];
  return (
    <Modal open={open} onClose={onClose} title="Історія змін">
      <p className="mb-3 text-[13px] text-text-2">Знімки створюються автоматично перед редагуванням (не частіше ніж раз на 10 хвилин) і перед відновленням.</p>
      {revs.length === 0 ? (
        <p className="text-text-3">Знімків ще немає.</p>
      ) : (
        <ul className="divide-y divide-border">
          {revs.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2">
              <span className="flex-1 text-[13px]">
                {fmtDateTime(r.at)} <span className="text-text-3">· {r.reason}</span>
              </span>
              <Button
                size="sm"
                onClick={async () => {
                  if (await confirmAction('Відновити цей стан?', 'Поточний стан буде збережено в історії перед відновленням.', { confirmLabel: 'Відновити', danger: false })) {
                    await restoreRevision(r);
                    toast('Відновлено', 'success');
                    onClose();
                  }
                }}
              >
                Відновити
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function CompareInterpretations({ interps }: { interps: Interpretation[] }) {
  const [a, setA] = useState(interps[0]!.id);
  const [b, setB] = useState((interps[1] ?? interps[0])!.id);
  const A = interps.find((i) => i.id === a)!;
  const B = interps.find((i) => i.id === b)!;
  const opts = interps.map((i) => [i.id, i.name] as const);
  if (interps.length < 2) return <p className="text-text-3">Для порівняння створіть принаймні два трактування (кнопка «Дублювати» або «Порожнє»).</p>;
  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-4">
        <Select ariaLabel="Перше трактування" value={a} options={opts} onChange={setA} />
        <Select ariaLabel="Друге трактування" value={b} options={opts} onChange={setB} />
      </div>
      {ANALYSIS_SECTIONS.map(([k, label]) => {
        const l = A.sections[k] ?? '';
        const r = B.sections[k] ?? '';
        if (!l && !r) return null;
        return (
          <div key={k} className="mb-4">
            <div className="mb-1 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">
              {label} {htmlToText(l) !== htmlToText(r) && <Badge tone="warning">відрізняється</Badge>}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-md border border-border p-3">{l ? <RichView html={l} /> : <span className="text-text-3">—</span>}</div>
              <div className="rounded-md border border-border p-3">{r ? <RichView html={r} /> : <span className="text-text-3">—</span>}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EventsEditor({ productionId }: { productionId: string }) {
  const events = useRows<DramaticEvent>('events', productionId);
  const [selected, setSelected] = useState<string | null>(null);
  if (!events) return null;
  const sorted = [...events].sort((a, b) => a.order - b.order);
  const sel = sorted.find((e) => e.id === selected);
  const add = async () => {
    const e: DramaticEvent = {
      id: uid(),
      productionId,
      order: (sorted.at(-1)?.order ?? -1) + 1,
      title: 'Нова подія',
      description: '',
      kind: sorted.length === 0 ? 'initial' : 'event',
      tension: 5,
      links: [],
    };
    await db.events.add(e);
    setSelected(e.id);
  };
  const move = async (e: DramaticEvent, d: -1 | 1) => {
    const i = sorted.findIndex((x) => x.id === e.id);
    const o = sorted[i + d];
    if (!o) return;
    await db.transaction('rw', db.events, async () => {
      await db.events.update(e.id, { order: o.order });
      await db.events.update(o.id, { order: e.order });
    });
  };
  return (
    <div>
      <p className="mb-4 text-text-2">
        Подієвий ряд і крива напруги — ваш робочий інструмент. Напругу задаєте ви (перетягніть точку по вертикалі або змініть число); вона нічого не «обчислює» за вас.
      </p>
      {sorted.length === 0 ? (
        <EmptyState icon={BookOpenText} title="Подій ще немає" text="Додайте вихідну подію й далі будуйте ряд." action={<Button variant="primary" onClick={add}>Додати подію</Button>} />
      ) : (
        <StructureCurve events={sorted} selected={selected} onSelect={setSelected} />
      )}
      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1fr]">
        <div>
          <div className="mb-2 flex items-center">
            <span className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-text-3">Подієвий ряд</span>
            <Button size="sm" icon={Plus} onClick={add}>
              Подія
            </Button>
          </div>
          <ol className="space-y-1">
            {sorted.map((e, i) => (
              <li key={e.id} className={cx('group flex items-center gap-2 rounded-md border px-2 py-1.5', selected === e.id ? 'border-accent/70 bg-surface' : 'border-transparent hover:bg-surface/60')}>
                <span className="w-5 text-right text-[12px] text-text-3">{i + 1}</span>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelected(e.id)}>
                  <span className="block truncate">{e.title}</span>
                  {e.kind !== 'event' && <span className="text-[11.5px] text-accent-hover">{EVENT_KIND[e.kind]}</span>}
                </button>
                <span className="text-[12px] text-text-3">{e.tension}</span>
                <IconButton icon={ArrowUp} label="Вище" className="h-6 w-6" onClick={() => void move(e, -1)} />
                <IconButton icon={ArrowDown} label="Нижче" className="h-6 w-6" onClick={() => void move(e, 1)} />
              </li>
            ))}
          </ol>
        </div>
        {sel && (
          <div className="fade-in rounded-lg border border-border bg-bg-2 p-4" key={sel.id}>
            <Field label="Назва події">
              <TextInput value={sel.title} onCommit={(v) => void db.events.update(sel.id, { title: v })} />
            </Field>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="Тип">
                <Select ariaLabel="Тип події" value={sel.kind} options={Object.entries(EVENT_KIND) as [EventKind, string][]} onChange={(v) => void db.events.update(sel.id, { kind: v })} />
              </Field>
              <Field label="Напруга (0–10)">
                <input type="number" min={0} max={10} className="field" value={sel.tension} onChange={(e) => void db.events.update(sel.id, { tension: Math.max(0, Math.min(10, Number(e.target.value))) })} />
              </Field>
            </div>
            <Field label="Опис" className="mt-3">
              <TextInput multiline rows={4} value={sel.description} onCommit={(v) => void db.events.update(sel.id, { description: v })} />
            </Field>
            <div className="mt-3">
              <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-text-3">Фрагменти тексту, персонажі, рішення</div>
              <LinkList
                productionId={productionId}
                links={sel.links}
                selfId={sel.id}
                onChange={(links) => {
                  const block = links.find((l) => l.kind === 'block');
                  void db.events.update(sel.id, { links, blockId: block?.id });
                }}
              />
            </div>
            <div className="mt-4 text-right">
              <Button
                size="sm"
                variant="danger"
                icon={Trash2}
                onClick={async () => {
                  if (await confirmAction('Видалити подію?', `«${sel.title}» буде видалено.`, { confirmLabel: 'Видалити' })) {
                    await db.events.delete(sel.id);
                    setSelected(null);
                  }
                }}
              >
                Видалити
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Interactive SVG curve: x = event order, y = tension. Drag points vertically. */
function StructureCurve({ events, selected, onSelect }: { events: DramaticEvent[]; selected: string | null; onSelect: (id: string) => void }) {
  const W = 900;
  const H = 240;
  const pad = 36;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; tension: number } | null>(null);
  const x = (i: number) => pad + (events.length === 1 ? (W - 2 * pad) / 2 : (i * (W - 2 * pad)) / (events.length - 1));
  const y = (t: number) => H - pad - (t / 10) * (H - 2 * pad);
  const tensions = events.map((e) => (drag?.id === e.id ? drag.tension : e.tension));
  const path = tensions.map((t, i) => `${i ? 'L' : 'M'}${x(i)},${y(t)}`).join(' ');
  const toTension = (clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    const sy = ((clientY - r.top) / r.height) * H;
    return Math.round(Math.max(0, Math.min(10, ((H - pad - sy) / (H - 2 * pad)) * 10)));
  };
  return (
    <figure className="rounded-lg border border-border bg-bg-2 p-2">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none select-none"
        role="img"
        aria-label="Крива драматургічної напруги"
        onPointerMove={(e) => drag && setDrag({ ...drag, tension: toTension(e.clientY) })}
        onPointerUp={() => {
          if (drag) void db.events.update(drag.id, { tension: drag.tension });
          setDrag(null);
        }}
        onPointerLeave={() => {
          if (drag) void db.events.update(drag.id, { tension: drag.tension });
          setDrag(null);
        }}
      >
        {[0, 5, 10].map((t) => (
          <g key={t}>
            <line x1={pad} x2={W - pad} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray="3 5" />
            <text x={8} y={y(t) + 4} fontSize="11" fill="var(--text-3)">
              {t}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="var(--accent-hover)" strokeWidth="2" />
        {events.map((e, i) => (
          <g key={e.id} transform={`translate(${x(i)},${y(tensions[i]!)})`}>
            <circle
              r={e.kind === 'event' ? 7 : 9}
              fill={selected === e.id ? 'var(--accent-hover)' : e.kind === 'event' ? 'var(--surface-2)' : 'var(--accent)'}
              stroke="var(--text-2)"
              strokeWidth="1.2"
              className="cursor-ns-resize"
              tabIndex={0}
              role="slider"
              aria-label={`${e.title}: напруга`}
              aria-valuemin={0}
              aria-valuemax={10}
              aria-valuenow={tensions[i]}
              onPointerDown={(ev) => {
                (ev.target as Element).setPointerCapture?.(ev.pointerId);
                onSelect(e.id);
                setDrag({ id: e.id, tension: e.tension });
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'ArrowUp') void db.events.update(e.id, { tension: Math.min(10, e.tension + 1) });
                if (ev.key === 'ArrowDown') void db.events.update(e.id, { tension: Math.max(0, e.tension - 1) });
              }}
            />
            <text y={-14} textAnchor="middle" fontSize="11" fill="var(--text-2)" className="pointer-events-none">
              {e.title.length > 18 ? e.title.slice(0, 17) + '…' : e.title}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="px-2 pb-1 text-[11.5px] text-text-3">Великі точки — вихідна, головна та фінальна події. Клавіші ↑/↓ на точці змінюють напругу.</figcaption>
    </figure>
  );
}
