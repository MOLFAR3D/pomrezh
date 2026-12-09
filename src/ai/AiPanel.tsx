import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { ClipboardCopy, ClipboardPaste, FileDown, GitCompare, NotebookPen, Plus, RefreshCw, Send, Trash2, X, ShieldAlert, Eye } from 'lucide-react';
import { db } from '../db/db';
import { nowIso, todayIso, uid } from '../db/repo';
import { useProduction } from '../app/hooks';
import { moduleById } from '../app/modules';
import type { AiConversation, AiMessage, AiProposal } from '../db/types';
import { ANALYSIS_SECTIONS, CHARACTER_FIELDS, CONCEPT_SECTIONS } from '../db/types';
import { Badge, Button, Field, IconButton, Modal, Select, Tabs, cx, toast, confirmAction } from '../ui/kit';
import { CONTEXT_OPTIONS, SYSTEM_PROMPT, buildContext, loadSelection, renderContext, saveSelection, type ContextItem, type ContextSelection } from './context';
import { BridgeError, bridgeChat, bridgeStatus, loadBridgeConfig, type BridgeConfig, type BridgeStatus } from './providers';
import { useAiBus } from './bus';
import { createProposal } from './proposals';
import { ProposalReview } from './ProposalReview';
import { downloadText } from '../lib/download';
import { escapeHtml } from '../lib/sanitize';

type Conn = { state: 'checking' } | { state: 'manual'; reason: string } | { state: 'bridge'; status: BridgeStatus; cfg: BridgeConfig };

export function useConnection(): [Conn, () => void] {
  const [conn, setConn] = useState<Conn>({ state: 'checking' });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const cfg = await loadBridgeConfig();
      if (!cfg.token) return alive && setConn({ state: 'manual', reason: 'Міст не налаштовано' });
      try {
        const status = await bridgeStatus(cfg);
        if (alive) setConn({ state: 'bridge', status, cfg });
      } catch (e) {
        if (alive) setConn({ state: 'manual', reason: e instanceof Error ? e.message : 'Міст недоступний' });
      }
    })();
    return () => {
      alive = false;
    };
  }, [n]);
  return [conn, () => (setConn({ state: 'checking' }), setN((x) => x + 1))];
}

export function AiPanel({ module, onClose }: { module: string; onClose: () => void }) {
  const { production } = useProduction();
  const [tab, setTab] = useState<'chat' | 'context' | 'proposals'>('chat');
  const [conn, recheck] = useConnection();
  const pending = useLiveQuery(() => (production ? db.aiProposals.where('productionId').equals(production.id).filter((p) => p.status === 'pending').count() : 0), [production?.id]) ?? 0;
  if (!production) return null;
  const readyBackends = conn.state === 'bridge' ? conn.status.backends.filter((b) => b.ready && (!b.paid || conn.cfg.allowPaid)) : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <span className="font-display text-[17px]">Помреж</span>
        {conn.state === 'checking' ? (
          <Badge>перевірка…</Badge>
        ) : conn.state === 'bridge' && readyBackends.length ? (
          <Badge tone="success" className="max-w-40 truncate">
            міст: {readyBackends.map((b) => b.label).join(', ')}
          </Badge>
        ) : (
          <Badge tone="warning" className="max-w-48 truncate">
            ручний обмін
          </Badge>
        )}
        <IconButton icon={RefreshCw} label="Перевірити з’єднання" className="h-6 w-6" onClick={recheck} />
        <span className="flex-1" />
        <IconButton icon={X} label="Закрити помічника" onClick={onClose} />
      </div>
      <div className="px-3 pt-2">
        <Tabs
          tabs={[
            ['chat', 'Розмова'],
            ['context', 'Контекст'],
            ['proposals', `Пропозиції${pending ? ` · ${pending}` : ''}`],
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === 'chat' && <Chat productionId={production.id} module={module} conn={conn} />}
        {tab === 'context' && <ContextTab productionId={production.id} module={module} />}
        {tab === 'proposals' && <ProposalsTab productionId={production.id} />}
      </div>
    </div>
  );
}

function Chat({ productionId, module, conn }: { productionId: string; module: string; conn: Conn }) {
  const modLabel = moduleById(module)?.label ?? module;
  const convs = useLiveQuery(() => db.aiConversations.where('productionId').equals(productionId).toArray(), [productionId]) ?? [];
  const [convId, setConvId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [copyFallback, setCopyFallback] = useState<string | null>(null);
  /** Copies to the clipboard; if the browser refuses, shows the text for manual copying instead of pretending. */
  const copyText = async (text: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
    } catch {
      setCopyFallback(text);
    }
  };
  const [proposeFrom, setProposeFrom] = useState<AiMessage | null>(null);
  const draft = useAiBus((s) => s.draft);
  const listRef = useRef<HTMLDivElement>(null);
  const [backend, setBackend] = useState<string>('');

  const scoped = convs.filter((c) => c.module === module || c.module === 'global').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const conv = convs.find((c) => c.id === convId) ?? scoped.find((c) => c.module === module) ?? null;

  useEffect(() => {
    if (draft) setInput(draft.text);
  }, [draft]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [conv?.messages.length]);

  const ready = conn.state === 'bridge' ? conn.status.backends.filter((b) => b.ready && (!b.paid || conn.cfg.allowPaid)) : [];
  const chosen = ready.find((b) => b.id === backend) ?? ready.find((b) => b.id === (conn.state === 'bridge' ? conn.cfg.backend : undefined)) ?? ready[0];

  const ensureConv = async (): Promise<AiConversation> => {
    if (conv) return conv;
    const c: AiConversation = { id: uid(), productionId, module, title: `${modLabel}: розмова`, messages: [], createdAt: nowIso(), updatedAt: nowIso() };
    await db.aiConversations.add(c);
    setConvId(c.id);
    return c;
  };

  const appendMessages = async (c: AiConversation, msgs: AiMessage[]) => {
    const fresh = (await db.aiConversations.get(c.id)) ?? c;
    await db.aiConversations.put({ ...fresh, messages: [...fresh.messages, ...msgs], updatedAt: nowIso() });
  };

  const buildPrompt = async (c: AiConversation, question: string) => {
    const sel = await loadSelection(productionId);
    const items = await buildContext(productionId, sel, module);
    const ctx = renderContext(items, modLabel);
    const history = c.messages.filter((m) => m.role !== 'system-note').slice(-12);
    return { items, system: `${SYSTEM_PROMPT}\n\n${ctx}`, history, question };
  };

  const send = async () => {
    const q = input.trim();
    if (!q || busy) return;
    setError(null);
    const c = await ensureConv();
    const { items, system, history } = await buildPrompt(c, q);
    const userMsg: AiMessage = { id: uid(), role: 'user', content: q, at: nowIso(), contextLabels: items.map((i) => i.label) };
    if (!chosen || conn.state !== 'bridge') {
      // Manual exchange: copy the full prompt for an external AI.
      const text = manualPrompt(system, history, q);
      await appendMessages(c, [userMsg]);
      setInput('');
      await copyText(text, 'Запит із контекстом скопійовано. Вставте його у зовнішній ШІ, а відповідь — кнопкою «Вставити відповідь».');
      return;
    }
    setBusy(true);
    await appendMessages(c, [userMsg]);
    setInput('');
    try {
      const res = await bridgeChat(conn.cfg, {
        backend: chosen.id,
        system,
        messages: [...history.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })), { role: 'user', content: q }],
        paidConsent: chosen.paid && conn.cfg.allowPaid,
      });
      await appendMessages(c, [{ id: uid(), role: 'assistant', content: res.text, at: nowIso(), provider: `${chosen.label}${res.model ? ` · ${res.model}` : ''}` }]);
    } catch (e) {
      setError(e instanceof BridgeError || e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const copyPrompt = async () => {
    const c = conv ?? (await ensureConv());
    const { system, history } = await buildPrompt(c, input.trim());
    await copyText(manualPrompt(system, history, input.trim()), 'Запит із контекстом скопійовано');
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 px-3 pb-2">
        <select
          className="field !h-7 !py-0 text-[12.5px]"
          aria-label="Розмова"
          value={conv?.id ?? ''}
          onChange={(e) => setConvId(e.target.value || null)}
        >
          {!conv && <option value="">Нова розмова · {modLabel}</option>}
          {scoped.map((c) => (
            <option key={c.id} value={c.id}>
              {c.module === 'global' ? 'Загальна: ' : ''}
              {c.title}
            </option>
          ))}
        </select>
        <IconButton
          icon={Plus}
          label="Нова розмова"
          className="h-7 w-7"
          onClick={async () => {
            const c: AiConversation = { id: uid(), productionId, module, title: `${modLabel}: ${new Date().toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`, messages: [], createdAt: nowIso(), updatedAt: nowIso() };
            await db.aiConversations.add(c);
            setConvId(c.id);
          }}
        />
        {conv && (
          <>
            <IconButton icon={FileDown} label="Зберегти розмову як .md" className="h-7 w-7" onClick={() => downloadText(conv.messages.map((m) => `**${m.role === 'user' ? 'Режисер' : 'Помреж'}** (${new Date(m.at).toLocaleString('uk-UA')}${m.provider ? ', ' + m.provider : ''}):\n\n${m.content}`).join('\n\n---\n\n'), `${conv.title}.md`, 'text/markdown;charset=utf-8')} />
            <IconButton
              icon={Trash2}
              label="Видалити розмову"
              className="h-7 w-7"
              onClick={async () => {
                if (await confirmAction('Видалити розмову?', 'Історію цієї розмови буде видалено з браузера.', { confirmLabel: 'Видалити' })) {
                  await db.aiConversations.delete(conv.id);
                  setConvId(null);
                }
              }}
            />
          </>
        )}
      </div>
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3" aria-live="polite">
        {(!conv || conv.messages.length === 0) && (
          <div className="rounded-lg border border-border p-3 text-[13px] text-text-2">
            <p>
              «Помреж» допомагає думати: ставить запитання, шукає суперечності, пропонує альтернативи. Він не ухвалює художніх рішень і не змінює ваші матеріали без вашого підтвердження.
            </p>
            {conn.state !== 'bridge' && (
              <p className="mt-2 text-text-3">
                Зараз режим ручного обміну: запит із вибраним контекстом копіюється, ви вставляєте його в ChatGPT чи Claude, а відповідь — сюди.{' '}
                <Link to="/settings?tab=ai" className="underline">
                  Підключення ШІ
                </Link>
              </p>
            )}
          </div>
        )}
        {conv?.messages.map((m) => (
          <div key={m.id} className={cx('rounded-lg px-3 py-2', m.role === 'user' ? 'ml-6 bg-surface' : 'mr-2 border border-border bg-bg')}>
            <div className="mb-1 flex items-center gap-2 text-[11px] text-text-3">
              <span className="font-medium uppercase tracking-wide">{m.role === 'user' ? 'Ви' : 'Помреж'}</span>
              {m.provider && <span>· {m.provider}</span>}
              <span className="ml-auto">{new Date(m.at).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed">{m.content}</div>
            {m.contextLabels && m.contextLabels.length > 0 && <div className="mt-1 text-[11px] text-text-3">Контекст: {m.contextLabels.join(', ')}</div>}
            {m.role === 'assistant' && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" icon={ClipboardCopy} onClick={() => void navigator.clipboard.writeText(m.content).then(() => toast('Скопійовано'))}>
                  Копіювати
                </Button>
                <Button size="sm" variant="ghost" icon={GitCompare} onClick={() => setProposeFrom(m)}>
                  Як пропозицію змін
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={NotebookPen}
                  onClick={async () => {
                    await db.journal.add({
                      id: uid(),
                      productionId,
                      date: todayIso(),
                      kind: 'idea',
                      title: 'Нотатка з розмови з ШІ (не перевірено)',
                      body: `<p><em>Згенеровано ШІ (${escapeHtml(m.provider ?? 'невідомо')}). Не є рішенням режисера.</em></p>${m.content
                        .split(/\n\s*\n/)
                        .map((p) => `<p>${escapeHtml(p)}</p>`)
                        .join('')}`,
                      tags: ['ші'],
                      links: [],
                      createdAt: nowIso(),
                      updatedAt: nowIso(),
                    });
                    toast('Збережено в журнал із позначкою «ші»');
                  }}
                >
                  У журнал
                </Button>
              </div>
            )}
          </div>
        ))}
        {busy && <div className="text-[13px] text-text-3">Помреж думає…</div>}
        {error && (
          <div className="rounded-md border border-danger/50 bg-danger/10 p-2 text-[12.5px] text-danger" role="alert">
            {error}
          </div>
        )}
      </div>
      <div className="border-t border-border p-3">
        {ready.length > 1 && (
          <select className="field mb-2 !h-7 !py-0 text-[12px]" aria-label="Постачальник" value={chosen?.id ?? ''} onChange={(e) => setBackend(e.target.value)}>
            {ready.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
                {b.paid ? ' (платно)' : ''}
              </option>
            ))}
          </select>
        )}
        <textarea
          className="field text-[13.5px]"
          rows={3}
          placeholder={chosen ? 'Запитайте Помрежа… (Ctrl+Enter — надіслати)' : 'Сформулюйте запит… (Ctrl+Enter — скопіювати з контекстом)'}
          value={input}
          aria-label="Повідомлення помічнику"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send();
          }}
        />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {chosen ? (
            <Button variant="primary" icon={Send} disabled={busy || !input.trim()} onClick={() => void send()}>
              Надіслати
            </Button>
          ) : (
            <Button variant="primary" icon={ClipboardCopy} disabled={!input.trim()} onClick={() => void send()}>
              Скопіювати запит
            </Button>
          )}
          {chosen && (
            <IconButton icon={ClipboardCopy} label="Скопіювати запит з контекстом для іншого ШІ" onClick={() => void copyPrompt()} />
          )}
          <Button variant="ghost" icon={ClipboardPaste} onClick={() => setPasteOpen(true)}>
            Вставити відповідь
          </Button>
        </div>
        {chosen?.paid && <p className="mt-1 text-[11.5px] text-warning">Цей постачальник тарифікує кожен запит за вашим API-ключем.</p>}
      </div>
      <Modal open={copyFallback !== null} onClose={() => setCopyFallback(null)} title="Скопіюйте запит вручну" wide footer={<Button onClick={() => setCopyFallback(null)}>Готово</Button>}>
        <p className="mb-2 text-[13px] text-text-2">Браузер не дозволив записати в буфер обміну. Виділіть текст нижче (Ctrl+A, Ctrl+C) і вставте у зовнішній ШІ.</p>
        <textarea className="field font-mono text-[12px]" rows={16} readOnly value={copyFallback ?? ''} aria-label="Текст запиту" onFocus={(e) => e.currentTarget.select()} autoFocus />
      </Modal>
      <PasteAnswer
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onSave={async (text, source) => {
          const c = await ensureConv();
          await appendMessages(c, [{ id: uid(), role: 'assistant', content: text, at: nowIso(), provider: `вставлено вручну${source ? ` · ${source}` : ''}` }]);
          setPasteOpen(false);
        }}
      />
      <ProposeDialog productionId={productionId} message={proposeFrom} onClose={() => setProposeFrom(null)} conversationId={conv?.id} />
    </div>
  );
}

function manualPrompt(system: string, history: AiMessage[], q: string): string {
  return `${system}\n\n${history.map((m) => `${m.role === 'user' ? 'РЕЖИСЕР' : 'ПОМРЕЖ'}: ${m.content}`).join('\n\n')}\n\nРЕЖИСЕР: ${q}`;
}

function PasteAnswer({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (t: string, source: string) => void }) {
  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  useEffect(() => {
    if (open) setText('');
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Вставити відповідь зовнішнього ШІ"
      footer={
        <>
          <Button onClick={onClose}>Скасувати</Button>
          <Button variant="primary" disabled={!text.trim()} onClick={() => onSave(text.trim(), source.trim())}>
            Зберегти в розмові
          </Button>
        </>
      }
    >
      <Field label="Звідки відповідь (необов’язково)">
        <input className="field" value={source} onChange={(e) => setSource(e.target.value)} placeholder="напр. ChatGPT, Claude" />
      </Field>
      <textarea className="field mt-3" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="Вставте текст відповіді…" aria-label="Текст відповіді" autoFocus />
      <p className="mt-2 text-[12px] text-text-3">Відповідь зберігається як повідомлення ШІ з позначкою «вставлено вручну» і нічого не змінює у ваших матеріалах.</p>
    </Modal>
  );
}

type TargetTable = AiProposal['target']['table'];

function ProposeDialog({ productionId, message, onClose, conversationId }: { productionId: string; message: AiMessage | null; onClose: () => void; conversationId?: string }) {
  const [table, setTable] = useState<TargetTable>('interpretations');
  const [recordId, setRecordId] = useState('');
  const [field, setField] = useState('');
  const records = useLiveQuery(async () => {
    if (!message) return [];
    const rows = (await db.table(table).where('productionId').equals(productionId).toArray()) as Record<string, unknown>[];
    return rows.filter((r) => r.parentId !== '__slides__').map((r) => ({ id: String(r.id), label: String(r.name ?? r.title ?? r.date ?? 'Без назви') }));
  }, [table, productionId, message]);
  const fields: readonly (readonly [string, string])[] =
    table === 'interpretations' ? ANALYSIS_SECTIONS : table === 'concepts' ? CONCEPT_SECTIONS : table === 'characters' ? CHARACTER_FIELDS : table === 'journal' ? [['body', 'Текст запису']] : [['body', 'Текст розділу']];
  useEffect(() => {
    setRecordId('');
    setField(fields[0]?.[0] ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table]);
  const rec = records?.find((r) => r.id === recordId) ?? records?.[0];
  return (
    <Modal
      open={!!message}
      onClose={onClose}
      title="Створити пропозицію змін"
      footer={
        <>
          <Button onClick={onClose}>Скасувати</Button>
          <Button
            variant="primary"
            disabled={!rec || !field}
            onClick={async () => {
              if (!message || !rec) return;
              await createProposal({
                productionId,
                conversationId,
                target: { table, id: rec.id, field, label: `${rec.label} → ${fields.find((f) => f[0] === field)?.[1] ?? field}` },
                proposed: message.content,
              });
              toast('Пропозицію створено. Перегляньте її на вкладці «Пропозиції».');
              onClose();
            }}
          >
            Створити пропозицію
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-text-2">Текст відповіді стане пропозицією. Нічого не зміниться, доки ви не переглянете порівняння й не приймете зміни.</p>
      <div className="space-y-3">
        <Field label="Куди">
          <Select
            ariaLabel="Тип матеріалу"
            value={table}
            options={[
              ['interpretations', 'Драматургічний аналіз'],
              ['concepts', 'Концепція'],
              ['characters', 'Профіль персонажа'],
              ['journal', 'Запис журналу'],
              ['diploma', 'Розділ диплома'],
            ]}
            onChange={setTable}
          />
        </Field>
        <Field label="Документ">
          {records && records.length === 0 ? (
            <p className="text-[13px] text-text-3">Немає документів цього типу.</p>
          ) : (
            <Select ariaLabel="Документ" value={rec?.id ?? ''} options={(records ?? []).map((r) => [r.id, r.label] as const)} onChange={setRecordId} />
          )}
        </Field>
        <Field label="Розділ / поле">
          <Select ariaLabel="Поле" value={field} options={fields} onChange={setField} />
        </Field>
      </div>
    </Modal>
  );
}

function ContextTab({ productionId, module }: { productionId: string; module: string }) {
  const [sel, setSel] = useState<ContextSelection | null>(null);
  const [items, setItems] = useState<ContextItem[]>([]);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    void loadSelection(productionId).then(setSel);
  }, [productionId]);
  useEffect(() => {
    if (sel) void buildContext(productionId, sel, module).then(setItems);
  }, [sel, productionId, module]);
  const total = useMemo(() => items.reduce((n, i) => n + i.text.length, 0), [items]);
  if (!sel) return null;
  return (
    <div className="h-full overflow-y-auto px-3 pb-4">
      <p className="mb-3 text-[12.5px] text-text-2">
        Оберіть, які матеріали можна передавати зовнішньому ШІ. Надсилається лише вибране, з позначками походження. Позначене <ShieldAlert size={12} className="inline text-warning" /> може містити конфіденційні чи персональні дані.
      </p>
      <ul className="space-y-1.5">
        {CONTEXT_OPTIONS.map((o) => (
          <li key={o.key}>
            <label className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-surface">
              <input
                type="checkbox"
                className="mt-1"
                checked={sel[o.key]}
                onChange={async (e) => {
                  const next = { ...sel, [o.key]: e.target.checked };
                  setSel(next);
                  await saveSelection(productionId, next);
                }}
              />
              <span>
                <span className="flex items-center gap-1 text-[13.5px]">
                  {o.label} {o.sensitive && <ShieldAlert size={12} className="text-warning" aria-label="конфіденційно" />}
                </span>
                <span className="block text-[12px] text-text-3">{o.hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-3 rounded-md border border-border p-2 text-[12.5px] text-text-2">
        До запиту увійде {items.length} фрагмент(ів), ≈ {total.toLocaleString('uk-UA')} символів.
        <Button size="sm" variant="ghost" icon={Eye} className="ml-1" onClick={() => setPreview(!preview)}>
          {preview ? 'Сховати' : 'Переглянути'}
        </Button>
      </div>
      {preview && <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-bg p-2 text-[11.5px] text-text-2">{renderContext(items, moduleById(module)?.label ?? module)}</pre>}
    </div>
  );
}

function ProposalsTab({ productionId }: { productionId: string }) {
  const proposals = useLiveQuery(() => db.aiProposals.where('productionId').equals(productionId).toArray(), [productionId]) ?? [];
  const [open, setOpen] = useState<AiProposal | null>(null);
  const sorted = [...proposals].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="h-full overflow-y-auto px-3 pb-4">
      {sorted.length === 0 && <p className="text-[13px] text-text-3">Пропозицій немає. Створіть її з відповіді помічника кнопкою «Як пропозицію змін».</p>}
      <ul className="space-y-2">
        {sorted.map((p) => (
          <li key={p.id} className="rounded-md border border-border p-2.5">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px]">{p.target.label}</span>
              <Badge tone={p.status === 'pending' ? 'accent' : p.status === 'accepted' ? 'success' : 'neutral'}>{p.status === 'pending' ? 'очікує' : p.status === 'accepted' ? 'прийнято' : 'відхилено'}</Badge>
            </div>
            <div className="mt-1 line-clamp-2 text-[12px] text-text-3">{p.proposed}</div>
            <div className="mt-1.5 flex gap-1">
              {p.status === 'pending' && (
                <Button size="sm" icon={GitCompare} onClick={() => setOpen(p)}>
                  Переглянути
                </Button>
              )}
              <IconButton icon={Trash2} label="Видалити пропозицію" className="h-7 w-7" onClick={() => void db.aiProposals.delete(p.id)} />
            </div>
          </li>
        ))}
      </ul>
      {open && <ProposalReview proposal={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
