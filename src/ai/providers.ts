import { getSetting, setSetting } from '../db/repo';

/**
 * AI connectivity. The static web app never holds provider credentials.
 * Model access goes through the optional local bridge (see /bridge), which runs on the
 * user's computer and uses only officially documented mechanisms. Without the bridge the
 * assistant works in "manual exchange" mode (copy context → external AI → paste answer).
 */

export interface BridgeBackend {
  id: 'openai-siwc' | 'claude-code' | 'anthropic-api' | 'openai-api';
  label: string;
  /** Usable for chat right now (verified by the bridge, e.g. signed in / CLI found). */
  ready: boolean;
  /** Costs money per request (API billing) — never used without explicit consent. */
  paid: boolean;
  detail: string;
}

export interface BridgeStatus {
  ok: true;
  version: string;
  backends: BridgeBackend[];
  sync: { snapshotAt?: string; outboxCount: number; mcpWriteAllowed: boolean };
}

export interface BridgeConfig {
  url: string;
  token: string;
  backend?: BridgeBackend['id'];
  allowPaid: boolean;
}

export const DEFAULT_BRIDGE: BridgeConfig = { url: 'http://127.0.0.1:8787', token: '', allowPaid: false };

export async function loadBridgeConfig(): Promise<BridgeConfig> {
  const cfg = await getSetting<Partial<BridgeConfig>>('ai.bridge', {});
  const token = await getSetting<string>('ai.bridgeToken', '');
  return { ...DEFAULT_BRIDGE, ...cfg, token };
}

export async function saveBridgeConfig(cfg: BridgeConfig): Promise<void> {
  const { token, ...rest } = cfg;
  await setSetting('ai.bridge', rest);
  // Kept separately so it is excluded from backups.
  await setSetting('ai.bridgeToken', token);
}

export class BridgeError extends Error {
  constructor(
    message: string,
    public kind: 'unreachable' | 'unauthorized' | 'refused' | 'provider' | 'invalid',
  ) {
    super(message);
  }
}

function validUrl(u: string): URL {
  const url = new URL(u);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') {
    throw new BridgeError('Міст має працювати локально: http://127.0.0.1:<порт>.', 'invalid');
  }
  return url;
}

async function call<T>(cfg: BridgeConfig, path: string, init?: RequestInit, timeoutMs = 8000): Promise<T> {
  const base = validUrl(cfg.url);
  // HTTP headers accept only visible ASCII; otherwise fetch fails before sending and looks like "unreachable".
  if (!/^[\x21-\x7e]*$/.test(cfg.token)) {
    throw new BridgeError('Код сполучення містить недопустимі символи. Скопіюйте його з вікна мосту без змін.', 'unauthorized');
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(new URL(path, base), {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token}`, ...(init?.headers ?? {}) },
    });
  } catch {
    throw new BridgeError('Локальний міст недоступний. Перевірте, що його запущено і що адреса правильна.', 'unreachable');
  } finally {
    clearTimeout(t);
  }
  if (res.status === 401 || res.status === 403) throw new BridgeError('Міст відхилив запит: перевірте код сполучення (токен) і дозволене джерело (origin).', 'unauthorized');
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new BridgeError(body.error ?? `Помилка мосту (${res.status})`, res.status === 409 ? 'refused' : 'provider');
  return body as T;
}

export async function bridgeStatus(cfg: BridgeConfig): Promise<BridgeStatus> {
  const s = await call<BridgeStatus>(cfg, '/status');
  if (!s || s.ok !== true || !Array.isArray(s.backends)) throw new BridgeError('Невідома відповідь: це не міст ПОМРЕЖ.', 'invalid');
  return s;
}

export async function bridgeChat(
  cfg: BridgeConfig,
  req: { backend: BridgeBackend['id']; system: string; messages: { role: 'user' | 'assistant'; content: string }[]; paidConsent: boolean },
): Promise<{ text: string; model?: string }> {
  return call(cfg, '/chat', { method: 'POST', body: JSON.stringify(req) }, 180_000);
}

export async function bridgeStartOpenAiLogin(cfg: BridgeConfig): Promise<{ authorizeUrl: string }> {
  return call(cfg, '/auth/openai/start', { method: 'POST', body: '{}' });
}

export async function bridgeLogoutOpenAi(cfg: BridgeConfig): Promise<void> {
  await call(cfg, '/auth/openai/logout', { method: 'POST', body: '{}' });
}

export async function bridgePushSnapshot(cfg: BridgeConfig, snapshot: unknown): Promise<void> {
  await call(cfg, '/sync/snapshot', { method: 'POST', body: JSON.stringify(snapshot) }, 30_000);
}

export interface OutboxItem {
  id: string;
  productionId: string;
  kind: 'note';
  title: string;
  text: string;
  createdAt: string;
  source: string;
}

export async function bridgeTakeOutbox(cfg: BridgeConfig): Promise<OutboxItem[]> {
  const r = await call<{ items: OutboxItem[] }>(cfg, '/sync/outbox', { method: 'POST', body: '{}' });
  return r.items ?? [];
}
