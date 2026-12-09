import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ExternalLink, FileText, Image as ImageIcon, LayoutGrid, Link2, List, Palette, StickyNote, Trash2, Upload, X, Paperclip, Download } from 'lucide-react';
import { db } from '../db/db';
import { nowIso, uid } from '../db/repo';
import type { BoardCategory, BoardItem, BoardType } from '../db/types';
import { Badge, Button, Field, IconButton, Select, TagInput, TextInput, confirmAction, cx, toast } from './kit';
import { LinkList } from './LinkPicker';
import { safeUrl } from '../lib/sanitize';
import { downloadBlob } from '../lib/download';
import { fmtBytes } from '../lib/format';

export const CATEGORY_LABEL: Record<BoardCategory, string> = {
  sketch: 'Ескіз',
  reference: 'Референс',
  set: 'Декорація',
  costume: 'Костюм',
  prop: 'Реквізит',
  makeup: 'Грим',
  light: 'Світло',
  sound: 'Звук',
  document: 'Документ',
  other: 'Інше',
};
export const STATUS_LABEL: Record<BoardItem['status'], [string, 'neutral' | 'accent' | 'success' | 'warning']> = {
  idea: ['Ідея', 'neutral'],
  in_progress: ['Готується', 'accent'],
  ready: ['Готово', 'success'],
  not_needed: ['Не потрібно', 'warning'],
};

export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];

export function useAssetUrl(assetId?: string): string | undefined {
  const asset = useLiveQuery(() => (assetId ? db.assets.get(assetId) : undefined), [assetId]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!asset) return setUrl(undefined);
    const u = URL.createObjectURL(asset.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [asset]);
  return url;
}

export async function storeAsset(productionId: string, file: File): Promise<string> {
  if (file.size > MAX_ASSET_BYTES) throw new Error(`Файл «${file.name}» більший за ${fmtBytes(MAX_ASSET_BYTES)}.`);
  // SVG can carry scripts; we only render raster images inline.
  const id = uid();
  await db.assets.add({ id, productionId, name: file.name, mime: file.type || 'application/octet-stream', size: file.size, blob: file, createdAt: nowIso() });
  return id;
}

function newItem(productionId: string, board: BoardType, type: BoardItem['type'], extra: Partial<BoardItem>, i: number, conceptId?: string): BoardItem {
  return {
    id: uid(),
    productionId,
    board,
    conceptId,
    type,
    category: board === 'materials' ? 'document' : 'reference',
    title: '',
    text: '',
    tags: [],
    status: 'idea',
    responsible: '',
    links: [],
    x: 40 + (i % 6) * 40,
    y: 40 + (i % 6) * 40,
    w: type === 'note' ? 220 : type === 'color' ? 140 : 240,
    h: type === 'note' ? 160 : type === 'color' ? 120 : 200,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    ...extra,
  };
}

export function Board({
  productionId,
  board,
  conceptId,
  categories,
  focusItem,
  defaultView = 'canvas',
}: {
  productionId: string;
  board: BoardType;
  conceptId?: string;
  categories: BoardCategory[];
  focusItem?: string | null;
  defaultView?: 'canvas' | 'list';
}) {
  const items = useLiveQuery(
    () =>
      db.board
        .where('productionId')
        .equals(productionId)
        .filter((b) => b.board === board && (conceptId ? b.conceptId === conceptId : true))
        .toArray(),
    [productionId, board, conceptId],
  );
  const [view, setView] = useState<'canvas' | 'list'>(defaultView);
  const [selected, setSelected] = useState<string | null>(focusItem ?? null);
  const [cat, setCat] = useState<BoardCategory | 'all'>('all');
  const [tag, setTag] = useState<string>('');
  const [status, setStatus] = useState<BoardItem['status'] | 'all'>('all');
  const fileRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState('');

  useEffect(() => {
    if (focusItem) setSelected(focusItem);
  }, [focusItem]);

  const filtered = useMemo(
    () => (items ?? []).filter((i) => (cat === 'all' || i.category === cat) && (!tag || i.tags.includes(tag)) && (status === 'all' || i.status === status)),
    [items, cat, tag, status],
  );
  const allTags = useMemo(() => [...new Set((items ?? []).flatMap((i) => i.tags))].sort(), [items]);
  if (!items) return null;
  const sel = items.find((i) => i.id === selected);

  const add = async (type: BoardItem['type'], extra: Partial<BoardItem> = {}) => {
    const it = newItem(productionId, board, type, { ...extra, category: cat !== 'all' ? cat : (extra.category ?? (board === 'materials' ? 'document' : 'reference')) }, items.length, conceptId);
    await db.board.add(it);
    setSelected(it.id);
  };

  const upload = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      try {
        const assetId = await storeAsset(productionId, f);
        const isImg = IMAGE_TYPES.includes(f.type);
        await add(isImg ? 'image' : 'file', { assetId, title: f.name.replace(/\.[^.]+$/, ''), category: isImg ? (board === 'materials' ? 'reference' : 'sketch') : 'document' });
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), 'error');
      }
    }
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button size="sm" icon={Upload} onClick={() => fileRef.current?.click()}>
          Файл / зображення
        </Button>
        <input ref={fileRef} type="file" multiple className="sr-only" aria-label="Завантажити файли" onChange={(e) => e.target.files && void upload(e.target.files).then(() => (e.target.value = ''))} />
        <Button size="sm" icon={StickyNote} onClick={() => void add('note', { title: 'Нотатка' })}>
          Нотатка
        </Button>
        <Button size="sm" icon={Palette} onClick={() => void add('color', { color: '#722F43', title: 'Колір' })}>
          Колір
        </Button>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const u = safeUrl(link);
            if (!u) return toast('Вкажіть повну адресу, що починається з https://', 'error');
            void add('link', { url: u, title: new URL(u).hostname });
            setLink('');
          }}
        >
          <input className="field !h-7 !w-52 !py-0 text-[12.5px]" placeholder="https://… посилання" value={link} onChange={(e) => setLink(e.target.value)} aria-label="Зовнішнє посилання" />
          <Button size="sm" type="submit" icon={Link2}>
            Додати
          </Button>
        </form>
        <div className="ml-auto flex items-center gap-1.5">
          <select className="field !h-7 !w-32 !py-0 text-[12.5px]" value={cat} onChange={(e) => setCat(e.target.value as BoardCategory | 'all')} aria-label="Категорія">
            <option value="all">Усі категорії</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
          <select className="field !h-7 !w-28 !py-0 text-[12.5px]" value={status} onChange={(e) => setStatus(e.target.value as BoardItem['status'] | 'all')} aria-label="Статус">
            <option value="all">Усі статуси</option>
            {Object.entries(STATUS_LABEL).map(([k, [l]]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          {allTags.length > 0 && (
            <select className="field !h-7 !w-28 !py-0 text-[12.5px]" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Тег">
              <option value="">Усі теги</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          )}
          <IconButton icon={LayoutGrid} label="Полотно" active={view === 'canvas'} onClick={() => setView('canvas')} />
          <IconButton icon={List} label="Список" active={view === 'list'} onClick={() => setView('list')} />
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        {view === 'canvas' ? (
          <Canvas items={filtered} selected={selected} onSelect={setSelected} onDrop={(f) => void upload(f)} />
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {filtered.length === 0 && <li className="p-6 text-center text-text-3">Нічого немає. Додайте файл, нотатку, колір або посилання.</li>}
            {filtered.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => setSelected(i.id)} className={cx('flex w-full items-center gap-3 px-3 py-2 text-left', selected === i.id ? 'bg-surface' : 'hover:bg-surface/50')}>
                  <TypeIcon t={i.type} />
                  <span className="min-w-0 flex-1 truncate">{i.title || i.text.slice(0, 60) || 'Без назви'}</span>
                  <Badge>{CATEGORY_LABEL[i.category]}</Badge>
                  <Badge tone={STATUS_LABEL[i.status][1]}>{STATUS_LABEL[i.status][0]}</Badge>
                  {i.responsible && <span className="w-28 truncate text-[12px] text-text-3">{i.responsible}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {sel ? (
          <ItemEditor key={sel.id} item={sel} categories={categories} productionId={productionId} onClose={() => setSelected(null)} />
        ) : (
          <div className="hidden rounded-lg border border-dashed border-border p-4 text-[13px] text-text-3 xl:block">Оберіть елемент, щоб редагувати його, змінити статус чи пов’язати з персонажами, сценами, репетиціями й рішеннями.</div>
        )}
      </div>
    </div>
  );
}

function TypeIcon({ t }: { t: BoardItem['type'] }) {
  const I = t === 'image' ? ImageIcon : t === 'note' ? StickyNote : t === 'link' ? Link2 : t === 'color' ? Palette : Paperclip;
  return <I size={15} className="shrink-0 text-text-3" aria-hidden />;
}

function Canvas({ items, selected, onSelect, onDrop }: { items: BoardItem[]; selected: string | null; onSelect: (id: string) => void; onDrop: (f: FileList) => void }) {
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; mode: 'move' | 'resize'; x: number; y: number; w: number; h: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const height = Math.max(560, ...items.map((i) => i.y + i.h + 40));
  return (
    <div
      ref={ref}
      className="relative overflow-auto rounded-lg border border-border"
      style={{ height: 620, backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)', backgroundSize: '22px 22px' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) onDrop(e.dataTransfer.files);
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const r = ref.current!.getBoundingClientRect();
        const px = e.clientX - r.left + ref.current!.scrollLeft;
        const py = e.clientY - r.top + ref.current!.scrollTop;
        if (drag.mode === 'move') setDrag({ ...drag, x: Math.max(0, px - drag.dx), y: Math.max(0, py - drag.dy) });
        else setDrag({ ...drag, w: Math.max(100, px - drag.x), h: Math.max(70, py - drag.y) });
      }}
      onPointerUp={() => {
        if (drag) void db.board.update(drag.id, { x: Math.round(drag.x), y: Math.round(drag.y), w: Math.round(drag.w), h: Math.round(drag.h), updatedAt: nowIso() });
        setDrag(null);
      }}
      aria-label="Полотно матеріалів"
    >
      <div style={{ height, minWidth: 1000 }} className="relative">
        {items.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-text-3">Перетягніть сюди зображення чи файли або скористайтеся кнопками вгорі.</div>}
        {items.map((i) => {
          const g = drag?.id === i.id ? drag : i;
          return (
            <div
              key={i.id}
              className={cx('absolute flex flex-col overflow-hidden rounded-md border bg-surface shadow-sm', selected === i.id ? 'border-accent-hover ring-1 ring-accent-hover' : 'border-border')}
              style={{ left: g.x, top: g.y, width: g.w, height: g.h }}
              tabIndex={0}
              role="button"
              aria-label={i.title || 'Елемент дошки'}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onSelect(i.id);
                const step = e.shiftKey ? 20 : 5;
                const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
                if (d) {
                  e.preventDefault();
                  void db.board.update(i.id, { x: Math.max(0, i.x + d[0]!), y: Math.max(0, i.y + d[1]!) });
                }
              }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).dataset.resize) return;
                onSelect(i.id);
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setDrag({ id: i.id, dx: e.clientX - r.left, dy: e.clientY - r.top, mode: 'move', x: i.x, y: i.y, w: i.w, h: i.h });
              }}
            >
              <CardBody item={i} />
              <div
                data-resize="1"
                className="absolute bottom-0 right-0 h-3.5 w-3.5 cursor-nwse-resize bg-[linear-gradient(135deg,transparent_50%,var(--text-3)_50%)] opacity-60"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelect(i.id);
                  setDrag({ id: i.id, dx: 0, dy: 0, mode: 'resize', x: i.x, y: i.y, w: i.w, h: i.h });
                }}
                aria-hidden
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CardBody({ item: i }: { item: BoardItem }) {
  const url = useAssetUrl(i.type === 'image' ? i.assetId : undefined);
  if (i.type === 'color')
    return (
      <>
        <div className="flex-1" style={{ background: i.color }} />
        <div className="px-2 py-1 text-[11.5px] text-text-2">
          {i.title} · {i.color}
        </div>
      </>
    );
  if (i.type === 'image')
    return (
      <>
        {url ? <img src={url} alt={i.title} className="min-h-0 flex-1 object-cover" draggable={false} /> : <div className="flex-1 bg-surface-2" />}
        <div className="flex items-center gap-1 truncate px-2 py-1 text-[11.5px] text-text-2">
          <StatusDot s={i.status} /> {i.title}
        </div>
      </>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col p-2.5">
      <div className="flex items-center gap-1.5">
        <TypeIcon t={i.type} />
        <span className="truncate text-[13px] font-medium">{i.title || 'Без назви'}</span>
      </div>
      {i.type === 'link' && <span className="mt-0.5 truncate text-[11.5px] text-accent-hover">{i.url}</span>}
      <p className="mt-1 min-h-0 flex-1 overflow-hidden whitespace-pre-wrap text-[12.5px] text-text-2">{i.text}</p>
      <div className="mt-1 flex items-center gap-1 text-[11px] text-text-3">
        <StatusDot s={i.status} /> {CATEGORY_LABEL[i.category]}
      </div>
    </div>
  );
}

function StatusDot({ s }: { s: BoardItem['status'] }) {
  const c = { idea: 'var(--text-3)', in_progress: 'var(--accent-hover)', ready: 'var(--success)', not_needed: 'var(--warning)' }[s];
  return <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: c }} title={STATUS_LABEL[s][0]} />;
}

function ItemEditor({ item: i, categories, productionId, onClose }: { item: BoardItem; categories: BoardCategory[]; productionId: string; onClose: () => void }) {
  const p = (patch: Partial<BoardItem>) => void db.board.update(i.id, { ...patch, updatedAt: nowIso() });
  const asset = useLiveQuery(() => (i.assetId ? db.assets.get(i.assetId) : undefined), [i.assetId]);
  const url = useAssetUrl(i.type === 'image' ? i.assetId : undefined);
  const ext = safeUrl(i.url);
  return (
    <aside className="fade-in rounded-lg border border-border bg-bg-2 p-4" aria-label="Властивості елемента">
      <div className="mb-3 flex items-center gap-2">
        <TypeIcon t={i.type} />
        <span className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-text-3">Елемент</span>
        <IconButton icon={X} label="Закрити" onClick={onClose} />
      </div>
      {url && <img src={url} alt={i.title} className="mb-3 max-h-56 w-full rounded object-contain" />}
      <Field label="Назва">
        <TextInput value={i.title} onCommit={(v) => p({ title: v })} />
      </Field>
      {i.type === 'color' && (
        <Field label="Колір" className="mt-3">
          <input type="color" className="h-9 w-full cursor-pointer rounded border border-border bg-transparent" value={i.color ?? '#722F43'} onChange={(e) => p({ color: e.target.value })} />
        </Field>
      )}
      {i.type === 'link' && (
        <Field label="Адреса" className="mt-3">
          <TextInput value={i.url ?? ''} onCommit={(v) => (safeUrl(v) ? p({ url: safeUrl(v) }) : toast('Некоректна адреса', 'error'))} />
          {ext && (
            <a href={ext} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-flex items-center gap-1 text-[12.5px] text-accent-hover hover:underline">
              Відкрити <ExternalLink size={12} />
            </a>
          )}
        </Field>
      )}
      {asset && (
        <div className="mt-3 flex items-center gap-2 rounded border border-border px-2 py-1.5 text-[12.5px]">
          <FileText size={14} className="text-text-3" />
          <span className="flex-1 truncate">
            {asset.name} · {fmtBytes(asset.size)}
          </span>
          <IconButton icon={Download} label="Завантажити файл" className="h-6 w-6" onClick={() => downloadBlob(asset.blob, asset.name)} />
        </div>
      )}
      <Field label="Опис / нотатка" className="mt-3">
        <TextInput multiline rows={4} value={i.text} onCommit={(v) => p({ text: v })} />
      </Field>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Field label="Категорія">
          <Select ariaLabel="Категорія" value={i.category} options={categories.map((c) => [c, CATEGORY_LABEL[c]] as const)} onChange={(v) => p({ category: v })} />
        </Field>
        <Field label="Статус підготовки">
          <Select ariaLabel="Статус" value={i.status} options={Object.entries(STATUS_LABEL).map(([k, [l]]) => [k as BoardItem['status'], l] as const)} onChange={(v) => p({ status: v })} />
        </Field>
      </div>
      <Field label="Відповідальна особа" className="mt-3">
        <TextInput value={i.responsible} onCommit={(v) => p({ responsible: v })} placeholder="Хто готує" />
      </Field>
      <Field label="Теги" className="mt-3">
        <div className="field">
          <TagInput value={i.tags} onChange={(tags) => p({ tags })} />
        </div>
      </Field>
      <div className="mt-3">
        <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-text-3">Зв’язки</div>
        <LinkList productionId={productionId} links={i.links} selfId={i.id} onChange={(links) => p({ links })} kinds={['character', 'block', 'event', 'rehearsal', 'decision', 'blocking', 'cue', 'concept']} />
      </div>
      <div className="mt-4 text-right">
        <Button
          size="sm"
          variant="danger"
          icon={Trash2}
          onClick={async () => {
            if (await confirmAction('Видалити елемент?', 'Елемент і прикріплений файл буде видалено з цього браузера.', { confirmLabel: 'Видалити' })) {
              if (i.assetId) await db.assets.delete(i.assetId);
              await db.board.delete(i.id);
              onClose();
            }
          }}
        >
          Видалити
        </Button>
      </div>
    </aside>
  );
}
