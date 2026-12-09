import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Rect, Circle, Line, Text, Group, Arrow, Transformer } from 'react-konva';
import type Konva from 'konva';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Box,
  Copy,
  Download,
  Grid3x3,
  Magnet,
  PanelLeft,
  Play,
  Plus,
  Redo2,
  Route,
  RotateCw,
  Square,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
  Maximize,
  MousePointer2,
  Link2,
  X,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react';
import { db } from '../../db/db';
import { nowIso, uid } from '../../db/repo';
import type { Blocking, BlockingState, Character, StageConfig, StageItem } from '../../db/types';
import { Button, Field, IconButton, Select, TextInput, confirmAction, cx, toast } from '../../ui/kit';
import { LinkPicker } from '../../ui/LinkPicker';
import { safeFileName } from '../../lib/download';
import { useUi } from '../../app/store';

const PX = 60; // pixels per metre at zoom 1
const M = 30; // outer margin (px)
const AUD = 1.6; // audience zone depth (m)

const AUDIENCE: readonly (readonly [StageConfig['audience'], string])[] = [
  ['bottom', 'Глядачі спереду (сцена-коробка)'],
  ['top', 'Глядачі зверху плану'],
  ['thrust', 'Сцена з трьома сторонами'],
  ['arena', 'Арена (глядачі довкола)'],
];

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
}

interface Geometry {
  worldW: number;
  worldH: number;
  floorX: number;
  floorY: number;
  toPx: (x: number, y: number) => { x: number; y: number };
  toM: (px: number, py: number) => { x: number; y: number };
  facing: number;
}

function geometry(s: StageConfig): Geometry {
  const top = s.audience === 'top';
  const arena = s.audience === 'arena';
  const floorX = M + (arena ? Math.max(s.wings, AUD) : s.wings) * PX;
  const floorY = M + (top || arena ? AUD : s.backstage) * PX;
  const worldW = floorX * 2 + s.width * PX;
  const worldH = floorY + s.depth * PX + (top ? s.backstage : AUD) * PX + M;
  return {
    worldW,
    worldH,
    floorX,
    floorY,
    // x: metres from the left edge (as seen from the audience); y: metres from the front edge.
    toPx: (x, y) => ({ x: floorX + x * PX, y: top ? floorY + y * PX : floorY + (s.depth - y) * PX }),
    toM: (px, py) => ({ x: (px - floorX) / PX, y: top ? (py - floorY) / PX : s.depth - (py - floorY) / PX }),
    facing: top ? 180 : 0,
  };
}

function snap(v: number, g: number, on: boolean) {
  return on && g > 0 ? Math.round(v / g) * g : Math.round(v * 100) / 100;
}

function pointAlong(points: { x: number; y: number }[], t: number) {
  if (points.length === 1) return points[0]!;
  const segs = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  const total = segs.reduce((a, b) => a + b, 0) || 1;
  let d = t * total;
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i]! || i === segs.length - 1) {
      const k = segs[i] ? Math.min(1, d / segs[i]!) : 1;
      const a = points[i]!;
      const b = points[i + 1]!;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    d -= segs[i]!;
  }
  return points.at(-1)!;
}

export function BlockingEditor({ blocking, productionId, onToggleList }: { blocking: Blocking; productionId: string; onToggleList: () => void }) {
  const [bk, setBk] = useState<Blocking>(blocking);
  const [stateIdx, setStateIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<'select' | 'path'>('select');
  const [snapOn, setSnapOn] = useState(true);
  const [gridOn, setGridOn] = useState(true);
  const [showPaths, setShowPaths] = useState(true);
  const [view, setView] = useState({ scale: 0.9, x: 0, y: 0 });
  const [size, setSize] = useState({ w: 800, h: 520 });
  const [preview, setPreview] = useState<{ t: number; from: number } | null>(null);
  const [pickScene, setPickScene] = useState(false);
  const undo = useRef<Blocking[]>([]);
  const redo = useRef<Blocking[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const theme = useUi((s) => s.theme);
  const characters = useLiveQuery(() => db.characters.where('productionId').equals(productionId).toArray(), [productionId]) ?? [];

  const colors = useMemo(
    () => ({
      bg: cssVar('--bg'),
      floor: cssVar('--stage-floor'),
      border: cssVar('--border'),
      text: cssVar('--text'),
      text2: cssVar('--text-2'),
      text3: cssVar('--text-3'),
      accent: cssVar('--accent-hover'),
      surface: cssVar('--surface-2'),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [theme],
  );

  const g = geometry(bk.stage);
  const state = bk.states[Math.min(stateIdx, bk.states.length - 1)]!;
  const prevState = stateIdx > 0 ? bk.states[stateIdx - 1] : undefined;
  const sel = state.items.find((i) => i.id === selected);

  // Persist + undo stack
  const commit = useCallback(
    (next: Blocking, record = true) => {
      if (record) {
        undo.current.push(bk);
        if (undo.current.length > 100) undo.current.shift();
        redo.current = [];
      }
      const stamped = { ...next, updatedAt: nowIso() };
      setBk(stamped);
      void db.blockings.put(stamped);
    },
    [bk],
  );
  const doUndo = () => {
    const p = undo.current.pop();
    if (!p) return;
    redo.current.push(bk);
    setBk(p);
    void db.blockings.put(p);
  };
  const doRedo = () => {
    const n = redo.current.pop();
    if (!n) return;
    undo.current.push(bk);
    setBk(n);
    void db.blockings.put(n);
  };

  const updateState = (patch: Partial<BlockingState>) => commit({ ...bk, states: bk.states.map((s, i) => (i === stateIdx ? { ...s, ...patch } : s)) });
  const updateItem = (id: string, patch: Partial<StageItem>) => updateState({ items: state.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) });

  // Fit to container
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = useCallback(() => {
    const s = Math.min(size.w / g.worldW, size.h / g.worldH) * 0.96;
    setView({ scale: s, x: (size.w - g.worldW * s) / 2, y: (size.h - g.worldH * s) / 2 });
  }, [size.w, size.h, g.worldW, g.worldH]);
  useEffect(() => {
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h, bk.stage.width, bk.stage.depth, bk.stage.audience, bk.stage.wings, bk.stage.backstage]);

  // Transformer attachment
  useEffect(() => {
    const tr = trRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    const node = selected && tool === 'select' && !preview ? stage.findOne(`#item-${selected}`) : null;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selected, state, tool, preview]);

  // Preview animation (illustrative only)
  useEffect(() => {
    if (!preview) return;
    let raf = 0;
    const start = performance.now() - preview.t * 2600;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 2600);
      setPreview((p) => (p ? { ...p, t } : p));
      if (t < 1) raf = requestAnimationFrame(tick);
      else setTimeout(() => setPreview(null), 600);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview?.from]);

  const addItem = (kind: StageItem['kind'], character?: Character) => {
    const it: StageItem = {
      id: uid(),
      kind,
      label: character?.name ?? (kind === 'actor' ? 'Актор' : kind === 'set' ? 'Декорація' : 'Реквізит'),
      characterId: character?.id,
      x: bk.stage.width / 2,
      y: bk.stage.depth / 2,
      rotation: 0,
      w: kind === 'set' ? 2 : 0.4,
      h: kind === 'set' ? 1 : 0.4,
      color: kind === 'actor' ? '#91435A' : kind === 'set' ? '#6B6470' : '#C29A57',
      path: [],
    };
    updateState({ items: [...state.items, it] });
    setSelected(it.id);
  };

  const deleteSelected = () => {
    if (!selected) return;
    updateState({ items: state.items.filter((i) => i.id !== selected) });
    setSelected(null);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      doRedo();
      return;
    }
    if (!sel) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelected();
    }
    if (e.key.toLowerCase() === 'r') updateItem(sel.id, { rotation: (sel.rotation + (e.shiftKey ? -15 : 15) + 360) % 360 });
    const step = e.shiftKey ? 0.1 : bk.stage.grid || 0.25;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (d) {
      e.preventDefault();
      const dy = d[1]! * step * (bk.stage.audience === 'top' ? -1 : 1);
      updateItem(sel.id, { x: Math.round((sel.x + d[0]!) * 100) / 100, y: Math.round((sel.y + dy) * 100) / 100 });
    }
  };

  const exportPng = () => {
    const stage = stageRef.current;
    if (!stage) return;
    setSelected(null);
    setTimeout(() => {
      const clone = stage.clone({ width: g.worldW, height: g.worldH, scaleX: 1, scaleY: 1, x: 0, y: 0 });
      clone.findOne('Transformer')?.destroy();
      const url = clone.toDataURL({ pixelRatio: 2 });
      clone.destroy();
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeFileName(bk.name)} — ${safeFileName(state.name)}.png`;
      a.click();
    }, 50);
  };

  // Positions in the current frame (with preview interpolation)
  const posOf = (it: StageItem): { x: number; y: number } => {
    if (!preview) return { x: it.x, y: it.y };
    const from = bk.states[preview.from]?.items.find((p) => p.id === it.id);
    if (!from) return { x: it.x, y: it.y };
    return pointAlong([{ x: from.x, y: from.y }, ...it.path, { x: it.x, y: it.y }], preview.t);
  };

  const gridLines = [];
  if (gridOn && bk.stage.grid > 0) {
    for (let x = 0; x <= bk.stage.width + 1e-6; x += bk.stage.grid) {
      const a = g.toPx(x, 0);
      const b = g.toPx(x, bk.stage.depth);
      gridLines.push(<Line key={`gx${x}`} points={[a.x, a.y, b.x, b.y]} stroke={colors.border} strokeWidth={Math.abs(x % 1) < 1e-6 ? 0.8 : 0.35} listening={false} />);
    }
    for (let y = 0; y <= bk.stage.depth + 1e-6; y += bk.stage.grid) {
      const a = g.toPx(0, y);
      const b = g.toPx(bk.stage.width, y);
      gridLines.push(<Line key={`gy${y}`} points={[a.x, a.y, b.x, b.y]} stroke={colors.border} strokeWidth={Math.abs(y % 1) < 1e-6 ? 0.8 : 0.35} listening={false} />);
    }
  }
  const front = g.toPx(0, 0);
  const back = g.toPx(0, bk.stage.depth);
  const floorTopPx = Math.min(front.y, back.y);
  const audienceY = bk.stage.audience === 'top' ? M : front.y;
  const backstageY = bk.stage.audience === 'top' ? front.y + bk.stage.depth * PX : M;
  const cfg = bk.stage;

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKey} tabIndex={-1}>
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center gap-1 border-b border-border px-2 py-1.5">
        <IconButton icon={PanelLeft} label="Список мізансцен" onClick={onToggleList} className="hidden lg:inline-flex" />
        <TextInput value={bk.name} onCommit={(v) => commit({ ...bk, name: v || 'Мізансцена' })} ariaLabel="Назва мізансцени" className="!h-8 !w-48 !border-transparent !bg-transparent font-display !text-[16px]" />
        <Button size="sm" variant="ghost" icon={Link2} onClick={() => setPickScene(true)} title="Прив’язати до фрагмента тексту">
          {bk.blockRef ? bk.blockRef.label.slice(0, 28) : 'Сцена…'}
        </Button>
        {bk.blockRef && <IconButton icon={X} label="Відв’язати від тексту" className="h-6 w-6" onClick={() => commit({ ...bk, blockRef: undefined })} />}
        <div className="mx-1 h-5 w-px bg-border" />
        <IconButton icon={MousePointer2} label="Вибір і переміщення" active={tool === 'select'} onClick={() => setTool('select')} />
        <IconButton icon={Route} label="Траєкторія: клацайте на сцені, щоб додати точки шляху вибраного актора" active={tool === 'path'} onClick={() => setTool(tool === 'path' ? 'select' : 'path')} disabled={!sel} />
        <div className="relative">
          <select
            className="h-8 rounded-md border border-border bg-surface px-2 text-[12.5px]"
            aria-label="Додати актора"
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === '__new') addItem('actor');
              else {
                const c = characters.find((x) => x.id === v);
                if (c) addItem('actor', c);
              }
            }}
          >
            <option value="" disabled>
              + Актор
            </option>
            <option value="__new">Без прив’язки до персонажа</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <Button size="sm" icon={Box} onClick={() => addItem('set')}>
          Декорація
        </Button>
        <Button size="sm" icon={Square} onClick={() => addItem('prop')}>
          Реквізит
        </Button>
        <div className="mx-1 h-5 w-px bg-border" />
        <IconButton icon={Undo2} label="Скасувати (Ctrl+Z)" disabled={!undo.current.length} onClick={doUndo} />
        <IconButton icon={Redo2} label="Повторити (Ctrl+Y)" disabled={!redo.current.length} onClick={doRedo} />
        <IconButton icon={Grid3x3} label="Сітка" active={gridOn} onClick={() => setGridOn(!gridOn)} />
        <IconButton icon={Magnet} label="Прив’язка до сітки" active={snapOn} onClick={() => setSnapOn(!snapOn)} />
        <IconButton icon={Route} label="Показувати траєкторії" active={showPaths} onClick={() => setShowPaths(!showPaths)} className="opacity-80" />
        <IconButton icon={ZoomOut} label="Зменшити" onClick={() => setView((v) => ({ ...v, scale: v.scale / 1.2 }))} />
        <IconButton icon={ZoomIn} label="Збільшити" onClick={() => setView((v) => ({ ...v, scale: v.scale * 1.2 }))} />
        <IconButton icon={Maximize} label="Вписати" onClick={fit} />
        <IconButton icon={Download} label="Експорт PNG" onClick={exportPng} />
      </div>

      {/* States strip */}
      <div className="no-print flex items-center gap-1 overflow-x-auto border-b border-border px-2 py-1.5">
        <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-text-3">Стани</span>
        {bk.states.map((s, i) => (
          <button
            key={s.id}
            type="button"
            onClick={() => (setStateIdx(i), setSelected(null))}
            className={cx('whitespace-nowrap rounded-md border px-2.5 py-1 text-[12.5px]', i === stateIdx ? 'border-accent-hover bg-surface text-text' : 'border-border text-text-2 hover:text-text')}
          >
            {i + 1}. {s.name}
          </button>
        ))}
        <IconButton
          icon={Plus}
          label="Новий стан (копія поточного)"
          onClick={() => {
            const copy: BlockingState = { id: uid(), name: `Стан ${bk.states.length + 1}`, notes: '', items: state.items.map((i) => ({ ...i, path: [] })) };
            const states = [...bk.states.slice(0, stateIdx + 1), copy, ...bk.states.slice(stateIdx + 1)];
            commit({ ...bk, states });
            setStateIdx(stateIdx + 1);
          }}
        />
        <Button
          size="sm"
          variant="ghost"
          icon={Play}
          disabled={stateIdx === 0 || !!preview}
          onClick={() => setPreview({ t: 0, from: stateIdx - 1 })}
          title="Ілюстративне відтворення переходу з попереднього стану"
        >
          Перехід {stateIdx > 0 ? `${stateIdx}→${stateIdx + 1}` : ''}
        </Button>
        <span className="ml-2 hidden text-[11.5px] text-text-3 md:inline">Відтворення ілюстративне: воно не передає точного хронометражу чи хореографії.</span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div ref={wrapRef} className="relative min-w-0 flex-1 bg-bg" aria-label="Полотно сцени. Клавіші: стрілки — зсув, R — поворот, Delete — видалити.">
          <Stage
            ref={stageRef}
            width={size.w}
            height={size.h}
            scaleX={view.scale}
            scaleY={view.scale}
            x={view.x}
            y={view.y}
            draggable={tool === 'select'}
            onDragEnd={(e) => {
              if (e.target === stageRef.current) setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }));
            }}
            onWheel={(e) => {
              e.evt.preventDefault();
              const stage = stageRef.current!;
              const pointer = stage.getPointerPosition()!;
              const old = view.scale;
              const ns = Math.max(0.2, Math.min(4, e.evt.deltaY < 0 ? old * 1.1 : old / 1.1));
              const mp = { x: (pointer.x - view.x) / old, y: (pointer.y - view.y) / old };
              setView({ scale: ns, x: pointer.x - mp.x * ns, y: pointer.y - mp.y * ns });
            }}
            onMouseDown={(e) => {
              const isBg = e.target === stageRef.current || e.target.name() === 'bg';
              if (!isBg) return;
              if (tool === 'path' && sel) {
                const p = stageRef.current!.getRelativePointerPosition()!;
                const m = g.toM(p.x, p.y);
                updateItem(sel.id, { path: [...sel.path, { x: snap(m.x, cfg.grid, snapOn), y: snap(m.y, cfg.grid, snapOn) }] });
              } else setSelected(null);
            }}
          >
            <Layer>
              <Rect name="bg" x={0} y={0} width={g.worldW} height={g.worldH} fill={colors.bg} />
              {/* Audience */}
              <Rect name="bg" x={g.floorX} y={audienceY} width={cfg.width * PX} height={AUD * PX - 10} fill={colors.surface} opacity={0.5} cornerRadius={6} />
              <Text name="bg" x={g.floorX} y={audienceY + (AUD * PX - 10) / 2 - 8} width={cfg.width * PX} align="center" text="ГЛЯДАЧІ" fontSize={14} letterSpacing={4} fill={colors.text3} />
              {(cfg.audience === 'thrust' || cfg.audience === 'arena') && (
                <>
                  <Text name="bg" x={M - 6} y={floorTopPx + (cfg.depth * PX) / 2} rotation={-90} text="ГЛЯДАЧІ" fontSize={12} letterSpacing={3} fill={colors.text3} />
                  <Text name="bg" x={g.worldW - M + 6} y={floorTopPx + (cfg.depth * PX) / 2 - 40} rotation={90} text="ГЛЯДАЧІ" fontSize={12} letterSpacing={3} fill={colors.text3} />
                </>
              )}
              {/* Backstage */}
              {cfg.audience !== 'arena' && cfg.backstage > 0 && (
                <>
                  <Rect name="bg" x={g.floorX} y={backstageY} width={cfg.width * PX} height={cfg.backstage * PX} fill={colors.surface} opacity={0.25} dash={[6, 6]} stroke={colors.border} />
                  <Text name="bg" x={g.floorX} y={backstageY + 6} width={cfg.width * PX} align="center" text="АРЬЄР / ЗАКУЛІССЯ" fontSize={10} letterSpacing={2} fill={colors.text3} />
                </>
              )}
              {/* Wings */}
              {cfg.audience !== 'arena' && cfg.wings > 0 && (
                <>
                  <Rect name="bg" x={M} y={floorTopPx} width={cfg.wings * PX} height={cfg.depth * PX} fill={colors.surface} opacity={0.25} stroke={colors.border} dash={[6, 6]} />
                  <Rect name="bg" x={g.floorX + cfg.width * PX} y={floorTopPx} width={cfg.wings * PX} height={cfg.depth * PX} fill={colors.surface} opacity={0.25} stroke={colors.border} dash={[6, 6]} />
                  <Text name="bg" x={M + 4} y={floorTopPx + 6} text={'ЛІВА\nКУЛІСА'} fontSize={9} letterSpacing={1} fill={colors.text3} />
                  <Text name="bg" x={g.floorX + cfg.width * PX + 4} y={floorTopPx + 6} text={'ПРАВА\nКУЛІСА'} fontSize={9} letterSpacing={1} fill={colors.text3} />
                </>
              )}
              {/* Floor */}
              <Rect name="bg" x={g.floorX} y={floorTopPx} width={cfg.width * PX} height={cfg.depth * PX} fill={colors.floor} stroke={colors.text3} strokeWidth={1.2} />
              {gridLines}
              <Line points={[g.floorX, front.y, g.floorX + cfg.width * PX, front.y]} stroke={colors.accent} strokeWidth={2} listening={false} />
              <Text x={g.floorX + 6} y={front.y + (cfg.audience === 'top' ? -16 : 4)} text="авансцена" fontSize={10} fill={colors.accent} listening={false} />
              <Text x={g.floorX + cfg.width * PX - 80} y={floorTopPx - 14} text={`${cfg.width} × ${cfg.depth} м`} fontSize={10} fill={colors.text3} listening={false} />

              {/* Trajectories */}
              {showPaths &&
                !preview &&
                state.items
                  .filter((it) => it.kind === 'actor')
                  .map((it) => {
                    const from = prevState?.items.find((p) => p.id === it.id);
                    const pts = [...(from ? [{ x: from.x, y: from.y }] : []), ...it.path, { x: it.x, y: it.y }];
                    if (pts.length < 2) return null;
                    const flat = pts.flatMap((p) => {
                      const c = g.toPx(p.x, p.y);
                      return [c.x, c.y];
                    });
                    return (
                      <Group key={`path-${it.id}`} listening={false}>
                        <Arrow points={flat} stroke={it.color} fill={it.color} strokeWidth={1.6} dash={[7, 5]} pointerLength={9} pointerWidth={8} opacity={0.85} />
                        {it.path.map((p, i) => {
                          const c = g.toPx(p.x, p.y);
                          return <Circle key={i} x={c.x} y={c.y} radius={3} fill={it.color} />;
                        })}
                        {from && (() => {
                          const c = g.toPx(from.x, from.y);
                          return <Circle x={c.x} y={c.y} radius={0.28 * PX} stroke={it.color} dash={[3, 3]} strokeWidth={1} opacity={0.6} />;
                        })()}
                      </Group>
                    );
                  })}

              {/* Items */}
              {state.items.map((it) => {
                const pos = posOf(it);
                const c = g.toPx(pos.x, pos.y);
                const common = {
                  id: `item-${it.id}`,
                  x: c.x,
                  y: c.y,
                  draggable: tool === 'select' && !preview,
                  onMouseDown: (e: Konva.KonvaEventObject<MouseEvent>) => {
                    e.cancelBubble = true;
                    setSelected(it.id);
                  },
                  onTap: () => setSelected(it.id),
                  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => {
                    const m = g.toM(e.target.x(), e.target.y());
                    const nx = snap(m.x, cfg.grid, snapOn);
                    const ny = snap(m.y, cfg.grid, snapOn);
                    const p = g.toPx(nx, ny);
                    e.target.position(p);
                    updateItem(it.id, { x: nx, y: ny });
                  },
                };
                if (it.kind === 'actor') {
                  const r = 0.28 * PX;
                  return (
                    <Group
                      key={it.id}
                      {...common}
                      rotation={it.rotation + g.facing}
                      onTransformEnd={(e) => {
                        const n = e.target;
                        updateItem(it.id, { rotation: Math.round((((n.rotation() - g.facing) % 360) + 360) % 360) });
                        n.scaleX(1);
                        n.scaleY(1);
                      }}
                    >
                      <Circle radius={r} fill={it.color} stroke={selected === it.id ? colors.text : colors.bg} strokeWidth={2} />
                      {/* Facing wedge: points toward the audience at rotation 0 */}
                      <Line points={[-r * 0.55, r * 0.55, 0, r * 1.45, r * 0.55, r * 0.55]} closed fill={it.color} stroke={colors.bg} strokeWidth={1} />
                      <Text text={it.label} y={-r - 16} x={-60} width={120} align="center" fontSize={12} fill={colors.text} rotation={-(it.rotation + g.facing)} offsetX={0} />
                    </Group>
                  );
                }
                return (
                  <Group
                    key={it.id}
                    {...common}
                    rotation={it.rotation}
                    onTransformEnd={(e) => {
                      const n = e.target;
                      updateItem(it.id, {
                        rotation: Math.round(((n.rotation() % 360) + 360) % 360),
                        w: Math.max(0.1, Math.round(it.w * n.scaleX() * 100) / 100),
                        h: Math.max(0.1, Math.round(it.h * n.scaleY() * 100) / 100),
                      });
                      n.scaleX(1);
                      n.scaleY(1);
                    }}
                  >
                    <Rect
                      x={(-it.w * PX) / 2}
                      y={(-it.h * PX) / 2}
                      width={it.w * PX}
                      height={it.h * PX}
                      fill={it.color}
                      opacity={it.kind === 'prop' ? 0.9 : 0.75}
                      stroke={selected === it.id ? colors.text : colors.text3}
                      strokeWidth={1}
                      dash={it.kind === 'prop' ? [3, 2] : undefined}
                      cornerRadius={it.kind === 'prop' ? 3 : 1}
                    />
                    <Text text={it.label} x={(-it.w * PX) / 2} y={-6} width={it.w * PX} align="center" fontSize={11} fill={colors.text} />
                  </Group>
                );
              })}
              <Transformer
                ref={trRef}
                rotateEnabled
                rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
                enabledAnchors={sel?.kind === 'actor' ? [] : ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'middle-left', 'middle-right', 'top-center', 'bottom-center']}
                borderStroke={colors.accent}
                anchorStroke={colors.accent}
                anchorFill={colors.bg}
                anchorSize={8}
              />
            </Layer>
          </Stage>
          {preview && (
            <div className="pointer-events-none absolute left-3 top-3 rounded bg-bg-2/90 px-2.5 py-1 text-[12px] text-warning">
              Ілюстративне відтворення · стан {preview.from + 1} → {preview.from + 2}
            </div>
          )}
          {tool === 'path' && sel && (
            <div className="absolute left-3 top-3 rounded bg-bg-2/90 px-2.5 py-1 text-[12px] text-text-2">
              Режим траєкторії для «{sel.label}»: клацайте по сцені, щоб додати точки шляху з попереднього стану.
            </div>
          )}
        </div>

        {/* Properties */}
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-l border-border p-3 md:block" aria-label="Властивості">
          {sel ? (
            <div className="fade-in space-y-3" key={sel.id}>
              <div className="flex items-center gap-2">
                <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-text-3">{sel.kind === 'actor' ? 'Актор' : sel.kind === 'set' ? 'Декорація' : 'Реквізит'}</span>
                <IconButton icon={Trash2} label="Видалити (Delete)" onClick={deleteSelected} />
              </div>
              <Field label="Підпис">
                <TextInput value={sel.label} onCommit={(v) => updateItem(sel.id, { label: v })} />
              </Field>
              {sel.kind === 'actor' && (
                <Field label="Персонаж">
                  <Select
                    ariaLabel="Персонаж"
                    value={sel.characterId ?? ''}
                    options={[['', '—'] as const, ...characters.map((c) => [c.id, c.name] as const)]}
                    onChange={(v) => updateItem(sel.id, { characterId: v || undefined, label: characters.find((c) => c.id === v)?.name ?? sel.label })}
                  />
                </Field>
              )}
              <div className="grid grid-cols-3 gap-2">
                <Field label="X, м">
                  <input type="number" step={0.1} className="field" value={sel.x} onChange={(e) => updateItem(sel.id, { x: Number(e.target.value) })} />
                </Field>
                <Field label="Y, м">
                  <input type="number" step={0.1} className="field" value={sel.y} onChange={(e) => updateItem(sel.id, { y: Number(e.target.value) })} />
                </Field>
                <Field label="Кут °">
                  <input type="number" step={15} className="field" value={sel.rotation} onChange={(e) => updateItem(sel.id, { rotation: ((Number(e.target.value) % 360) + 360) % 360 })} />
                </Field>
              </div>
              <p className="text-[11.5px] text-text-3">X — від лівого краю сцени (з боку глядача), Y — від авансцени вглиб. Кут 0° — обличчям до глядачів.</p>
              {sel.kind !== 'actor' && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Ширина, м">
                    <input type="number" step={0.1} min={0.1} className="field" value={sel.w} onChange={(e) => updateItem(sel.id, { w: Math.max(0.1, Number(e.target.value)) })} />
                  </Field>
                  <Field label="Глибина, м">
                    <input type="number" step={0.1} min={0.1} className="field" value={sel.h} onChange={(e) => updateItem(sel.id, { h: Math.max(0.1, Number(e.target.value)) })} />
                  </Field>
                </div>
              )}
              <Field label="Колір">
                <input type="color" value={sel.color} onChange={(e) => updateItem(sel.id, { color: e.target.value })} className="h-8 w-full cursor-pointer rounded border border-border bg-transparent" />
              </Field>
              <div className="flex gap-2">
                <Button size="sm" icon={RotateCw} onClick={() => updateItem(sel.id, { rotation: (sel.rotation + 45) % 360 })}>
                  +45°
                </Button>
                <Button
                  size="sm"
                  icon={Copy}
                  onClick={() => {
                    const c = { ...sel, id: uid(), x: sel.x + 0.5, path: [] };
                    updateState({ items: [...state.items, c] });
                    setSelected(c.id);
                  }}
                >
                  Копія
                </Button>
              </div>
              {sel.kind === 'actor' && (
                <>
                  <Field label="Вихід (звідки з’являється)">
                    <TextInput value={sel.entrance ?? ''} onCommit={(v) => updateItem(sel.id, { entrance: v })} placeholder="напр. з лівої куліси" />
                  </Field>
                  <Field label="Ухід (куди йде)">
                    <TextInput value={sel.exit ?? ''} onCommit={(v) => updateItem(sel.id, { exit: v })} placeholder="напр. у глибину сцени" />
                  </Field>
                  <div className="text-[12.5px] text-text-2">
                    Точок траєкторії: {sel.path.length}{' '}
                    {sel.path.length > 0 && (
                      <button type="button" className="ml-1 text-accent-hover underline" onClick={() => updateItem(sel.id, { path: [] })}>
                        очистити
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-text-3">Сцена</div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Ширина, м">
                  <input type="number" min={2} max={60} step={0.5} className="field" value={cfg.width} onChange={(e) => commit({ ...bk, stage: { ...cfg, width: Math.max(2, Number(e.target.value)) } })} />
                </Field>
                <Field label="Глибина, м">
                  <input type="number" min={2} max={60} step={0.5} className="field" value={cfg.depth} onChange={(e) => commit({ ...bk, stage: { ...cfg, depth: Math.max(2, Number(e.target.value)) } })} />
                </Field>
                <Field label="Куліси, м">
                  <input type="number" min={0} max={10} step={0.5} className="field" value={cfg.wings} onChange={(e) => commit({ ...bk, stage: { ...cfg, wings: Math.max(0, Number(e.target.value)) } })} />
                </Field>
                <Field label="Закулісся, м">
                  <input type="number" min={0} max={10} step={0.5} className="field" value={cfg.backstage} onChange={(e) => commit({ ...bk, stage: { ...cfg, backstage: Math.max(0, Number(e.target.value)) } })} />
                </Field>
              </div>
              <Field label="Глядачі">
                <Select ariaLabel="Розташування глядачів" value={cfg.audience} options={AUDIENCE} onChange={(v) => commit({ ...bk, stage: { ...cfg, audience: v } })} />
              </Field>
              <Field label="Крок сітки, м">
                <Select
                  ariaLabel="Крок сітки"
                  value={String(cfg.grid)}
                  options={[['0.25', '0,25'], ['0.5', '0,5'], ['1', '1']] as const}
                  onChange={(v) => commit({ ...bk, stage: { ...cfg, grid: Number(v) } })}
                />
              </Field>
              <div className="h-px bg-border" />
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-text-3">Стан {stateIdx + 1}</span>
                <div className="flex">
                  <IconButton icon={ArrowLeft} label="Перемістити стан ліворуч" className="h-6 w-6" disabled={stateIdx === 0} onClick={() => {
                    const s = [...bk.states];
                    [s[stateIdx - 1], s[stateIdx]] = [s[stateIdx]!, s[stateIdx - 1]!];
                    commit({ ...bk, states: s });
                    setStateIdx(stateIdx - 1);
                  }} />
                  <IconButton icon={ArrowRight} label="Перемістити стан праворуч" className="h-6 w-6" disabled={stateIdx === bk.states.length - 1} onClick={() => {
                    const s = [...bk.states];
                    [s[stateIdx + 1], s[stateIdx]] = [s[stateIdx]!, s[stateIdx + 1]!];
                    commit({ ...bk, states: s });
                    setStateIdx(stateIdx + 1);
                  }} />
                  <IconButton
                    icon={Trash2}
                    label="Видалити стан"
                    className="h-6 w-6"
                    disabled={bk.states.length < 2}
                    onClick={async () => {
                      if (await confirmAction('Видалити стан?', `Стан «${state.name}» буде видалено.`, { confirmLabel: 'Видалити' })) {
                        commit({ ...bk, states: bk.states.filter((_, i) => i !== stateIdx) });
                        setStateIdx(Math.max(0, stateIdx - 1));
                      }
                    }}
                  />
                </div>
              </div>
              <Field label="Назва стану">
                <TextInput value={state.name} onCommit={(v) => updateState({ name: v || `Стан ${stateIdx + 1}` })} />
              </Field>
              <Field label="Нотатки до стану">
                <TextInput multiline rows={3} value={state.notes} onCommit={(v) => updateState({ notes: v })} />
              </Field>
              <Field label="Нотатки до мізансцени">
                <TextInput multiline rows={3} value={bk.notes} onCommit={(v) => commit({ ...bk, notes: v })} />
              </Field>
              <p className="text-[11.5px] text-text-3">Коліщатко — масштаб, перетягування порожнього місця — панорама. Об’єкт: стрілки — зсув, R — поворот, Delete — видалити.</p>
            </div>
          )}
        </aside>
      </div>
      <LinkPicker
        productionId={productionId}
        open={pickScene}
        onClose={() => setPickScene(false)}
        kinds={['block']}
        onPick={async (l) => {
          const versions = await db.scriptVersions.where('productionId').equals(productionId).toArray();
          const v = versions.find((x) => x.blocks.some((b) => b.id === l.id));
          commit({ ...bk, blockRef: { versionId: v?.id ?? '', blockId: l.id, label: l.label } });
          toast('Мізансцену прив’язано до фрагмента тексту');
        }}
      />
    </div>
  );
}
