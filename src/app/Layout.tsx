import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronsUpDown,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  PanelLeft,
  Search,
  Sparkles,
  Sun,
  X,
  Plus,
  Check,
  FlaskConical,
} from 'lucide-react';
import { MODULES, moduleById } from './modules';
import { useUi } from './store';
import { useProduction } from './hooks';
import { db } from '../db/db';
import { createProduction } from '../db/repo';
import { cx, IconButton, Badge, toast } from '../ui/kit';
import { CommandPalette } from './CommandPalette';
import { AiPanel } from '../ai/AiPanel';

function ProductionSwitcher() {
  const { production } = useProduction();
  const setActive = useUi((s) => s.setActiveProduction);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const productions = useLiveQuery(() => db.productions.orderBy('updatedAt').reverse().toArray(), []);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-surface"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-accent font-display text-[15px] text-[#F1EDE6]">
          {(production?.title ?? '?').slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[15px] leading-tight text-text">{production?.title ?? '…'}</div>
          <div className="truncate text-[11.5px] text-text-3">{production?.isDemo ? 'Демонстраційна' : 'Постановка'}</div>
        </div>
        <ChevronsUpDown size={14} className="text-text-3" aria-hidden />
      </button>
      {open && (
        <div className="fade-in absolute left-0 right-0 top-full z-30 mt-1 rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow)]" role="listbox" aria-label="Постановки">
          {productions?.map((p) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={p.id === production?.id}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13.5px] hover:bg-surface-2"
              onClick={() => {
                setActive(p.id);
                setOpen(false);
                navigate('/dashboard');
              }}
            >
              <span className="flex-1 truncate">{p.title}</span>
              {p.isDemo && <Badge>демо</Badge>}
              {p.id === production?.id && <Check size={14} className="text-accent-hover" />}
            </button>
          ))}
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13.5px] text-text-2 hover:bg-surface-2 hover:text-text"
            onClick={async () => {
              const p = await createProduction({ title: 'Нова постановка' });
              setActive(p.id);
              setOpen(false);
              navigate('/settings?tab=production');
              toast('Створено нову постановку');
            }}
          >
            <Plus size={14} /> Нова постановка
          </button>
        </div>
      )}
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex h-full flex-col gap-1 p-2" aria-label="Модулі">
      <ProductionSwitcher />
      <div className="my-1.5 h-px bg-border" />
      <ul className="flex-1 space-y-0.5 overflow-y-auto">
        {MODULES.map((m, i) => (
          <li key={m.id}>
            <NavLink
              to={`/${m.id}`}
              onClick={onNavigate}
              className={({ isActive }) =>
                cx(
                  'group flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13.5px] transition-colors',
                  isActive ? 'bg-surface text-text' : 'text-text-2 hover:bg-surface/60 hover:text-text',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <m.icon size={16} strokeWidth={1.7} className={isActive ? 'text-accent-hover' : ''} aria-hidden />
                  <span className="flex-1 truncate">{m.label}</span>
                  {i < 9 && <kbd className="hidden text-[10.5px] text-text-3 group-hover:inline">Alt+{i + 1}</kbd>}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="px-2.5 pb-1 pt-2 text-[11px] leading-snug text-text-3">
        Дані зберігаються лише в цьому браузері. <NavLink to="/settings?tab=data" className="underline hover:text-text-2" onClick={onNavigate}>Резервні копії</NavLink>
      </div>
    </nav>
  );
}

function useModuleFromPath(): string {
  const loc = useLocation();
  return loc.pathname.split('/')[1] || 'dashboard';
}

function Breadcrumbs() {
  const { production } = useProduction();
  const mod = moduleById(useModuleFromPath());
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
      <span className="truncate text-text-3">{production?.title}</span>
      <span className="text-text-3">/</span>
      <span className="truncate text-text">{mod?.label ?? 'Сторінка'}</span>
      {production?.isDemo && <Badge tone="warning">демо-дані</Badge>}
    </div>
  );
}

function TabStrip() {
  const tabs = useUi((s) => s.tabs);
  const closeTab = useUi((s) => s.closeTab);
  const loc = useLocation();
  const navigate = useNavigate();
  if (tabs.length < 2) return null;
  return (
    <div className="no-print flex items-center gap-0.5 overflow-x-auto border-b border-border bg-bg px-2 max-md:hidden" role="tablist" aria-label="Відкриті модулі">
      {tabs.map((t) => {
        const active = loc.pathname === t.path;
        return (
          <div
            key={t.path}
            className={cx(
              'group flex shrink-0 items-center gap-1 whitespace-nowrap border-b-2 px-2.5 py-1.5 text-[12.5px]',
              active ? 'border-accent-hover text-text' : 'border-transparent text-text-2 hover:text-text',
            )}
          >
            <button type="button" role="tab" aria-selected={active} onClick={() => navigate(t.path)}>
              {t.label}
            </button>
            <button
              type="button"
              aria-label={`Закрити вкладку ${t.label}`}
              className="opacity-0 group-hover:opacity-100 focus:opacity-100"
              onClick={() => {
                closeTab(t.path);
                if (active) navigate('/dashboard');
              }}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function AiResizeHandle() {
  const setW = useUi((s) => s.setAiWidth);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Змінити ширину панелі помічника"
      tabIndex={0}
      className="w-1 cursor-col-resize bg-transparent hover:bg-accent/40 focus:bg-accent/40"
      onKeyDown={(e) => {
        const w = useUi.getState().aiWidth;
        if (e.key === 'ArrowLeft') setW(w + 20);
        if (e.key === 'ArrowRight') setW(w - 20);
      }}
      onPointerDown={(e) => {
        const startX = e.clientX;
        const startW = useUi.getState().aiWidth;
        const move = (ev: PointerEvent) => setW(startW + (startX - ev.clientX));
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const ui = useUi();
  const navigate = useNavigate();
  const loc = useLocation();
  const modId = useModuleFromPath();
  const { production } = useProduction();

  // Theme
  useEffect(() => {
    document.documentElement.dataset.theme = ui.theme;
  }, [ui.theme]);

  // Track open tabs
  useEffect(() => {
    const m = moduleById(modId);
    if (m) ui.openTab({ path: `/${m.id}`, label: m.label });
    ui.setMobileNav(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modId]);

  // Keep the active production id in sync with what is shown.
  useEffect(() => {
    if (production && production.id !== ui.activeProductionId) ui.setActiveProduction(production.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [production?.id]);

  // Global keyboard shortcuts
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ui.setPalette(true);
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        ui.toggleSidebar();
      } else if (mod && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        ui.toggleAi();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        ui.toggleFocus();
      } else if (e.altKey && /^[1-9]$/.test(e.key)) {
        const m = MODULES[Number(e.key) - 1];
        if (m) {
          e.preventDefault();
          navigate(`/${m.id}`);
        }
      } else if (e.key === 'Escape' && ui.focusMode) {
        ui.toggleFocus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [ui, navigate]);

  const showSidebar = ui.sidebarOpen && !ui.focusMode;
  const showAi = ui.aiOpen && !ui.focusMode;

  return (
    <div className="flex h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Перейти до вмісту
      </a>
      <div className="flex min-h-0 flex-1">
        {/* Desktop sidebar */}
        {showSidebar && (
          <aside className="no-print hidden w-[248px] shrink-0 border-r border-border bg-bg-2 md:block">
            <Sidebar />
          </aside>
        )}
        {/* Mobile drawer */}
        {ui.mobileNavOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-black/60" onClick={() => ui.setMobileNav(false)} aria-hidden />
            <aside className="fade-in absolute inset-y-0 left-0 w-[82%] max-w-[300px] border-r border-border bg-bg-2" aria-label="Навігація">
              <Sidebar onNavigate={() => ui.setMobileNav(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print flex h-12 shrink-0 items-center gap-1 border-b border-border px-2 md:px-3">
            <IconButton icon={Menu} label="Меню" className="md:hidden" onClick={() => ui.setMobileNav(true)} />
            <IconButton icon={PanelLeft} label="Бічна панель (Ctrl+\)" className="max-md:hidden" onClick={ui.toggleSidebar} />
            <div className="ml-1 min-w-0 flex-1">
              <Breadcrumbs />
            </div>
            <button
              type="button"
              onClick={() => ui.setPalette(true)}
              className="hidden h-8 items-center gap-2 rounded-md border border-border bg-bg-2 px-2.5 text-[12.5px] text-text-3 hover:text-text-2 sm:flex"
              aria-label="Пошук і команди (Ctrl+K)"
            >
              <Search size={14} aria-hidden /> Пошук і команди <kbd className="ml-3 text-[11px]">Ctrl K</kbd>
            </button>
            <IconButton icon={Search} label="Пошук" className="sm:hidden" onClick={() => ui.setPalette(true)} />
            <IconButton icon={ui.focusMode ? Minimize2 : Maximize2} label="Режим зосередження (Ctrl+Shift+F)" onClick={ui.toggleFocus} />
            <IconButton icon={ui.theme === 'dark' ? Sun : Moon} label={ui.theme === 'dark' ? 'Світла тема' : 'Темна тема'} onClick={() => ui.setTheme(ui.theme === 'dark' ? 'light' : 'dark')} />
            <IconButton icon={Sparkles} label="Помічник «Помреж» (Ctrl+J)" active={ui.aiOpen} onClick={() => ui.toggleAi()} />
          </header>
          {!ui.focusMode && <TabStrip />}
          <main id="main" className="min-h-0 flex-1 overflow-y-auto" key={loc.pathname}>
            <Suspense fallback={<div className="p-8 text-text-3">Завантаження модуля…</div>}>{children}</Suspense>
          </main>
          {production?.isDemo && (
            <div className="no-print flex items-center gap-2 border-t border-warning/30 bg-warning/10 px-4 py-1.5 text-[12.5px] text-warning">
              <FlaskConical size={14} aria-hidden /> Це демонстраційна постановка з вигаданими навчальними даними. Ваша робота — у постановці «Невчасно».
            </div>
          )}
        </div>

        {showAi && (
          <>
            <div className="no-print hidden md:flex">
              <AiResizeHandle />
            </div>
            <aside
              className="no-print fixed inset-0 z-40 flex flex-col border-l border-border bg-bg-2 md:static md:z-auto"
              style={{ width: typeof window !== 'undefined' && window.innerWidth >= 768 ? ui.aiWidth : undefined }}
              aria-label="Помічник «Помреж»"
            >
              <AiPanel module={modId} onClose={() => ui.toggleAi(false)} />
            </aside>
          </>
        )}
      </div>
      <CommandPalette />
    </div>
  );
}
