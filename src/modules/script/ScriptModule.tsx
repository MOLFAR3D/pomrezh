import { useEffect, useMemo, useRef, useState, type KeyboardEvent as RKE } from 'react';
import { useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Columns2,
  Download,
  FileText,
  History,
  Lock,
  MessageSquarePlus,
  PanelLeft,
  Pencil,
  Plus,
  Redo2,
  Scissors,
  Search,
  Trash2,
  Undo2,
  Link2,
  Drama,
  SlidersHorizontal,
  Flag,
  CalendarDays,
  FilePlus2,
} from 'lucide-react';
import { db } from '../../db/db';
import { useProduction, useRows } from '../../app/hooks';
import { nowIso, restoreRevision, uid } from '../../db/repo';
import type { Annotation, AnnotationKind, Blocking, BlockType, Cue, DramaticEvent, Rehearsal, Script, ScriptBlock, ScriptVersion } from '../../db/types';
import { Badge, Button, EmptyState, Field, IconButton, Modal, Select, cx, confirmAction, toast } from '../../ui/kit';
import { LinkList } from '../../ui/LinkPicker';
import { outline } from '../../lib/parseScript';
import { fmtDateTime } from '../../lib/format';
import { downloadText, safeFileName } from '../../lib/download';
import { ScriptImport } from './ScriptImport';
import { CompareView } from './CompareView';
import { deleteScript, deleteVersion, forkVersion, offsetIn, saveBlocks, versionLabel } from './scriptOps';

export const ANNOTATION_KINDS: Record<AnnotationKind, [string, string]> = {
  note: ['Нотатка режисера', '#C29A57'],
  actor_task: ['Завдання актору', '#56866A'],
  subtext: ['Підтекст', '#8A79B8'],
  highlight: ['Виділення', '#91435A'],
  decision: ['Режисерське рішення', '#4F86B0'],
  question: ['Питання', '#B65B60'],
};

export const BLOCK_TYPES: readonly (readonly [BlockType, string])[] = [
  ['act', 'Дія / акт'],
  ['scene', 'Сцена / ява'],
  ['character', 'Ім’я персонажа'],
  ['dialogue', 'Репліка'],
  ['direction', 'Ремарка'],
  ['text', 'Текст'],
];

export default function ScriptModule() {
  const { production } = useProduction();
  const scripts = useRows<Script>('scripts', production?.id);
  const versions = useRows<ScriptVersion>('scriptVersions', production?.id);
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);

  if (!production || !scripts || !versions) return <div className="p-8 text-text-3">Завантаження…</div>;

  const blockParam = params.get('block');
  let version = versions.find((v) => v.id === params.get('version'));
  if (!version && blockParam) version = versions.filter((v) => !v.isOriginal).find((v) => v.blocks.some((b) => b.id === blockParam));
  const script = scripts.find((s) => s.id === (version?.scriptId ?? params.get('script'))) ?? scripts[0];
  const scriptVersions = versions.filter((v) => v.scriptId === script?.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!version || version.scriptId !== script?.id) version = scriptVersions.find((v) => !v.isOriginal) ?? scriptVersions[0];

  if (scripts.length === 0 || adding || !script || !version) {
    return (
      <div className="px-4 py-8 md:px-8">
        <ScriptImport
          productionId={production.id}
          onDone={(v) => {
            setAdding(false);
            setParams({ version: v.id });
          }}
        />
        {adding && (
          <div className="mx-auto mt-4 max-w-3xl text-right">
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Повернутися до тексту
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <ScriptWorkspace
      key={version.id}
      productionId={production.id}
      scripts={scripts}
      script={script}
      versions={scriptVersions}
      version={version}
      focusBlock={blockParam}
      onSelectVersion={(id) => setParams({ version: id })}
      onAddScript={() => setAdding(true)}
    />
  );
}

type Mode = 'read' | 'compare' | 'history';

function ScriptWorkspace({
  productionId,
  scripts,
  script,
  versions,
  version,
  focusBlock,
  onSelectVersion,
  onAddScript,
}: {
  productionId: string;
  scripts: Script[];
  script: Script;
  versions: ScriptVersion[];
  version: ScriptVersion;
  focusBlock: string | null;
  onSelectVersion: (id: string) => void;
  onAddScript: () => void;
}) {
  const [mode, setMode] = useState<Mode>('read');
  const [showOutline, setShowOutline] = useState(true);
  const [query, setQuery] = useState('');
  const [matchIdx, setMatchIdx] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [sel, setSel] = useState<{ blockId: string; start: number; end: number; quote: string; x: number; y: number } | null>(null);
  const [annDraft, setAnnDraft] = useState<{ blockId: string; start?: number; end?: number; quote: string } | null>(null);
  const [activeAnn, setActiveAnn] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<AnnotationKind | 'all'>('all');
  const [newVersionOpen, setNewVersionOpen] = useState(false);
  const undoStack = useRef<ScriptBlock[][]>([]);
  const redoStack = useRef<ScriptBlock[][]>([]);
  const [, force] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const readOnly = version.isOriginal;
  const blocks = version.blocks;

  const annotations = useLiveQuery(() => db.annotations.where('versionId').equals(version.id).toArray(), [version.id]) ?? [];
  const refs = useLiveQuery(async () => {
    const by = <T,>(t: string) => db.table(t).where('productionId').equals(productionId).toArray() as Promise<T[]>;
    const [cues, blockings, events, rehearsals] = await Promise.all([by<Cue>('cues'), by<Blocking>('blockings'), by<DramaticEvent>('events'), by<Rehearsal>('rehearsals')]);
    const map = new Map<string, { cues: number; blockings: number; events: number; rehearsals: number }>();
    const inc = (id: string | undefined, k: 'cues' | 'blockings' | 'events' | 'rehearsals') => {
      if (!id) return;
      const m = map.get(id) ?? { cues: 0, blockings: 0, events: 0, rehearsals: 0 };
      m[k]++;
      map.set(id, m);
    };
    cues.forEach((c) => inc(c.blockRef?.blockId, 'cues'));
    blockings.forEach((b) => inc(b.blockRef?.blockId, 'blockings'));
    events.forEach((e) => inc(e.blockId, 'events'));
    rehearsals.forEach((r) => r.blockRefs.forEach((br) => inc(br.blockId, 'rehearsals')));
    return map;
  }, [productionId]);

  const annByBlock = useMemo(() => {
    const m = new Map<string, Annotation[]>();
    for (const a of annotations) m.set(a.blockId, [...(m.get(a.blockId) ?? []), a]);
    return m;
  }, [annotations]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return blocks.filter((b) => b.text.toLowerCase().includes(q)).map((b) => b.id);
  }, [query, blocks]);

  const scrollTo = (id: string) => {
    document.getElementById(`blk-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  useEffect(() => {
    if (focusBlock) setTimeout(() => scrollTo(focusBlock), 150);
  }, [focusBlock]);

  const commit = async (next: ScriptBlock[]) => {
    undoStack.current.push(blocks);
    if (undoStack.current.length > 100) undoStack.current.shift();
    redoStack.current = [];
    await saveBlocks(version, next);
    force((n) => n + 1);
  };
  const undo = async () => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(blocks);
    await saveBlocks(version, prev);
    force((n) => n + 1);
  };
  const redo = async () => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(blocks);
    await saveBlocks(version, next);
    force((n) => n + 1);
  };

  const updateBlock = async (id: string, patch: Partial<ScriptBlock>) => {
    const next = blocks.map((b) => (b.id === id ? { ...b, ...patch } : b));
    await commit(next);
    // Keep text-range annotations anchored when the block text changes.
    if (patch.text !== undefined) {
      for (const a of annByBlock.get(id) ?? []) {
        if (a.start === undefined) continue;
        const i = patch.text.indexOf(a.quote);
        if (i >= 0) await db.annotations.update(a.id, { start: i, end: i + a.quote.length });
        else await db.annotations.update(a.id, { start: undefined, end: undefined, text: `${a.text}\n[Позначений фрагмент змінено: «${a.quote}»]`.trim() });
      }
    }
  };

  const insertAfter = async (id: string | null, type: BlockType = 'dialogue') => {
    const nb: ScriptBlock = { id: uid(), type, text: '' };
    const i = id ? blocks.findIndex((b) => b.id === id) : blocks.length - 1;
    const next = [...blocks.slice(0, i + 1), nb, ...blocks.slice(i + 1)];
    await commit(next);
    setEditing(nb.id);
  };

  const removeBlock = async (b: ScriptBlock) => {
    const anns = annByBlock.get(b.id) ?? [];
    if (anns.length && !(await confirmAction('Видалити блок?', `До блоку прикріплено позначок: ${anns.length}. Вони будуть видалені разом з ним у цій версії.`, { confirmLabel: 'Видалити' }))) return;
    await commit(blocks.filter((x) => x.id !== b.id));
    for (const a of anns) await db.annotations.delete(a.id);
  };

  const moveBlock = async (id: string, dir: -1 | 1) => {
    const i = blocks.findIndex((b) => b.id === id);
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j]!, next[i]!];
    await commit(next);
  };

  const onMouseUp = () => {
    const s = window.getSelection();
    if (!s || s.isCollapsed || s.rangeCount === 0) return setSel(null);
    const range = s.getRangeAt(0);
    const startEl = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement) as HTMLElement | null;
    const endEl = (range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement) as HTMLElement | null;
    const host = startEl?.closest<HTMLElement>('[data-block-text]');
    if (!host || host !== endEl?.closest('[data-block-text]')) return setSel(null);
    const start = offsetIn(host, range.startContainer, range.startOffset);
    const end = offsetIn(host, range.endContainer, range.endOffset);
    if (end <= start) return setSel(null);
    const rect = range.getBoundingClientRect();
    const blockId = host.dataset.blockText!;
    const text = blocks.find((b) => b.id === blockId)?.text ?? '';
    setSel({ blockId, start, end, quote: text.slice(start, end), x: rect.left + rect.width / 2, y: rect.top });
  };

  const onKeyDown = (e: RKE) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !readOnly) {
      e.preventDefault();
      void (e.shiftKey ? redo() : undo());
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !readOnly) {
      e.preventDefault();
      void redo();
    }
  };

  const toc = outline(blocks);
  const visibleAnns = annotations
    .filter((a) => kindFilter === 'all' || a.kind === kindFilter)
    .sort((a, b) => blocks.findIndex((x) => x.id === a.blockId) - blocks.findIndex((x) => x.id === b.blockId) || (a.start ?? 0) - (b.start ?? 0));

  const exportStage = () => {
    const lines = blocks.filter((b) => !b.cut).map((b) => b.text);
    downloadText(lines.join('\n\n'), `${safeFileName(script.title)} — ${safeFileName(version.name)}.txt`);
  };

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <IconButton icon={PanelLeft} label="Зміст" active={showOutline} onClick={() => setShowOutline(!showOutline)} className="hidden md:inline-flex" />
        {scripts.length > 1 && (
          <Select
            ariaLabel="Текст"
            className="!w-44"
            value={script.id}
            options={scripts.map((s) => [s.id, s.title] as const)}
            onChange={(id) => {
              window.location.hash = `#/script?script=${id}`;
            }}
          />
        )}
        <Select ariaLabel="Версія тексту" className="!w-52" value={version.id} options={versions.map((v) => [v.id, versionLabel(v)] as const)} onChange={onSelectVersion} />
        <Button size="sm" icon={Copy} onClick={() => setNewVersionOpen(true)}>
          Нова версія
        </Button>
        <div className="mx-1 h-5 w-px bg-border" />
        <div className="flex items-center gap-1 rounded-md border border-border bg-bg-2 px-2">
          <Search size={13} className="text-text-3" aria-hidden />
          <input
            className="h-7 w-40 bg-transparent text-[13px] outline-none placeholder:text-text-3"
            placeholder="Пошук у тексті"
            aria-label="Пошук у тексті"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setMatchIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length) {
                const i = (matchIdx + (e.shiftKey ? -1 : 1) + matches.length) % matches.length;
                setMatchIdx(i);
                scrollTo(matches[i]!);
              }
            }}
          />
          {query.trim().length >= 2 && <span className="text-[11.5px] text-text-3">{matches.length ? `${matchIdx + 1}/${matches.length}` : '0'}</span>}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {!readOnly && (
            <>
              <IconButton icon={Undo2} label="Скасувати (Ctrl+Z)" disabled={!undoStack.current.length} onClick={() => void undo()} />
              <IconButton icon={Redo2} label="Повторити (Ctrl+Y)" disabled={!redoStack.current.length} onClick={() => void redo()} />
            </>
          )}
          <IconButton icon={Columns2} label="Порівняти версії" active={mode === 'compare'} onClick={() => setMode(mode === 'compare' ? 'read' : 'compare')} />
          <IconButton icon={History} label="Історія змін" active={mode === 'history'} onClick={() => setMode(mode === 'history' ? 'read' : 'history')} />
          <IconButton icon={Download} label="Експорт сценічної версії (TXT, без скорочень)" onClick={exportStage} />
          <IconButton icon={FilePlus2} label="Імпортувати ще один текст" onClick={onAddScript} />
        </div>
      </div>

      {mode === 'compare' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          <CompareView versions={versions} initialRight={version.id} />
        </div>
      ) : mode === 'history' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          <HistoryView version={version} script={script} onDeleted={() => onSelectVersion(versions.find((v) => v.id !== version.id)?.id ?? '')} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {showOutline && (
            <nav className="hidden w-60 shrink-0 overflow-y-auto border-r border-border p-3 md:block" aria-label="Зміст тексту">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-text-3">Зміст</div>
              {toc.length === 0 && <p className="text-[12.5px] text-text-3">Дій і сцен не виявлено. Позначте блоки як «Дія» або «Сцена».</p>}
              <ul className="space-y-0.5">
                {toc.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => scrollTo(t.id)}
                      className={cx('block w-full truncate rounded px-2 py-1 text-left text-[13px] hover:bg-surface', t.type === 'act' ? 'font-semibold text-text' : 'pl-4 text-text-2')}
                    >
                      {t.text}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div className="min-w-0 flex-1 overflow-y-auto" ref={containerRef} onMouseUp={onMouseUp} tabIndex={-1}>
            <div className="mx-auto max-w-3xl px-4 py-6 md:px-10">
              <div className="mb-6">
                <h1 className="font-display text-[26px]">{script.title}</h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-text-3">
                  <span>
                    Імпорт: {script.originalFileName} · {fmtDateTime(script.importedAt)}
                  </span>
                  {readOnly ? (
                    <Badge tone="warning">
                      <Lock size={11} /> Оригінал захищено від змін — створіть версію для правок
                    </Badge>
                  ) : (
                    <Badge tone="accent">Редагована версія</Badge>
                  )}
                  <span>Виділіть фрагмент тексту, щоб додати позначку.</span>
                </div>
              </div>
              {blocks.length === 0 && (
                <EmptyState icon={FileText} title="Версія порожня" action={!readOnly && <Button onClick={() => void insertAfter(null, 'text')}>Додати блок</Button>} />
              )}
              {blocks.map((b) => (
                <BlockRow
                  key={b.id}
                  block={b}
                  readOnly={readOnly}
                  annotations={annByBlock.get(b.id) ?? []}
                  refs={refs?.get(b.id)}
                  isMatch={matches.includes(b.id)}
                  isCurrentMatch={matches[matchIdx] === b.id}
                  isFocus={focusBlock === b.id}
                  editing={editing === b.id}
                  activeAnn={activeAnn}
                  onEdit={() => setEditing(b.id)}
                  onEndEdit={(text) => {
                    setEditing(null);
                    if (text !== b.text) void updateBlock(b.id, { text });
                  }}
                  onType={(type) => void updateBlock(b.id, { type })}
                  onCut={() => void updateBlock(b.id, { cut: !b.cut })}
                  onInsert={() => void insertAfter(b.id)}
                  onDelete={() => void removeBlock(b)}
                  onMove={(d) => void moveBlock(b.id, d)}
                  onAnnotate={() => setAnnDraft({ blockId: b.id, quote: b.text.slice(0, 120) })}
                  onAnnClick={(id) => {
                    setActiveAnn(id);
                    document.getElementById(`ann-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                />
              ))}
              {!readOnly && blocks.length > 0 && (
                <div className="mt-4">
                  <Button size="sm" variant="ghost" icon={Plus} onClick={() => void insertAfter(blocks.at(-1)!.id, 'text')}>
                    Додати блок у кінець
                  </Button>
                </div>
              )}
            </div>
          </div>
          <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-border p-3 lg:block" aria-label="Позначки">
            <div className="mb-2 flex items-center gap-2">
              <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-text-3">Позначки · {annotations.length}</span>
              <select className="field !h-7 !w-36 !py-0 text-[12px]" aria-label="Фільтр позначок" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as AnnotationKind | 'all')}>
                <option value="all">Усі</option>
                {Object.entries(ANNOTATION_KINDS).map(([k, [l]]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            {visibleAnns.length === 0 && <p className="text-[12.5px] text-text-3">Позначок ще немає. Виділіть фрагмент тексту або скористайтеся кнопкою позначки біля блоку.</p>}
            <ul className="space-y-2">
              {visibleAnns.map((a) => (
                <AnnotationCard key={a.id} a={a} productionId={productionId} active={activeAnn === a.id} onFocus={() => (setActiveAnn(a.id), scrollTo(a.blockId))} />
              ))}
            </ul>
          </aside>
        </div>
      )}

      {sel && mode === 'read' && (
        <div className="no-print fixed z-30 -translate-x-1/2 -translate-y-full" style={{ left: sel.x, top: sel.y - 6 }}>
          <Button
            size="sm"
            variant="primary"
            icon={MessageSquarePlus}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setAnnDraft({ blockId: sel.blockId, start: sel.start, end: sel.end, quote: sel.quote });
              setSel(null);
              window.getSelection()?.removeAllRanges();
            }}
          >
            Позначка
          </Button>
        </div>
      )}

      <AnnotationDialog
        draft={annDraft}
        onClose={() => setAnnDraft(null)}
        onSave={async (kind, text) => {
          if (!annDraft) return;
          const a: Annotation = {
            id: uid(),
            productionId,
            scriptId: script.id,
            versionId: version.id,
            blockId: annDraft.blockId,
            start: annDraft.start,
            end: annDraft.end,
            quote: annDraft.quote,
            kind,
            color: ANNOTATION_KINDS[kind][1],
            text,
            links: [],
            createdAt: nowIso(),
            updatedAt: nowIso(),
          };
          await db.annotations.add(a);
          setAnnDraft(null);
          setActiveAnn(a.id);
          toast('Позначку збережено', 'success');
        }}
      />
      <NewVersionDialog
        open={newVersionOpen}
        from={version}
        onClose={() => setNewVersionOpen(false)}
        onCreated={(v) => {
          setNewVersionOpen(false);
          onSelectVersion(v.id);
        }}
      />
    </div>
  );
}

function segments(text: string, anns: Annotation[]) {
  const ranged = anns.filter((a) => a.start !== undefined && a.end !== undefined && a.end! <= text.length);
  if (!ranged.length) return [{ text, anns: [] as Annotation[] }];
  const cuts = new Set<number>([0, text.length]);
  ranged.forEach((a) => (cuts.add(a.start!), cuts.add(a.end!)));
  const pts = [...cuts].sort((a, b) => a - b);
  const out: { text: string; anns: Annotation[] }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i]!;
    const e = pts[i + 1]!;
    out.push({ text: text.slice(s, e), anns: ranged.filter((a) => a.start! <= s && a.end! >= e) });
  }
  return out;
}

const BLOCK_STYLE: Record<BlockType, string> = {
  act: 'mt-8 mb-3 text-center font-display text-[20px] font-semibold uppercase tracking-[0.08em]',
  scene: 'mt-6 mb-2 text-center font-display text-[16px] font-semibold tracking-wide text-text',
  character: 'mt-3 text-center text-[13px] font-semibold uppercase tracking-[0.1em]',
  dialogue: 'font-display text-[16px] leading-[1.75]',
  direction: 'font-display italic text-[15px] text-text-2 pl-6',
  text: 'font-display text-[16px] leading-[1.75] text-text',
};

function BlockRow(props: {
  block: ScriptBlock;
  readOnly: boolean;
  annotations: Annotation[];
  refs?: { cues: number; blockings: number; events: number; rehearsals: number };
  isMatch: boolean;
  isCurrentMatch: boolean;
  isFocus: boolean;
  editing: boolean;
  activeAnn: string | null;
  onEdit: () => void;
  onEndEdit: (t: string) => void;
  onType: (t: BlockType) => void;
  onCut: () => void;
  onInsert: () => void;
  onDelete: () => void;
  onMove: (d: -1 | 1) => void;
  onAnnotate: () => void;
  onAnnClick: (id: string) => void;
}) {
  const { block: b, readOnly } = props;
  const [draft, setDraft] = useState(b.text);
  const blockAnns = props.annotations.filter((a) => a.start === undefined);
  return (
    <div
      id={`blk-${b.id}`}
      className={cx(
        'group relative -mx-3 rounded-md px-3 py-1 transition-colors',
        props.isCurrentMatch ? 'bg-warning/15' : props.isMatch ? 'bg-warning/5' : props.isFocus ? 'bg-accent-soft' : 'hover:bg-surface/40',
        b.cut && 'opacity-45',
      )}
    >
      {props.editing ? (
        <div>
          <textarea
            className="field font-display text-[15px]"
            autoFocus
            rows={Math.max(2, Math.ceil(draft.length / 70))}
            value={draft}
            aria-label="Текст блоку"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => props.onEndEdit(draft)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setDraft(b.text);
                props.onEndEdit(b.text);
              }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) props.onEndEdit(draft);
            }}
          />
          <div className="mt-1 text-[11.5px] text-text-3">Ctrl+Enter — зберегти · Esc — скасувати</div>
        </div>
      ) : (
        <div className={cx(BLOCK_STYLE[b.type], b.cut && 'line-through decoration-danger/70')}>
          <span data-block-text={b.id} className="whitespace-pre-wrap">
            {segments(b.text || ' ', props.annotations).map((s, i) =>
              s.anns.length ? (
                <mark
                  key={i}
                  onClick={() => props.onAnnClick(s.anns[0]!.id)}
                  className={cx('cursor-pointer rounded-[2px] text-inherit', s.anns.some((a) => a.id === props.activeAnn) && 'ring-1 ring-text/60')}
                  style={{ background: `${s.anns[0]!.color}40`, borderBottom: `2px solid ${s.anns[0]!.color}` }}
                  title={s.anns.map((a) => ANNOTATION_KINDS[a.kind][0] + (a.text ? `: ${a.text}` : '')).join('\n')}
                >
                  {s.text}
                </mark>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
          </span>
        </div>
      )}
      {(blockAnns.length > 0 || props.refs) && !props.editing && (
        <div className="mt-0.5 flex flex-wrap gap-1.5 pl-0.5">
          {blockAnns.map((a) => (
            <button key={a.id} type="button" onClick={() => props.onAnnClick(a.id)} className="rounded px-1.5 text-[11px]" style={{ background: `${a.color}30`, color: a.color }}>
              {ANNOTATION_KINDS[a.kind][0]}
            </button>
          ))}
          {props.refs?.events ? <RefChip icon={Flag} n={props.refs.events} label="подій" /> : null}
          {props.refs?.blockings ? <RefChip icon={Drama} n={props.refs.blockings} label="мізансцен" /> : null}
          {props.refs?.cues ? <RefChip icon={SlidersHorizontal} n={props.refs.cues} label="сигналів" /> : null}
          {props.refs?.rehearsals ? <RefChip icon={CalendarDays} n={props.refs.rehearsals} label="репетицій" /> : null}
        </div>
      )}
      {!props.editing && (
        <div className="no-print absolute -right-2 top-0 hidden translate-x-full items-center gap-0.5 rounded-md border border-border bg-bg-2 p-0.5 shadow group-hover:flex group-focus-within:flex xl:flex-row">
          <IconButton icon={MessageSquarePlus} label="Позначка до блоку" className="h-6 w-6" onClick={props.onAnnotate} />
          {!readOnly && (
            <>
              <IconButton icon={Pencil} label="Редагувати" className="h-6 w-6" onClick={props.onEdit} />
              <select
                aria-label="Тип блоку"
                className="h-6 rounded bg-surface px-1 text-[11px] text-text-2"
                value={b.type}
                onChange={(e) => props.onType(e.target.value as BlockType)}
              >
                {BLOCK_TYPES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              <IconButton icon={Scissors} label={b.cut ? 'Повернути до сценічної версії' : 'Скоротити (позначити як купюру)'} className="h-6 w-6" active={b.cut} onClick={props.onCut} />
              <IconButton icon={ArrowUp} label="Перемістити вище" className="h-6 w-6" onClick={() => props.onMove(-1)} />
              <IconButton icon={ArrowDown} label="Перемістити нижче" className="h-6 w-6" onClick={() => props.onMove(1)} />
              <IconButton icon={Plus} label="Додати блок нижче" className="h-6 w-6" onClick={props.onInsert} />
              <IconButton icon={Trash2} label="Видалити блок" className="h-6 w-6" onClick={props.onDelete} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function RefChip({ icon: Icon, n, label }: { icon: typeof Flag; n: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 text-[11px] text-text-3" title={`Пов’язано ${label}: ${n}`}>
      <Icon size={10} aria-hidden /> {n}
    </span>
  );
}

function AnnotationCard({ a, productionId, active, onFocus }: { a: Annotation; productionId: string; active: boolean; onFocus: () => void }) {
  const [text, setText] = useState(a.text);
  useEffect(() => setText(a.text), [a.text]);
  return (
    <li id={`ann-${a.id}`} className={cx('rounded-md border bg-bg-2 p-2.5', active ? 'border-accent-hover' : 'border-border')}>
      <div className="mb-1 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full" style={{ background: a.color }} aria-hidden />
        <span className="flex-1 text-[11.5px] font-medium uppercase tracking-wide text-text-2">{ANNOTATION_KINDS[a.kind][0]}</span>
        <IconButton
          icon={Trash2}
          label="Видалити позначку"
          className="h-6 w-6"
          onClick={async () => {
            if (await confirmAction('Видалити позначку?', 'Позначку буде видалено. Текст п’єси не зміниться.', { confirmLabel: 'Видалити' })) await db.annotations.delete(a.id);
          }}
        />
      </div>
      <button type="button" onClick={onFocus} className="mb-1.5 block w-full text-left font-display text-[13px] italic text-text-2 hover:text-text">
        «{a.quote.length > 140 ? a.quote.slice(0, 140) + '…' : a.quote}»
      </button>
      <textarea
        className="field !min-h-12 text-[13px]"
        rows={2}
        value={text}
        placeholder="Коментар…"
        aria-label="Текст позначки"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== a.text && void db.annotations.update(a.id, { text, updatedAt: nowIso() })}
      />
      <div className="mt-1.5">
        <LinkList productionId={productionId} links={a.links} onChange={(links) => void db.annotations.update(a.id, { links, updatedAt: nowIso() })} />
      </div>
    </li>
  );
}

function AnnotationDialog({ draft, onClose, onSave }: { draft: { quote: string } | null; onClose: () => void; onSave: (k: AnnotationKind, t: string) => void }) {
  const [kind, setKind] = useState<AnnotationKind>('note');
  const [text, setText] = useState('');
  useEffect(() => {
    if (draft) setText('');
  }, [draft]);
  return (
    <Modal
      open={!!draft}
      onClose={onClose}
      title="Нова позначка"
      footer={
        <>
          <Button onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={() => onSave(kind, text)}>
            Зберегти
          </Button>
        </>
      }
    >
      <blockquote className="mb-3 border-l-2 border-accent pl-3 font-display italic text-text-2">«{draft?.quote}»</blockquote>
      <Field label="Тип">
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(ANNOTATION_KINDS).map(([k, [l, c]]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k as AnnotationKind)}
              className={cx('rounded border px-2 py-1 text-[12.5px]', kind === k ? 'border-text-2 text-text' : 'border-border text-text-2')}
            >
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: c }} />
              {l}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Коментар" className="mt-3">
        <textarea className="field" rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </Field>
      <p className="mt-2 text-[12px] text-text-3">
        <Link2 size={11} className="mr-1 inline" />
        Зв’язки з персонажами, подіями, мізансценами, сигналами чи рішеннями можна додати в картці позначки.
      </p>
    </Modal>
  );
}

function NewVersionDialog({ open, from, onClose, onCreated }: { open: boolean; from: ScriptVersion; onClose: () => void; onCreated: (v: ScriptVersion) => void }) {
  const [name, setName] = useState('');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Нова версія тексту"
      footer={
        <>
          <Button onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={async () => onCreated(await forkVersion(from, name.trim() || `Версія від ${new Date().toLocaleDateString('uk-UA')}`))}>
            Створити
          </Button>
        </>
      }
    >
      <p className="mb-3 text-text-2">Нову версію буде створено як копію «{from.name}». Позначки залишаються прив’язаними до своєї версії.</p>
      <Field label="Назва версії">
        <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Напр.: Сценічна редакція, скорочення для прогону" autoFocus />
      </Field>
    </Modal>
  );
}

function HistoryView({ version, script, onDeleted }: { version: ScriptVersion; script: Script; onDeleted: () => void }) {
  const revs = useLiveQuery(() => db.revisions.where('recordId').equals(version.id).reverse().sortBy('at'), [version.id]) ?? [];
  const [showOriginal, setShowOriginal] = useState(false);
  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="font-display text-xl">Історія версії «{version.name}»</h2>
      <p className="mt-1 text-text-2">
        Створено {fmtDateTime(version.createdAt)}, востаннє змінено {fmtDateTime(version.updatedAt)}. Знімки зберігаються автоматично перед редагуванням (не частіше ніж раз на 10 хвилин).
      </p>
      {version.isOriginal ? (
        <p className="mt-4 rounded-md border border-border p-3 text-text-2">Оригінальна версія не змінюється, тож історії правок не має.</p>
      ) : revs.length === 0 ? (
        <p className="mt-4 text-text-3">Знімків ще немає.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border rounded-md border border-border">
          {revs.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-40 text-[13px] text-text-2">{fmtDateTime(r.at)}</span>
              <span className="flex-1 text-[13px] text-text-3">
                {r.reason} · {(r.snapshot as ScriptVersion).blocks?.length ?? 0} блоків
              </span>
              <Button
                size="sm"
                onClick={async () => {
                  if (await confirmAction('Відновити цей стан?', 'Поточний стан буде збережено в історії, тож відновлення можна скасувати.', { confirmLabel: 'Відновити', danger: false })) {
                    await restoreRevision(r);
                    toast('Версію відновлено', 'success');
                  }
                }}
              >
                Відновити
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        <Button size="sm" icon={FileText} onClick={() => setShowOriginal(!showOriginal)}>
          {showOriginal ? 'Сховати' : 'Показати'} імпортований оригінал
        </Button>
        {!version.isOriginal && (
          <Button
            size="sm"
            variant="danger"
            icon={Trash2}
            onClick={async () => {
              if (await confirmAction('Видалити версію?', `Версію «${version.name}» і її позначки буде видалено. Оригінал залишиться.`, { confirmLabel: 'Видалити' })) {
                await deleteVersion(version);
                onDeleted();
              }
            }}
          >
            Видалити версію
          </Button>
        )}
        <Button
          size="sm"
          variant="danger"
          icon={Trash2}
          onClick={async () => {
            if (await confirmAction('Видалити весь текст?', `Текст «${script.title}», усі його версії та позначки буде видалено назавжди.`, { confirmLabel: 'Видалити текст' })) {
              await deleteScript(script.id);
              window.location.hash = '#/script';
            }
          }}
        >
          Видалити текст повністю
        </Button>
      </div>
      {showOriginal && <pre className="mt-4 max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-bg-2 p-4 font-display text-[14px]">{script.originalText}</pre>}
    </div>
  );
}
