import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, FileDown, List, Plus, Printer, Trash2, Link2, X, CalendarPlus } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, todayIso, uid } from '../db/repo';
import type { Actor, AttendanceMark, Character, Rehearsal } from '../db/types';
import { Badge, Button, EmptyState, Field, IconButton, PageHeader, Select, TextInput, confirmAction, cx, toast } from '../ui/kit';
import { LinkPicker } from '../ui/LinkPicker';
import { fmtDate, fmtWeekday } from '../lib/format';
import { downloadText, printHtml, safeFileName } from '../lib/download';
import { escapeHtml } from '../lib/sanitize';

export const REHEARSAL_KIND: Record<Rehearsal['kind'], string> = {
  table: 'Застольна',
  stage: 'Сценічна',
  run: 'Прогін',
  technical: 'Технічна',
  dress: 'Генеральна',
  other: 'Інше',
};
const STATUS: Record<Rehearsal['status'], [string, 'neutral' | 'success' | 'warning']> = {
  planned: ['Запланована', 'neutral'],
  done: ['Проведена', 'success'],
  cancelled: ['Скасована', 'warning'],
};
const MARK: Record<AttendanceMark, string> = { present: 'Присутній', late: 'Запізнився', absent: 'Відсутній', excused: 'Поважна причина' };

function overlaps(a: Rehearsal, b: Rehearsal) {
  return a.date === b.date && a.start < (b.end || '23:59') && b.start < (a.end || '23:59');
}

/** Scheduling conflicts for a rehearsal: unavailable actors and overlapping rehearsals with shared actors or place. */
export function findConflicts(r: Rehearsal, all: Rehearsal[], actors: Actor[]): string[] {
  const out: string[] = [];
  if (r.status === 'cancelled') return out;
  for (const id of r.requiredActorIds) {
    const a = actors.find((x) => x.id === id);
    const u = a?.unavailable.find((d) => d.date === r.date);
    if (a && u) out.push(`${a.name} недоступний ${fmtDate(r.date)}${u.note ? ` (${u.note})` : ''}`);
  }
  for (const o of all) {
    if (o.id === r.id || o.status === 'cancelled' || !overlaps(r, o)) continue;
    const shared = r.requiredActorIds.filter((x) => o.requiredActorIds.includes(x)).map((x) => actors.find((a) => a.id === x)?.name ?? '?');
    if (shared.length) out.push(`Перетин у часі з репетицією ${o.start}–${o.end}: ${shared.join(', ')}`);
    else if (r.place && r.place === o.place) out.push(`Приміщення «${r.place}» зайняте іншою репетицією ${o.start}–${o.end}`);
  }
  return out;
}

export default function Rehearsals() {
  const { production } = useProduction();
  const rehearsals = useRows<Rehearsal>('rehearsals', production?.id) ?? [];
  const actors = useRows<Actor>('actors', production?.id, 'name') ?? [];
  const characters = useRows<Character>('characters', production?.id) ?? [];
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  if (!production) return <div className="p-8 text-text-3">Завантаження…</div>;
  const sel = rehearsals.find((r) => r.id === params.get('id'));

  const create = async (date = todayIso()) => {
    const r: Rehearsal = {
      id: uid(),
      productionId: production.id,
      date,
      start: '18:00',
      end: '21:00',
      place: '',
      kind: 'stage',
      objectives: '',
      scenes: '',
      blockRefs: [],
      requiredActorIds: [],
      attendance: {},
      status: 'planned',
      notes: '',
      observations: '',
      problems: '',
      nextAssignments: '',
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    await db.rehearsals.add(r);
    setParams({ id: r.id });
  };

  const exportIcs = () => {
    const pad = (s: string) => s.replace(/[-:]/g, '');
    const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//POMREZH//UK', 'CALSCALE:GREGORIAN'];
    for (const r of rehearsals.filter((x) => x.status !== 'cancelled')) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${r.id}@pomrezh.local`,
        `DTSTAMP:${pad(new Date().toISOString().slice(0, 19))}Z`,
        `DTSTART:${pad(r.date)}T${pad(r.start)}00`,
        `DTEND:${pad(r.date)}T${pad(r.end || r.start)}00`,
        `SUMMARY:${esc(`${production.title}: ${REHEARSAL_KIND[r.kind]} репетиція`)}`,
        `DESCRIPTION:${esc(r.objectives)}`,
        `LOCATION:${esc(r.place)}`,
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    downloadText(lines.join('\r\n'), `${safeFileName(production.title)}-репетиції.ics`, 'text/calendar');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Репетиційний процес"
        title="Репетиції"
        subtitle="Розклад, цілі, відвідування й підсумки. Конфлікти розкладу перевіряються за недоступністю акторів і перетином у часі."
        actions={
          <>
            <IconButton icon={CalendarDays} label="Календар" active={view === 'calendar'} onClick={() => setView('calendar')} />
            <IconButton icon={List} label="Список" active={view === 'list'} onClick={() => setView('list')} />
            <Button size="sm" variant="ghost" icon={CalendarPlus} onClick={exportIcs} disabled={!rehearsals.length} title="Файл .ics для будь-якого календаря (необов’язково)">
              .ics
            </Button>
            <Button icon={Plus} variant="primary" onClick={() => void create()}>
              Репетиція
            </Button>
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_440px]">
        <div>
          {view === 'calendar' ? (
            <MonthCalendar month={month} setMonth={setMonth} rehearsals={rehearsals} actors={actors} selected={sel?.id} onSelect={(id) => setParams({ id })} onCreate={(d) => void create(d)} />
          ) : rehearsals.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Репетицій ще немає" />
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {[...rehearsals]
                .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))
                .map((r) => {
                  const c = findConflicts(r, rehearsals, actors);
                  return (
                    <li key={r.id}>
                      <button type="button" onClick={() => setParams({ id: r.id })} className={cx('flex w-full items-center gap-3 px-3 py-2.5 text-left', sel?.id === r.id ? 'bg-surface' : 'hover:bg-surface/50')}>
                        <span className="w-32 shrink-0 text-[13px]">
                          {fmtDate(r.date)}
                          <span className="block text-[11.5px] text-text-3">
                            {fmtWeekday(r.date)} {r.start}–{r.end}
                          </span>
                        </span>
                        <span className="min-w-0 flex-1 truncate">{r.objectives || REHEARSAL_KIND[r.kind]}</span>
                        {c.length > 0 && <AlertTriangle size={14} className="text-warning" aria-label="Є конфлікти" />}
                        <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                      </button>
                    </li>
                  );
                })}
            </ul>
          )}
        </div>
        <div>
          {sel ? (
            <RehearsalEditor key={sel.id} r={sel} all={rehearsals} actors={actors} characters={characters} productionTitle={production.title} productionId={production.id} onClose={() => setParams({})} />
          ) : (
            <div className="rounded-lg border border-dashed border-border p-5 text-[13px] text-text-3">Оберіть репетицію в календарі або створіть нову. Подвійний клік по дню календаря створює репетицію на цю дату.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function MonthCalendar({
  month,
  setMonth,
  rehearsals,
  actors,
  selected,
  onSelect,
  onCreate,
}: {
  month: { y: number; m: number };
  setMonth: (m: { y: number; m: number }) => void;
  rehearsals: Rehearsal[];
  actors: Actor[];
  selected?: string;
  onSelect: (id: string) => void;
  onCreate: (d: string) => void;
}) {
  const first = new Date(month.y, month.m, 1);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const days = new Date(month.y, month.m + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(offset).fill(null), ...Array.from({ length: days }, (_, i) => `${month.y}-${String(month.m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const today = todayIso();
  const unavailableByDate = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of actors) for (const u of a.unavailable) m.set(u.date, [...(m.get(u.date) ?? []), a.name]);
    return m;
  }, [actors]);
  const title = new Intl.DateTimeFormat('uk-UA', { month: 'long', year: 'numeric' }).format(first);
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <IconButton icon={ChevronLeft} label="Попередній місяць" onClick={() => setMonth(month.m === 0 ? { y: month.y - 1, m: 11 } : { y: month.y, m: month.m - 1 })} />
        <h2 className="min-w-44 text-center font-display text-lg capitalize">{title}</h2>
        <IconButton icon={ChevronRight} label="Наступний місяць" onClick={() => setMonth(month.m === 11 ? { y: month.y + 1, m: 0 } : { y: month.y, m: month.m + 1 })} />
        <Button size="sm" variant="ghost" onClick={() => setMonth({ y: new Date().getFullYear(), m: new Date().getMonth() })}>
          Сьогодні
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border" role="grid" aria-label={`Календар: ${title}`}>
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map((d) => (
          <div key={d} className="bg-bg-2 px-2 py-1 text-center text-[11px] uppercase tracking-wide text-text-3" role="columnheader">
            {d}
          </div>
        ))}
        {cells.map((d, i) => {
          const rs = d ? rehearsals.filter((r) => r.date === d).sort((a, b) => a.start.localeCompare(b.start)) : [];
          const un = d ? unavailableByDate.get(d) : undefined;
          return (
            <div key={i} role="gridcell" className={cx('min-h-24 bg-bg p-1', !d && 'bg-bg-2/40')} onDoubleClick={() => d && onCreate(d)}>
              {d && (
                <>
                  <div className="flex items-center justify-between">
                    <span className={cx('text-[12px]', d === today ? 'rounded bg-accent px-1.5 text-[#F1EDE6]' : 'text-text-3')}>{Number(d.slice(8))}</span>
                    {un && <span className="h-1.5 w-1.5 rounded-full bg-danger" title={`Недоступні: ${un.join(', ')}`} aria-label={`Недоступні: ${un.join(', ')}`} />}
                  </div>
                  <div className="mt-1 space-y-0.5">
                    {rs.map((r) => {
                      const conflict = findConflicts(r, rehearsals, actors).length > 0;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onSelect(r.id)}
                          className={cx(
                            'block w-full truncate rounded px-1 py-0.5 text-left text-[11px]',
                            r.status === 'cancelled' ? 'text-text-3 line-through' : r.status === 'done' ? 'bg-success/20' : 'bg-accent-soft',
                            selected === r.id && 'ring-1 ring-text-2',
                            conflict && 'border-l-2 border-warning',
                          )}
                        >
                          {r.start} {r.objectives || REHEARSAL_KIND[r.kind]}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[12px] text-text-3">Червона крапка — хтось з акторів недоступний. Жовта смуга — конфлікт розкладу.</p>
    </div>
  );
}

function reportHtml(r: Rehearsal, actors: Actor[], title: string, kind: 'plan' | 'report'): string {
  const name = (id: string) => actors.find((a) => a.id === id)?.name ?? '—';
  const para = (label: string, text: string) => (text.trim() ? `<h3>${label}</h3><p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>` : '');
  return `<h1>${escapeHtml(title)}</h1><h2>${kind === 'plan' ? 'План репетиції' : 'Звіт про репетицію'}</h2>
<p class="muted">${fmtDate(r.date)}, ${r.start}–${r.end}${r.place ? ` · ${escapeHtml(r.place)}` : ''} · ${REHEARSAL_KIND[r.kind]}</p>
${para('Цілі', r.objectives)}${para('Сцени', [r.scenes, ...r.blockRefs.map((b) => b.label)].filter(Boolean).join('\n'))}
<h3>Учасники</h3><table><tr><th>Актор</th>${kind === 'report' ? '<th>Відвідування</th>' : ''}</tr>${r.requiredActorIds
    .map((id) => `<tr><td>${escapeHtml(name(id))}</td>${kind === 'report' ? `<td>${r.attendance[id] ? MARK[r.attendance[id]!] : '—'}</td>` : ''}</tr>`)
    .join('')}</table>
${kind === 'report' ? para('Нотатки', r.notes) + para('Спостереження режисера', r.observations) + para('Виявлені проблеми', r.problems) + para('Завдання до наступної репетиції', r.nextAssignments) : ''}`;
}

function reportMarkdown(r: Rehearsal, actors: Actor[], title: string): string {
  const name = (id: string) => actors.find((a) => a.id === id)?.name ?? '—';
  const sec = (l: string, t: string) => (t.trim() ? `\n## ${l}\n\n${t.trim()}\n` : '');
  return `# ${title}: звіт про репетицію\n\n${fmtDate(r.date)}, ${r.start}–${r.end}${r.place ? ` · ${r.place}` : ''} · ${REHEARSAL_KIND[r.kind]}\n${sec('Цілі', r.objectives)}${sec('Сцени', [r.scenes, ...r.blockRefs.map((b) => b.label)].filter(Boolean).join('\n'))}\n## Учасники\n\n${r.requiredActorIds
    .map((id) => `- ${name(id)}: ${r.attendance[id] ? MARK[r.attendance[id]!] : '—'}`)
    .join('\n')}\n${sec('Нотатки', r.notes)}${sec('Спостереження режисера', r.observations)}${sec('Виявлені проблеми', r.problems)}${sec('Завдання до наступної репетиції', r.nextAssignments)}`;
}

function RehearsalEditor({
  r,
  all,
  actors,
  characters,
  productionTitle,
  productionId,
  onClose,
}: {
  r: Rehearsal;
  all: Rehearsal[];
  actors: Actor[];
  characters: Character[];
  productionTitle: string;
  productionId: string;
  onClose: () => void;
}) {
  const [pick, setPick] = useState(false);
  const p = (patch: Partial<Rehearsal>) => void db.rehearsals.update(r.id, { ...patch, updatedAt: nowIso() });
  const conflicts = findConflicts(r, all, actors);
  const rolesOf = (aid: string) => characters.filter((c) => c.actorId === aid || c.altActorIds.includes(aid)).map((c) => c.name);
  return (
    <article className="fade-in rounded-lg border border-border bg-bg-2 p-4">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="flex-1 font-display text-lg">
          {fmtDate(r.date)} <span className="text-text-3">· {fmtWeekday(r.date)}</span>
        </h2>
        <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
        <IconButton icon={X} label="Закрити" onClick={onClose} />
      </div>
      {conflicts.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-[12.5px] text-warning" role="alert">
          {conflicts.map((c, i) => (
            <li key={i} className="flex gap-1.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {c}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Field label="Дата">
          <input type="date" className="field" value={r.date} onChange={(e) => e.target.value && p({ date: e.target.value })} />
        </Field>
        <Field label="Початок">
          <input type="time" className="field" value={r.start} onChange={(e) => p({ start: e.target.value })} />
        </Field>
        <Field label="Кінець">
          <input type="time" className="field" value={r.end} onChange={(e) => p({ end: e.target.value })} />
        </Field>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Field label="Вид">
          <Select ariaLabel="Вид репетиції" value={r.kind} options={Object.entries(REHEARSAL_KIND) as [Rehearsal['kind'], string][]} onChange={(v) => p({ kind: v })} />
        </Field>
        <Field label="Місце">
          <TextInput value={r.place} onCommit={(v) => p({ place: v })} placeholder="Зала, аудиторія…" />
        </Field>
      </div>
      <Field label="Цілі репетиції" className="mt-3">
        <TextInput multiline value={r.objectives} onCommit={(v) => p({ objectives: v })} />
      </Field>
      <Field label="Сцени" className="mt-3">
        <TextInput value={r.scenes} onCommit={(v) => p({ scenes: v })} placeholder="напр. Дія 1, сцени 2–3" />
      </Field>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {r.blockRefs.map((b) => (
          <span key={b.blockId} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[12px]">
            <a href={`#/script?block=${b.blockId}`} className="max-w-48 truncate hover:underline">
              {b.label}
            </a>
            <button type="button" aria-label="Прибрати" onClick={() => p({ blockRefs: r.blockRefs.filter((x) => x.blockId !== b.blockId) })}>
              <X size={11} />
            </button>
          </span>
        ))}
        <Button size="sm" variant="ghost" icon={Link2} onClick={() => setPick(true)}>
          Фрагмент тексту
        </Button>
      </div>
      <div className="mt-4">
        <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-text-3">Потрібні актори {r.status !== 'planned' && '· відвідування'}</div>
        {actors.length === 0 && <p className="text-[12.5px] text-text-3">Додайте акторів у модулі «Персонажі» → «Актори».</p>}
        <ul className="space-y-1">
          {actors.map((a) => {
            const on = r.requiredActorIds.includes(a.id);
            const unavailable = a.unavailable.some((u) => u.date === r.date);
            return (
              <li key={a.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={on}
                  aria-label={`Потрібен ${a.name}`}
                  onChange={() => p({ requiredActorIds: on ? r.requiredActorIds.filter((x) => x !== a.id) : [...r.requiredActorIds, a.id] })}
                />
                <span className={cx('flex-1 text-[13.5px]', unavailable && 'text-danger')}>
                  {a.name}
                  {rolesOf(a.id).length > 0 && <span className="ml-1 text-[12px] text-text-3">({rolesOf(a.id).join(', ')})</span>}
                </span>
                {on && r.status !== 'planned' && (
                  <select
                    className="field !h-7 !w-40 !py-0 text-[12px]"
                    aria-label={`Відвідування: ${a.name}`}
                    value={r.attendance[a.id] ?? ''}
                    onChange={(e) => p({ attendance: { ...r.attendance, [a.id]: e.target.value as AttendanceMark } })}
                  >
                    <option value="">—</option>
                    {Object.entries(MARK).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {r.status === 'planned' ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="primary"
            icon={CheckCircle2}
            onClick={() => {
              p({ status: 'done', attendance: Object.fromEntries(r.requiredActorIds.map((id) => [id, r.attendance[id] ?? 'present'])) });
              toast('Репетицію позначено проведеною. Заповніть підсумки.');
            }}
          >
            Провести / завершити
          </Button>
          <Button onClick={() => p({ status: 'cancelled' })}>Скасувати репетицію</Button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <Field label="Нотатки">
            <TextInput multiline value={r.notes} onCommit={(v) => p({ notes: v })} />
          </Field>
          <Field label="Спостереження режисера">
            <TextInput multiline value={r.observations} onCommit={(v) => p({ observations: v })} />
          </Field>
          <Field label="Виявлені проблеми" hint="Кожен рядок — окрема проблема; вони з’являються в огляді.">
            <TextInput multiline value={r.problems} onCommit={(v) => p({ problems: v })} />
          </Field>
          <Field label="Завдання до наступної репетиції" hint="Кожен рядок — окреме завдання.">
            <TextInput multiline value={r.nextAssignments} onCommit={(v) => p({ nextAssignments: v })} />
          </Field>
          <Button size="sm" variant="ghost" onClick={() => p({ status: 'planned' })}>
            Повернути в заплановані
          </Button>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
        <Button size="sm" icon={Printer} onClick={() => printHtml(`План репетиції ${r.date}`, reportHtml(r, actors, productionTitle, 'plan'))}>
          План (друк / PDF)
        </Button>
        <Button size="sm" icon={Printer} onClick={() => printHtml(`Звіт ${r.date}`, reportHtml(r, actors, productionTitle, 'report'))}>
          Звіт (друк / PDF)
        </Button>
        <Button size="sm" icon={FileDown} onClick={() => downloadText(reportMarkdown(r, actors, productionTitle), `Звіт-репетиція-${r.date}.md`, 'text/markdown;charset=utf-8')}>
          Звіт .md
        </Button>
        <IconButton
          icon={Trash2}
          label="Видалити репетицію"
          className="ml-auto"
          onClick={async () => {
            if (await confirmAction('Видалити репетицію?', 'Репетицію з нотатками й відвідуванням буде видалено.', { confirmLabel: 'Видалити' })) {
              await db.rehearsals.delete(r.id);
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
        exclude={r.blockRefs.map((b) => b.blockId)}
        onPick={async (l) => {
          const versions = await db.scriptVersions.where('productionId').equals(productionId).toArray();
          const v = versions.find((x) => x.blocks.some((b) => b.id === l.id));
          p({ blockRefs: [...r.blockRefs, { versionId: v?.id ?? '', blockId: l.id, label: l.label }] });
        }}
      />
    </article>
  );
}
