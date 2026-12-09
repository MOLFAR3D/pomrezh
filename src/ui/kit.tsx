import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, X, type LucideIcon } from 'lucide-react';
import { create } from 'zustand';

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; icon?: LucideIcon; size?: 'sm' | 'md' }
>(function Button({ variant = 'secondary', icon: Icon, size = 'md', className, children, type = 'button', ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap select-none',
        size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-8.5 px-3.5 text-[13.5px]',
        variant === 'primary' && 'bg-accent text-[#F1EDE6] hover:bg-accent-hover',
        variant === 'secondary' && 'bg-surface text-text border border-border hover:bg-surface-2',
        variant === 'ghost' && 'text-text-2 hover:text-text hover:bg-surface',
        variant === 'danger' && 'bg-transparent text-danger border border-danger/50 hover:bg-danger/10',
        className,
      )}
      {...rest}
    >
      {Icon && <Icon size={size === 'sm' ? 14 : 15} strokeWidth={1.75} aria-hidden />}
      {children}
    </button>
  );
});

export function IconButton({
  icon: Icon,
  label,
  className,
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex h-8 w-8 items-center justify-center rounded-md text-text-2 hover:text-text hover:bg-surface transition-colors disabled:opacity-40',
        active && 'bg-surface text-text',
        className,
      )}
      {...rest}
    >
      <Icon size={16} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-[12px] font-medium uppercase tracking-wide text-text-3">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-text-3">{hint}</span>}
    </label>
  );
}

/** Text input that commits on blur/Enter so every keystroke does not write to the database. */
export function TextInput({
  value,
  onCommit,
  placeholder,
  className,
  type = 'text',
  ariaLabel,
  multiline,
  rows = 3,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
  type?: string;
  ariaLabel?: string;
  multiline?: boolean;
  rows?: number;
}) {
  const [v, setV] = useState(value);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setV(value);
  }, [value]);
  const commit = () => {
    focused.current = false;
    if (v !== value) onCommit(v);
  };
  if (multiline) {
    return (
      <textarea
        className={cx('field', className)}
        value={v}
        rows={rows}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onFocus={() => (focused.current = true)}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
      />
    );
  }
  return (
    <input
      className={cx('field', className)}
      type={type}
      value={v}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onFocus={() => (focused.current = true)}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly (readonly [T, string])[];
  ariaLabel: string;
  className?: string;
}) {
  return (
    <select className={cx('field', className)} aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] font-medium leading-none whitespace-nowrap',
        tone === 'neutral' && 'bg-surface-2 text-text-2',
        tone === 'accent' && 'bg-accent-soft text-[color:var(--accent-hover)]',
        tone === 'success' && 'bg-success/15 text-success',
        tone === 'warning' && 'bg-warning/15 text-warning',
        tone === 'danger' && 'bg-danger/15 text-danger',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-[11.5px] font-medium uppercase tracking-[0.14em] text-text-3">{eyebrow}</div>}
        <h1 className="font-display text-[26px] leading-tight text-text md:text-[30px]">{title}</h1>
        {subtitle && <div className="mt-1.5 max-w-2xl text-text-2">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Section({
  title,
  children,
  defaultOpen = true,
  actions,
  count,
  id,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  actions?: ReactNode;
  count?: number;
  id?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const cid = useId();
  return (
    <section className="mb-5" id={id}>
      <div className="group flex items-center gap-2 border-b border-border pb-1.5">
        <button
          type="button"
          className="flex flex-1 items-center gap-1.5 text-left text-[13px] font-semibold uppercase tracking-wide text-text-2 hover:text-text"
          aria-expanded={open}
          aria-controls={cid}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          {title}
          {count !== undefined && <span className="font-normal text-text-3">· {count}</span>}
        </button>
        {actions}
      </div>
      {open && (
        <div id={cid} className="pt-3">
          {children}
        </div>
      )}
    </section>
  );
}

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-12 text-center">
      <Icon size={28} strokeWidth={1.25} className="mb-3 text-text-3" aria-hidden />
      <div className="font-display text-lg text-text">{title}</div>
      {text && <p className="mt-1 max-w-md text-text-2">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      className={cx('rounded-lg border border-border bg-bg-2 p-4', onClick && 'cursor-pointer hover:border-text-3/60', className)}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={cx(
        'm-auto max-h-[88vh] w-[calc(100%-2rem)] overflow-hidden rounded-xl border border-border bg-bg-2 p-0 text-text shadow-[var(--shadow)]',
        wide ? 'max-w-4xl' : 'max-w-lg',
      )}
      aria-label={title}
    >
      {open && (
        <div className="flex max-h-[88vh] flex-col">
          <div className="flex items-center justify-between border-b border-border px-5 py-3">
            <h2 className="font-display text-lg">{title}</h2>
            <IconButton icon={X} label="Закрити" onClick={onClose} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

// ---- Confirm dialog (promise-based) ----
interface ConfirmState {
  req?: { title: string; text: string; confirmLabel: string; danger: boolean; resolve: (v: boolean) => void };
  ask: (title: string, text: string, opts?: { confirmLabel?: string; danger?: boolean }) => Promise<boolean>;
  close: (v: boolean) => void;
}

export const useConfirm = create<ConfirmState>((set, get) => ({
  req: undefined,
  ask: (title, text, opts) =>
    new Promise<boolean>((resolve) =>
      set({ req: { title, text, confirmLabel: opts?.confirmLabel ?? 'Підтвердити', danger: opts?.danger ?? true, resolve } }),
    ),
  close: (v) => {
    get().req?.resolve(v);
    set({ req: undefined });
  },
}));

export const confirmAction = (title: string, text: string, opts?: { confirmLabel?: string; danger?: boolean }) =>
  useConfirm.getState().ask(title, text, opts);

export function ConfirmHost() {
  const { req, close } = useConfirm();
  return (
    <Modal
      open={!!req}
      onClose={() => close(false)}
      title={req?.title ?? ''}
      footer={
        <>
          <Button onClick={() => close(false)}>Скасувати</Button>
          <Button variant={req?.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
            {req?.confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-text-2">{req?.text}</p>
    </Modal>
  );
}

// ---- Toasts ----
interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}
interface ToastState {
  toasts: Toast[];
  push: (text: string, tone?: Toast['tone']) => void;
  remove: (id: number) => void;
}
let toastSeq = 0;
export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: (text, tone = 'info') => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, text, tone }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'error' ? 7000 : 3500);
  },
  remove: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
export const toast = (text: string, tone?: Toast['tone']) => useToasts.getState().push(text, tone);

export function ToastHost() {
  const { toasts, remove } = useToasts();
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            'fade-in pointer-events-auto flex items-center gap-3 rounded-lg border bg-surface px-4 py-2.5 text-[13.5px] shadow-[var(--shadow)]',
            t.tone === 'error' ? 'border-danger/60' : t.tone === 'success' ? 'border-success/60' : 'border-border',
          )}
        >
          {t.text}
          <button type="button" className="text-text-3 hover:text-text" aria-label="Закрити сповіщення" onClick={() => remove(t.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full bg-accent-hover transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map(([k, l]) => (
        <button
          key={k}
          role="tab"
          type="button"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={cx(
            '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13.5px] transition-colors',
            value === k ? 'border-accent-hover text-text' : 'border-transparent text-text-2 hover:text-text',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function TagInput({ value, onChange, placeholder = 'Додати тег…' }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [t, setT] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((tag) => (
        <span key={tag} className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 text-[12px] text-text-2">
          #{tag}
          <button type="button" aria-label={`Прибрати тег ${tag}`} onClick={() => onChange(value.filter((x) => x !== tag))}>
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        className="min-w-24 flex-1 bg-transparent text-[13px] outline-none placeholder:text-text-3"
        value={t}
        placeholder={placeholder}
        aria-label="Новий тег"
        onChange={(e) => setT(e.target.value)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ',') && t.trim()) {
            e.preventDefault();
            const nt = t.trim().replace(/^#/, '');
            if (!value.includes(nt)) onChange([...value, nt]);
            setT('');
          }
        }}
      />
    </div>
  );
}
