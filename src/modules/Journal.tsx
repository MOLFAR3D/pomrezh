import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Gavel, NotebookPen, Plus, Trash2, X, ArrowRightLeft, Printer } from 'lucide-react';
import { db } from '../db/db';
import { useProduction, useRows } from '../app/hooks';
import { nowIso, todayIso, uid } from '../db/repo';
import type { Decision, DecisionStatus, JournalEntry, JournalKind } from '../db/types';
import { Badge, Button, EmptyState, Field, IconButton, PageHeader, Select, TagInput, Tabs, TextInput, confirmAction, cx, toast } from '../ui/kit';
import { RichText } from '../ui/RichText';
import { LinkList } from '../ui/LinkPicker';
import { fmtDate, fmtDateTime } from '../lib/format';
import { htmlToText, escapeHtml, sanitizeHtml } from '../lib/sanitize';
import { printHtml } from '../lib/download';

export const JOURNAL_KIND: Record<JournalKind, string> = {
  discovery: 'Творче відкриття',
  question: 'Питання',
  problem: 'Проблема',
  failed: 'Невдалий експеримент',
  observation: 'Спостереження з репетиції',
  reflection: 'Особисті роздуми',
  idea: 'Нова ідея',
  decision: 'Рішення',
};

export const DECISION_STATUS: Record<DecisionStatus, [string, 'neutral' | 'success' | 'warning' | 'danger']> = {
  proposed: ['Запропоноване', 'neutral'],
  approved: ['Затверджене', 'success'],
  rejected: ['Відхилене', 'danger'],
  superseded: ['Замінене', 'warning'],
};

export default function Journal() {
  const { production } = useProduction();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'decisions' ? 'decisions' : 'journal';
  if (!production) return <div className="p-8 text-text-3">Завантаження…</div>;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
      <PageHeader eyebrow="Хроніка роботи" title="Журнал і рішення" subtitle="Записуйте відкриття, сумніви й невдачі. Остаточні рішення фіксуйте в реєстрі з причинами й альтернативами." />
      <Tabs
        tabs={[
          ['journal', 'Режисерський журнал'],
          ['decisions', 'Реєстр рішень'],
        ]}
        value={tab}
        onChange={(t) => setParams({ tab: t })}
      />
      {tab === 'journal' ? <JournalView productionId={production.id} productionTitle={production.title} /> : <DecisionsView productionId={production.id} />}
    </div>
  );
}

export async function createDecision(productionId: string, init: Partial<Decision> = {}): Promise<Decision> {
  const d: Decision = {
    id: uid(),
    productionId,
    title: 'Нове рішення',
    decision: '',
    rationale: '',
    alternatives: '',
    date: todayIso(),
    status: 'proposed',
    links: [],
    revisions: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
    ...init,
  };
  await db.decisions.add(d);
  return d;
}

function JournalView({ productionId, productionTitle }: { productionId: string; productionTitle: string }) {
  const entries = useRows<JournalEntry>('journal', productionId) ?? [];
  const [params, setParams] = useSearchParams();
  const [kind, setKind] = useState<JournalKind | 'all'>('all');
  const [tag, setTag] = useState('');
  const [q, setQ] = useState('');
  const sel = entries.find((e) => e.id === params.get('entry'));
  const tags = useMemo(() => [...new Set(entries.flatMap((e) => e.tags))].sort(), [entries]);
  const list = entries
    .filter((e) => (kind === 'all' || e.kind === kind) && (!tag || e.tags.includes(tag)) && (!q || `${e.title} ${htmlToText(e.body)}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));

  const create = async () => {
    const e: JournalEntry = { id: uid(), productionId, date: todayIso(), kind: kind === 'all' ? 'reflection' : kind, title: '', body: '', tags: [], links: [], createdAt: nowIso(), updatedAt: nowIso() };
    await db.journal.add(e);
    setParams({ entry: e.id });
  };
  const print = () =>
    printHtml(
      `${productionTitle} — журнал`,
      `<h1>${escapeHtml(productionTitle)}: режисерський журнал</h1>${[...list]
        .reverse()
        .map((e) => `<h3>${fmtDate(e.date)} · ${JOURNAL_KIND[e.kind]}${e.title ? ' · ' + escapeHtml(e.title) : ''}</h3>${sanitizeHtml(e.body)}`)
        .join('')}`,
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <div>
        <div className="mb-2 flex gap-2">
          <Button variant="primary" icon={Plus} onClick={create}>
            Запис
          </Button>
          <IconButton icon={Printer} label="Друк журналу" onClick={print} />
        </div>
        <input className="field mb-2" placeholder="Пошук у журналі" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Пошук у журналі" />
        <div className="mb-3 flex gap-2">
          <select className="field !h-8 !py-0 text-[12.5px]" value={kind} onChange={(e) => setKind(e.target.value as JournalKind | 'all')} aria-label="Тип запису">
            <option value="all">Усі типи</option>
            {Object.entries(JOURNAL_KIND).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          {tags.length > 0 && (
            <select className="field !h-8 !py-0 text-[12.5px]" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Тег">
              <option value="">Усі теги</option>
              {tags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          )}
        </div>
        {list.length === 0 ? (
          <p className="text-[13px] text-text-3">Записів немає.</p>
        ) : (
          <ul className="space-y-0.5">
            {list.map((e, i) => (
              <li key={e.id}>
                {(i === 0 || list[i - 1]!.date !== e.date) && <div className="mt-3 px-2 text-[11px] font-semibold uppercase tracking-wide text-text-3">{fmtDate(e.date)}</div>}
                <button type="button" onClick={() => setParams({ entry: e.id })} className={cx('w-full rounded-md px-2 py-1.5 text-left', sel?.id === e.id ? 'bg-surface' : 'hover:bg-surface/60')}>
                  <span className="block truncate">{e.title || htmlToText(e.body).slice(0, 60) || 'Без назви'}</span>
                  <span className="text-[11.5px] text-text-3">{JOURNAL_KIND[e.kind]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {sel ? (
        <EntryEditor key={sel.id} e={sel} productionId={productionId} onClose={() => setParams({})} />
      ) : (
        <EmptyState icon={NotebookPen} title="Оберіть або створіть запис" text="Журнал — особистий простір. Він не передається помічнику ШІ, якщо ви явно не дозволите це в налаштуваннях контексту." />
      )}
    </div>
  );
}

function EntryEditor({ e, productionId, onClose }: { e: JournalEntry; productionId: string; onClose: () => void }) {
  const [, setParams] = useSearchParams();
  const p = (patch: Partial<JournalEntry>) => void db.journal.update(e.id, { ...patch, updatedAt: nowIso() });
  return (
    <article className="fade-in min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input type="date" className="field !w-40" value={e.date} onChange={(ev) => ev.target.value && p({ date: ev.target.value })} aria-label="Дата" />
        <Select ariaLabel="Тип запису" className="!w-56" value={e.kind} options={Object.entries(JOURNAL_KIND) as [JournalKind, string][]} onChange={(v) => p({ kind: v })} />
        {e.kind === 'decision' && (
          <Button
            size="sm"
            icon={Gavel}
            onClick={async () => {
              const d = await createDecision(productionId, { title: e.title || 'Рішення з журналу', decision: htmlToText(e.body), date: e.date, links: [{ kind: 'journal', id: e.id, label: e.title || e.date }] });
              toast('Рішення додано до реєстру як «запропоноване»');
              setParams({ tab: 'decisions', id: d.id });
            }}
          >
            До реєстру рішень
          </Button>
        )}
        <span className="ml-auto text-[12px] text-text-3">змінено {fmtDateTime(e.updatedAt)}</span>
        <IconButton
          icon={Trash2}
          label="Видалити запис"
          onClick={async () => {
            if (await confirmAction('Видалити запис?', 'Запис журналу буде видалено.', { confirmLabel: 'Видалити' })) {
              await db.journal.delete(e.id);
              onClose();
            }
          }}
        />
      </div>
      <TextInput value={e.title} onCommit={(v) => p({ title: v })} placeholder="Заголовок" ariaLabel="Заголовок запису" className="mb-3 font-display !text-[22px] !border-transparent !bg-transparent !px-0" />
      <div className="mb-3 field">
        <TagInput value={e.tags} onChange={(tags) => p({ tags })} />
      </div>
      <RichText docKey={e.id} value={e.body} placeholder="Що сталося, що ви помітили, що вирішили…" minHeight={260} onSave={(body) => p({ body })} ariaLabel="Текст запису" />
      <div className="mt-4">
        <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-text-3">Пов’язані матеріали</div>
        <LinkList productionId={productionId} links={e.links} selfId={e.id} onChange={(links) => p({ links })} />
      </div>
    </article>
  );
}

function DecisionsView({ productionId }: { productionId: string }) {
  const decisions = useRows<Decision>('decisions', productionId) ?? [];
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<DecisionStatus | 'all'>('all');
  const sel = decisions.find((d) => d.id === params.get('id'));
  const list = decisions.filter((d) => status === 'all' || d.status === status).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
      <div>
        <div className="mb-3 flex items-center gap-2">
          <Button variant="primary" icon={Plus} onClick={async () => setParams({ tab: 'decisions', id: (await createDecision(productionId)).id })}>
            Рішення
          </Button>
          <div className="ml-auto flex flex-wrap gap-1">
            {(['all', 'proposed', 'approved', 'rejected', 'superseded'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                aria-pressed={status === s}
                className={cx('rounded px-2 py-1 text-[12px]', status === s ? 'bg-surface text-text' : 'text-text-3 hover:text-text-2')}
              >
                {s === 'all' ? 'Усі' : DECISION_STATUS[s][0]} {s !== 'all' && `· ${decisions.filter((d) => d.status === s).length}`}
              </button>
            ))}
          </div>
        </div>
        {list.length === 0 ? (
          <EmptyState icon={Gavel} title="Рішень немає" text="Фіксуйте тут ключові художні й організаційні рішення: що вирішено, чому, і що розглядали натомість." />
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {list.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => setParams({ tab: 'decisions', id: d.id })} className={cx('flex w-full items-center gap-3 px-3 py-2.5 text-left', sel?.id === d.id ? 'bg-surface' : 'hover:bg-surface/50')}>
                  <span className="w-24 shrink-0 text-[12.5px] text-text-3">{fmtDate(d.date)}</span>
                  <span className={cx('min-w-0 flex-1 truncate', (d.status === 'rejected' || d.status === 'superseded') && 'text-text-3')}>{d.title}</span>
                  <Badge tone={DECISION_STATUS[d.status][1]}>{DECISION_STATUS[d.status][0]}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {sel && <DecisionEditor key={sel.id} d={sel} all={decisions} productionId={productionId} onClose={() => setParams({ tab: 'decisions' })} />}
    </div>
  );
}

function DecisionEditor({ d, all, productionId, onClose }: { d: Decision; all: Decision[]; productionId: string; onClose: () => void }) {
  /** Every substantive change appends the previous state to the revision history. */
  const p = (patch: Partial<Decision>) => {
    const substantive = (['title', 'decision', 'rationale', 'alternatives', 'status'] as const).some((k) => k in patch && patch[k] !== d[k]);
    void db.decisions.update(d.id, {
      ...patch,
      updatedAt: nowIso(),
      revisions: substantive ? [...d.revisions, { at: nowIso(), status: d.status, title: d.title, decision: d.decision, rationale: d.rationale, alternatives: d.alternatives }] : d.revisions,
    });
  };
  return (
    <article className="fade-in rounded-lg border border-border bg-bg-2 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Badge tone={DECISION_STATUS[d.status][1]}>{DECISION_STATUS[d.status][0]}</Badge>
        <span className="flex-1" />
        <IconButton
          icon={Trash2}
          label="Видалити рішення"
          onClick={async () => {
            if (await confirmAction('Видалити рішення?', 'Рішення та історію його редакцій буде видалено. Якщо воно просто втратило силу, краще позначте його «заміненим» або «відхиленим».', { confirmLabel: 'Видалити' })) {
              await db.decisions.delete(d.id);
              onClose();
            }
          }}
        />
        <IconButton icon={X} label="Закрити" onClick={onClose} />
      </div>
      <Field label="Що вирішено (коротко)">
        <TextInput value={d.title} onCommit={(v) => p({ title: v || 'Без назви' })} className="font-display !text-[17px]" />
      </Field>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Field label="Дата">
          <input type="date" className="field" value={d.date} onChange={(e) => e.target.value && p({ date: e.target.value })} />
        </Field>
        <Field label="Статус">
          <Select ariaLabel="Статус рішення" value={d.status} options={Object.entries(DECISION_STATUS).map(([k, v]) => [k as DecisionStatus, v[0]] as const)} onChange={(v) => p({ status: v })} />
        </Field>
      </div>
      {d.status === 'superseded' && (
        <Field label="Замінене рішенням" className="mt-3">
          <Select
            ariaLabel="Замінене рішенням"
            value={d.supersededBy ?? ''}
            options={[['', '—'] as const, ...all.filter((x) => x.id !== d.id).map((x) => [x.id, x.title] as const)]}
            onChange={(v) => p({ supersededBy: v || undefined })}
          />
        </Field>
      )}
      <Field label="Рішення докладно" className="mt-3">
        <TextInput multiline rows={4} value={d.decision} onCommit={(v) => p({ decision: v })} />
      </Field>
      <Field label="Чому (обґрунтування)" className="mt-3">
        <TextInput multiline rows={3} value={d.rationale} onCommit={(v) => p({ rationale: v })} />
      </Field>
      <Field label="Розглянуті альтернативи" className="mt-3">
        <TextInput multiline rows={3} value={d.alternatives} onCommit={(v) => p({ alternatives: v })} />
      </Field>
      <div className="mt-3">
        <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-text-3">Пов’язані матеріали</div>
        <LinkList productionId={productionId} links={d.links} selfId={d.id} onChange={(links) => p({ links })} />
      </div>
      {all.some((x) => x.supersededBy === d.id) && (
        <p className="mt-3 flex items-center gap-1 text-[12.5px] text-text-2">
          <ArrowRightLeft size={13} /> Замінює: {all.filter((x) => x.supersededBy === d.id).map((x) => x.title).join(', ')}
        </p>
      )}
      <details className="mt-4">
        <summary className="cursor-pointer text-[12.5px] text-text-3">Історія редакцій ({d.revisions.length})</summary>
        <ol className="mt-2 space-y-2">
          {[...d.revisions].reverse().map((r, i) => (
            <li key={i} className="rounded border border-border p-2 text-[12.5px]">
              <div className="text-text-3">
                {fmtDateTime(r.at)} · {DECISION_STATUS[r.status][0]}
              </div>
              <div className="font-medium">{r.title}</div>
              {r.decision && <div className="whitespace-pre-wrap text-text-2">{r.decision}</div>}
            </li>
          ))}
        </ol>
      </details>
    </article>
  );
}
