import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Search, CornerDownLeft, Moon, Sparkles, Maximize2, Download } from 'lucide-react';
import { MODULES } from './modules';
import { useUi } from './store';
import { useProduction } from './hooks';
import { searchProduction, type SearchHit } from '../lib/search';
import { cx } from '../ui/kit';

interface Item {
  key: string;
  group: string;
  title: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPalette);
  const ui = useUi();
  const navigate = useNavigate();
  const { production } = useProduction();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [sel, setSel] = useState(0);
  const dlg = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setQ('');
      setSel(0);
      setTimeout(() => input.current?.focus(), 0);
    }
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!production || q.trim().length < 2) {
      setHits([]);
      return;
    }
    let cancel = false;
    const t = setTimeout(() => {
      void searchProduction(production.id, q).then((h) => !cancel && setHits(h));
    }, 150);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [q, production]);

  const items: Item[] = useMemo(() => {
    const go = (path: string) => () => {
      navigate(path);
      setOpen(false);
    };
    const ql = q.trim().toLowerCase();
    const commands: Item[] = ([
      ...MODULES.map((m) => ({ key: `m-${m.id}`, group: 'Модулі', title: m.label, hint: m.hint, run: go(`/${m.id}`) })),
      { key: 'c-theme', group: 'Команди', title: 'Перемкнути тему', run: () => (ui.setTheme(ui.theme === 'dark' ? 'light' : 'dark'), setOpen(false)) },
      { key: 'c-ai', group: 'Команди', title: 'Відкрити помічника «Помреж»', run: () => (ui.toggleAi(true), setOpen(false)) },
      { key: 'c-focus', group: 'Команди', title: 'Режим зосередження', run: () => (ui.toggleFocus(), setOpen(false)) },
      { key: 'c-backup', group: 'Команди', title: 'Створити резервну копію', run: go('/settings?tab=data') },
      { key: 'c-dev', group: 'Команди', title: 'Чек-лист розробки', run: go('/settings?tab=dev') },
      { key: 'c-ai-settings', group: 'Команди', title: 'Підключення ШІ', run: go('/settings?tab=ai') },
    ] as Item[]).filter((c) => !ql || c.title.toLowerCase().includes(ql) || (c.hint ?? '').toLowerCase().includes(ql));
    const found: Item[] = hits.map((h, i) => ({ key: `h-${i}`, group: `Знайдено`, title: `${h.module}: ${h.title}`, hint: h.snippet, run: go(h.path) }));
    return [...commands, ...found];
  }, [q, hits, navigate, setOpen, ui]);

  useEffect(() => setSel(0), [q]);

  const icons: Record<string, typeof Moon> = { 'c-theme': Moon, 'c-ai': Sparkles, 'c-focus': Maximize2, 'c-backup': Download };

  return (
    <dialog
      ref={dlg}
      onClose={() => setOpen(false)}
      onCancel={(e) => {
        e.preventDefault();
        setOpen(false);
      }}
      onClick={(e) => e.target === dlg.current && setOpen(false)}
      className="mx-auto mt-[12vh] w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-xl border border-border bg-bg-2 p-0 text-text shadow-[var(--shadow)]"
      aria-label="Пошук і команди"
    >
      <div className="flex items-center gap-2 border-b border-border px-4">
        <Search size={16} className="text-text-3" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Шукати в постановці або виконати команду…"
          aria-label="Пошуковий запит"
          className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-text-3"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSel((s) => Math.min(items.length - 1, s + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSel((s) => Math.max(0, s - 1));
            } else if (e.key === 'Enter') {
              items[sel]?.run();
            }
          }}
        />
      </div>
      <ul className="max-h-[55vh] overflow-y-auto p-1.5" role="listbox" aria-label="Результати">
        {items.length === 0 && <li className="px-3 py-6 text-center text-text-3">Нічого не знайдено</li>}
        {items.map((it, i) => {
          const Icon = icons[it.key] ?? MODULES.find((m) => `m-${m.id}` === it.key)?.icon;
          const groupStart = i === 0 || items[i - 1]!.group !== it.group;
          return (
            <li key={it.key}>
              {groupStart && <div className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-3">{it.group}</div>}
              <button
                type="button"
                role="option"
                aria-selected={i === sel}
                onMouseEnter={() => setSel(i)}
                onClick={it.run}
                className={cx('flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left', i === sel && 'bg-surface')}
              >
                {Icon && <Icon size={15} className="mt-0.5 shrink-0 text-text-3" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px]">{it.title}</span>
                  {it.hint && <span className="block truncate text-[12px] text-text-3">{it.hint}</span>}
                </span>
                {i === sel && <CornerDownLeft size={13} className="mt-1 text-text-3" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-border px-4 py-2 text-[11.5px] text-text-3">↑↓ — вибір · Enter — відкрити · Esc — закрити · пошук від 2 символів</div>
    </dialog>
  );
}
