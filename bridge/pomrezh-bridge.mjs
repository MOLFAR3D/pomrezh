#!/usr/bin/env node
// ПОМРЕЖ — локальний міст для ШІ (необов'язковий).
// Node.js ≥ 20, без сторонніх залежностей. Слухає лише 127.0.0.1.
//
// Що робить:
//  • зберігає облікові дані постачальників ШІ на вашому комп'ютері (не в браузері, не в репозиторії);
//  • надає застосунку ПОМРЕЖ вузький HTTP-інтерфейс: /status, /chat, вхід OpenAI, обмін знімком для MCP;
//  • дозволяє запити лише з дозволених джерел (origin) і лише з кодом сполучення (токеном).
//
// Бекенди:
//  openai-siwc   — «Sign in with ChatGPT» (офіційний PKCE-вхід для open-source/локальних застосунків).
//  claude-code   — офіційний CLI Claude Code у неінтерактивному режимі (вимкнено за замовчуванням,
//                  вмикається прапорцем --enable-claude-code; перевірте умови використання самі).
//  anthropic-api — платний Anthropic API за ключем ANTHROPIC_API_KEY (лише з --allow-paid і згодою в застосунку).
//  openai-api    — платний OpenAI API за ключем OPENAI_API_KEY (лише з --allow-paid і згодою в застосунку).
//
// Запуск:  node bridge/pomrezh-bridge.mjs [--port 8787] [--origin https://<user>.github.io]
//          [--enable-claude-code] [--allow-paid] [--state-dir <тека>]

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const VERSION = '0.1.0';

// ───────────────────────── налаштування ─────────────────────────

function parseArgs(argv) {
  const o = { port: 8787, origins: [], enableClaudeCode: false, allowPaid: false, stateDir: '', quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--port') o.port = Number(next());
    else if (a === '--origin') o.origins.push(String(next()).replace(/\/$/, ''));
    else if (a === '--enable-claude-code') o.enableClaudeCode = true;
    else if (a === '--allow-paid') o.allowPaid = true;
    else if (a === '--state-dir') o.stateDir = String(next());
    else if (a === '--quiet') o.quiet = true;
    else if (a === '--help' || a === '-h') o.help = true;
  }
  return o;
}

const DEFAULT_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

const OPENAI = {
  authorize: 'https://auth.openai.com/api/accounts/authorize',
  token: 'https://auth.openai.com/api/accounts/oauth/token',
  api: 'https://api.openai.com/v1',
  clientId: 'dynamic_agent_client',
  scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
  resource: 'https://api.openai.com/v1',
  callbackPort: 1455,
  callbackPath: '/auth/callback',
};

// ───────────────────────── стан на диску ─────────────────────────

function makeState(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const p = (f) => path.join(dir, f);
  const readJson = (f, fallback) => {
    try {
      return JSON.parse(fs.readFileSync(p(f), 'utf8'));
    } catch {
      return fallback;
    }
  };
  const writeJson = (f, v) => {
    const tmp = p(f) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(v, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, p(f));
  };
  const remove = (f) => fs.rmSync(p(f), { force: true });
  const mtime = (f) => {
    try {
      return fs.statSync(p(f)).mtime.toISOString();
    } catch {
      return undefined;
    }
  };
  return { dir, p, readJson, writeJson, remove, mtime };
}

function loadOrCreateToken(state) {
  const cfg = state.readJson('bridge.json', {});
  if (!cfg.token) {
    cfg.token = crypto.randomBytes(24).toString('base64url');
    cfg.hostId = `urn:uuid:${crypto.randomUUID()}`;
    state.writeJson('bridge.json', cfg);
  }
  if (!cfg.hostId) {
    cfg.hostId = `urn:uuid:${crypto.randomUUID()}`;
    state.writeJson('bridge.json', cfg);
  }
  return cfg;
}

// ───────────────────────── HTTP-утиліти ─────────────────────────

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'Запит завеликий.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Некоректний JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// ───────────────────────── OpenAI: Sign in with ChatGPT ─────────────────────────

function pkce() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function createOpenAi(state, cfg, log) {
  let pending = null; // { verifier, state, server, timer }
  let verified = { at: 0, ok: false, detail: 'Вхід не виконано.' };

  const tokens = () => state.readJson('openai.json', null);

  async function exchange(form) {
    const res = await fetch(OPENAI.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(form).toString(),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) throw new Error(`Обмін токена не вдався (${res.status}): ${body.error_description || body.error || 'невідома помилка'}`);
    const t = {
      access_token: body.access_token,
      refresh_token: body.refresh_token || tokens()?.refresh_token,
      expires_at: Date.now() + (Number(body.expires_in) || 3600) * 1000,
    };
    state.writeJson('openai.json', t);
    verified = { at: 0, ok: false, detail: 'Перевіряється…' };
    return t;
  }

  async function accessToken() {
    const t = tokens();
    if (!t) throw new HttpError(409, 'Вхід через ChatGPT не виконано.');
    if (t.expires_at - Date.now() > 60_000) return t.access_token;
    if (!t.refresh_token) throw new HttpError(409, 'Сеанс ChatGPT завершився. Увійдіть знову.');
    const n = await exchange({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: OPENAI.clientId });
    return n.access_token;
  }

  function stopPending() {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.server.close();
    pending = null;
  }

  async function start() {
    stopPending();
    const { verifier, challenge } = pkce();
    const st = crypto.randomBytes(16).toString('base64url');
    const redirectUri = `http://127.0.0.1:${OPENAI.callbackPort}${OPENAI.callbackPath}`;
    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, redirectUri);
      if (u.pathname !== OPENAI.callbackPath) {
        res.writeHead(404).end();
        return;
      }
      const page = (msg) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'" });
        res.end(`<!doctype html><meta charset="utf-8"><title>ПОМРЕЖ</title><p style="font:16px sans-serif">${msg}</p>`);
      };
      if (!pending || u.searchParams.get('state') !== pending.state) return page('Невідомий або застарілий запит на вхід. Почніть вхід у ПОМРЕЖ знову.');
      const code = u.searchParams.get('code');
      if (!code) return page(`Вхід скасовано: ${u.searchParams.get('error') || 'немає коду'}.`);
      const v = pending.verifier;
      stopPending();
      try {
        await exchange({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: OPENAI.clientId, code_verifier: v });
        page('Вхід виконано. Поверніться до ПОМРЕЖ і натисніть «Перевірити».');
        log('OpenAI: вхід виконано');
      } catch (e) {
        page('Не вдалося завершити вхід. Подробиці — у вікні мосту.');
        log(`OpenAI: ${e.message}`);
      }
    });
    await new Promise((resolve, reject) => {
      server.once('error', (e) => reject(new HttpError(409, `Порт ${OPENAI.callbackPort} зайнятий: ${e.code}. Закрийте програму, що його використовує.`)));
      server.listen(OPENAI.callbackPort, '127.0.0.1', resolve);
    });
    pending = { verifier, state: st, server, timer: setTimeout(stopPending, 10 * 60_000) };
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: OPENAI.clientId,
      redirect_uri: redirectUri,
      scope: OPENAI.scope,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: st,
      resource: OPENAI.resource,
      ext_agent_host_id: cfg.hostId,
    });
    return { authorizeUrl: `${OPENAI.authorize}?${q}` };
  }

  /** Перевірка справжнім безкоштовним запитом (список моделей), кеш 5 хв. */
  async function status() {
    if (!tokens()) return { ready: false, detail: 'Вхід через ChatGPT не виконано.' };
    if (Date.now() - verified.at < 5 * 60_000) return { ready: verified.ok, detail: verified.detail };
    try {
      const res = await fetch(`${OPENAI.api}/models`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        const ids = (body.data || []).map((m) => m.id);
        verified = { at: Date.now(), ok: true, detail: `Перевірено: доступно моделей — ${ids.length}.`, models: ids };
      } else {
        verified = { at: Date.now(), ok: false, detail: `Перевірка не пройшла (HTTP ${res.status}).` };
      }
    } catch (e) {
      verified = { at: Date.now(), ok: false, detail: `Перевірка не вдалася: ${e.message}` };
    }
    return { ready: verified.ok, detail: verified.detail };
  }

  async function chat({ system, messages }) {
    const token = await accessToken();
    const model = process.env.POMREZH_OPENAI_MODEL || verified.models?.[0];
    if (!model) throw new HttpError(409, 'Модель невідома: задайте POMREZH_OPENAI_MODEL або натисніть «Перевірити».');
    // Обмеження SIWC: stream обов'язковий, store:false, без temperature/max_output_tokens, системні вказівки — в instructions.
    const res = await fetch(`${OPENAI.api}/responses`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ model, instructions: system, input: messages.map((m) => ({ role: m.role, content: m.content })), stream: true, store: false }),
    });
    if (!res.ok || !res.body) throw new HttpError(502, `OpenAI відповів помилкою (HTTP ${res.status}).`);
    let text = '';
    let buf = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const event = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for (const line of event.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          try {
            const ev = JSON.parse(data);
            if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') text += ev.delta;
            if (ev.type === 'error' || ev.type === 'response.failed') throw new HttpError(502, `OpenAI: ${ev.error?.message || ev.response?.error?.message || 'помилка'}`);
          } catch (e) {
            if (e instanceof HttpError) throw e;
          }
        }
      }
    }
    return { text, model };
  }

  function logout() {
    stopPending();
    state.remove('openai.json');
    verified = { at: 0, ok: false, detail: 'Вхід не виконано.' };
  }

  return { start, status, chat, logout, stopPending };
}

// ───────────────────────── Claude Code CLI ─────────────────────────

function runProcess(cmd, args, input, timeoutMs) {
  return new Promise((resolve, reject) => {
    // На Windows `claude` — це .cmd, тож потрібна оболонка. Аргументи фіксовані (без даних користувача),
    // а весь вміст іде через stdin, тому ін'єкція в командний рядок неможлива.
    const child = spawn(cmd, args, { shell: process.platform === 'win32', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const t = setTimeout(() => {
      child.kill();
      reject(new Error('Час очікування вичерпано.'));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(t);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve(out);
      else reject(new Error(err.trim().slice(0, 400) || `код виходу ${code}`));
    });
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

function createClaudeCode(enabled) {
  let cache = { at: 0, ready: false, detail: '' };
  async function status() {
    if (!enabled) return { ready: false, detail: 'Вимкнено. Запустіть міст з --enable-claude-code, якщо умови вашої підписки це дозволяють.' };
    if (Date.now() - cache.at < 60_000) return cache;
    try {
      const v = (await runProcess('claude', ['--version'], '', 15_000)).trim();
      cache = { at: Date.now(), ready: true, detail: `Знайдено Claude Code ${v}. Вхід і ліміти — за вашим обліковим записом Claude Code.` };
    } catch (e) {
      cache = { at: Date.now(), ready: false, detail: `CLI «claude» не знайдено або він не працює: ${e.message}` };
    }
    return cache;
  }
  async function chat({ system, messages }) {
    const s = await status();
    if (!s.ready) throw new HttpError(409, s.detail);
    const convo = messages.map((m) => `${m.role === 'user' ? 'КОРИСТУВАЧ' : 'АСИСТЕНТ'}:\n${m.content}`).join('\n\n');
    const prompt = `${system}\n\n=== РОЗМОВА ===\n${convo}\n\nАСИСТЕНТ:`;
    const out = await runProcess('claude', ['-p', '--output-format', 'json', '--tools', process.platform === 'win32' ? '""' : '', '--no-session-persistence', '--strict-mcp-config'], prompt, 170_000);
    let parsed;
    try {
      parsed = JSON.parse(out);
    } catch {
      throw new HttpError(502, 'Claude Code повернув неочікувану відповідь.');
    }
    if (parsed.is_error) throw new HttpError(502, `Claude Code: ${String(parsed.result || 'помилка').slice(0, 300)}`);
    return { text: String(parsed.result ?? ''), model: 'Claude Code' };
  }
  return { status, chat };
}

// ───────────────────────── платні API (лише за явною згодою) ─────────────────────────

function createPaid(allowPaid) {
  const anthropicKey = () => process.env.ANTHROPIC_API_KEY || '';
  const openaiKey = () => process.env.OPENAI_API_KEY || '';
  return {
    anthropicStatus() {
      if (!allowPaid) return { ready: false, detail: 'Платні запити вимкнено (запустіть міст з --allow-paid).' };
      if (!anthropicKey()) return { ready: false, detail: 'Немає ANTHROPIC_API_KEY у середовищі мосту.' };
      return { ready: true, detail: `Ключ задано. Модель: ${process.env.POMREZH_ANTHROPIC_MODEL || 'claude-sonnet-5-5'}. Кожен запит платний.` };
    },
    openaiStatus() {
      if (!allowPaid) return { ready: false, detail: 'Платні запити вимкнено (запустіть міст з --allow-paid).' };
      if (!openaiKey()) return { ready: false, detail: 'Немає OPENAI_API_KEY у середовищі мосту.' };
      if (!process.env.POMREZH_OPENAI_API_MODEL) return { ready: false, detail: 'Задайте модель у POMREZH_OPENAI_API_MODEL.' };
      return { ready: true, detail: `Ключ задано. Модель: ${process.env.POMREZH_OPENAI_API_MODEL}. Кожен запит платний.` };
    },
    async anthropicChat({ system, messages }) {
      const model = process.env.POMREZH_ANTHROPIC_MODEL || 'claude-sonnet-5-5';
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': anthropicKey(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 4096, system, messages }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new HttpError(502, `Anthropic API: ${body.error?.message || res.status}`);
      return { text: (body.content || []).filter((c) => c.type === 'text').map((c) => c.text).join(''), model };
    },
    async openaiChat({ system, messages }) {
      const model = process.env.POMREZH_OPENAI_API_MODEL;
      const res = await fetch(`${OPENAI.api}/responses`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${openaiKey()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, instructions: system, input: messages, store: false }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new HttpError(502, `OpenAI API: ${body.error?.message || res.status}`);
      const text = (body.output || []).flatMap((o) => o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
      return { text, model };
    },
  };
}

// ───────────────────────── сервер ─────────────────────────

const BACKENDS = {
  'openai-siwc': { label: 'ChatGPT (вхід через обліковий запис)', paid: false },
  'claude-code': { label: 'Claude Code (локальний CLI)', paid: false },
  'anthropic-api': { label: 'Anthropic API (платно за ключем)', paid: true },
  'openai-api': { label: 'OpenAI API (платно за ключем)', paid: true },
};

function validMessages(m) {
  return (
    Array.isArray(m) &&
    m.length > 0 &&
    m.length <= 200 &&
    m.every((x) => x && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string')
  );
}

export function createBridge(opts = {}) {
  const o = { port: 8787, origins: [], enableClaudeCode: false, allowPaid: false, stateDir: '', quiet: false, ...opts };
  const state = makeState(o.stateDir || path.join(os.homedir(), '.pomrezh-bridge'));
  const cfg = loadOrCreateToken(state);
  const allowed = new Set([...DEFAULT_ORIGINS, ...o.origins]);
  const log = (...a) => !o.quiet && console.log(new Date().toLocaleTimeString('uk-UA'), ...a);

  const openai = createOpenAi(state, cfg, log);
  const claude = createClaudeCode(o.enableClaudeCode);
  const paid = createPaid(o.allowPaid);

  const mcpConfig = () => state.readJson('mcp-config.json', { allowWrite: false });
  const outbox = () => state.readJson('outbox.json', { items: [] });

  async function status() {
    const [oa, cc] = await Promise.all([openai.status(), claude.status()]);
    const st = { 'openai-siwc': oa, 'claude-code': cc, 'anthropic-api': paid.anthropicStatus(), 'openai-api': paid.openaiStatus() };
    return {
      ok: true,
      version: VERSION,
      backends: Object.entries(BACKENDS).map(([id, b]) => ({ id, label: b.label, paid: b.paid, ready: st[id].ready, detail: st[id].detail })),
      sync: { snapshotAt: state.mtime('snapshot.json'), outboxCount: (outbox().items || []).length, mcpWriteAllowed: !!mcpConfig().allowWrite },
    };
  }

  async function handle(req, res) {
    const origin = req.headers.origin;
    // Захист від DNS rebinding: приймаємо лише локальний Host.
    const host = String(req.headers.host || '');
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) throw new HttpError(403, 'Недозволений Host.');
    if (origin && !allowed.has(origin)) throw new HttpError(403, `Джерело ${origin} не дозволене. Запустіть міст з --origin ${origin}`);
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Max-Age': '600',
      });
      res.end();
      return;
    }
    const auth = String(req.headers.authorization || '');
    if (!safeEqual(auth.replace(/^Bearer\s+/i, ''), cfg.token)) throw new HttpError(401, 'Невірний код сполучення.');

    const url = new URL(req.url, 'http://127.0.0.1');
    const route = `${req.method} ${url.pathname}`;
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };

    switch (route) {
      case 'GET /status':
        return send(200, await status());
      case 'POST /chat': {
        const b = await readBody(req, 2 * 1024 * 1024);
        if (!BACKENDS[b.backend]) throw new HttpError(400, 'Невідомий бекенд.');
        if (typeof b.system !== 'string' || !validMessages(b.messages)) throw new HttpError(400, 'Некоректний запит.');
        if (BACKENDS[b.backend].paid) {
          if (!o.allowPaid) throw new HttpError(409, 'Платні запити вимкнено в мості.');
          if (b.paidConsent !== true) throw new HttpError(409, 'Немає згоди на платний запит.');
        }
        log(`chat → ${b.backend} (${b.messages.length} повід.)`);
        const r =
          b.backend === 'openai-siwc' ? await openai.chat(b)
          : b.backend === 'claude-code' ? await claude.chat(b)
          : b.backend === 'anthropic-api' ? (paid.anthropicStatus().ready ? await paid.anthropicChat(b) : (() => { throw new HttpError(409, paid.anthropicStatus().detail); })())
          : paid.openaiStatus().ready ? await paid.openaiChat(b) : (() => { throw new HttpError(409, paid.openaiStatus().detail); })();
        return send(200, r);
      }
      case 'POST /auth/openai/start':
        return send(200, await openai.start());
      case 'POST /auth/openai/logout':
        openai.logout();
        return send(200, { ok: true });
      case 'POST /sync/snapshot': {
        const b = await readBody(req, 50 * 1024 * 1024);
        if (b.format !== 'pomrezh-backup' || !Array.isArray(b.productions)) throw new HttpError(400, 'Очікується знімок у форматі pomrezh-backup.');
        state.writeJson('snapshot.json', b);
        log(`знімок отримано: ${b.productions.map((p) => p.title).join(', ')}`);
        return send(200, { ok: true });
      }
      case 'POST /sync/outbox': {
        const items = outbox().items || [];
        state.writeJson('outbox.json', { items: [] });
        return send(200, { items });
      }
      default:
        throw new HttpError(404, 'Невідомий маршрут.');
    }
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      const code = e instanceof HttpError ? e.status : 500;
      if (code === 500) log('помилка:', e.message);
      if (!res.headersSent) {
        res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: code === 500 ? 'Внутрішня помилка мосту.' : e.message }));
      }
    });
  });

  return {
    server,
    token: cfg.token,
    stateDir: state.dir,
    listen: () => new Promise((resolve) => server.listen(o.port, '127.0.0.1', () => resolve(server.address().port))),
    close: () => new Promise((resolve) => (openai.stopPending(), server.close(() => resolve()))),
  };
}

// ───────────────────────── запуск з командного рядка ─────────────────────────

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) {
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
    process.exit(0);
  }
  const b = createBridge(o);
  const port = await b.listen();
  console.log(`ПОМРЕЖ-міст ${VERSION} слухає http://127.0.0.1:${port}`);
  console.log(`Тека стану: ${b.stateDir}`);
  console.log(`Код сполучення (вставте в ПОМРЕЖ → Налаштування → ШІ): ${b.token}`);
  console.log(`Дозволені джерела: ${[...DEFAULT_ORIGINS, ...o.origins].join(', ')}`);
}
