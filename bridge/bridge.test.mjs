// Перевірки мосту без звернень до зовнішніх сервісів: node --test bridge/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createBridge } from './pomrezh-bridge.mjs';

const ORIGIN = 'http://127.0.0.1:4173';

async function setup(opts = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pomrezh-bridge-'));
  const b = createBridge({ port: 0, quiet: true, stateDir, ...opts });
  const port = await b.listen();
  const base = `http://127.0.0.1:${port}`;
  const call = (p, init = {}) =>
    fetch(base + p, {
      ...init,
      headers: { Origin: ORIGIN, Authorization: `Bearer ${b.token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
  return { b, base, call, stateDir };
}

test('статус чесний: без входу й ключів жоден бекенд не «готовий»', async () => {
  const { b, call } = await setup();
  try {
    const r = await call('/status');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
    const s = await r.json();
    assert.equal(s.ok, true);
    assert.deepEqual(s.backends.map((x) => x.id), ['openai-siwc', 'claude-code', 'anthropic-api', 'openai-api']);
    for (const be of s.backends) assert.equal(be.ready, false, be.id);
    assert.equal(s.sync.mcpWriteAllowed, false);
  } finally {
    await b.close();
  }
});

test('без коду сполучення — 401; чуже джерело — 403; чужий Host — 403', async () => {
  const { b, base, call } = await setup();
  try {
    assert.equal((await call('/status', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    assert.equal((await call('/status', { headers: { Origin: 'https://evil.example' } })).status, 403);
    const hostStatus = await new Promise((resolve) => {
      const u = new URL(base);
      http.get({ host: '127.0.0.1', port: u.port, path: '/status', headers: { Host: 'evil.example', Authorization: `Bearer ${b.token}` } }, (res) => resolve(res.statusCode));
    });
    assert.equal(hostStatus, 403);
    const pre = await fetch(base + '/status', { method: 'OPTIONS', headers: { Origin: ORIGIN } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');
  } finally {
    await b.close();
  }
});

test('платні бекенди відмовляють без --allow-paid і без згоди', async () => {
  const { b, call } = await setup();
  try {
    const body = { backend: 'anthropic-api', system: 's', messages: [{ role: 'user', content: 'привіт' }], paidConsent: true };
    const r = await call('/chat', { method: 'POST', body: JSON.stringify(body) });
    assert.equal(r.status, 409);
  } finally {
    await b.close();
  }
  const s2 = await setup({ allowPaid: true });
  try {
    const body = { backend: 'anthropic-api', system: 's', messages: [{ role: 'user', content: 'привіт' }], paidConsent: false };
    const r = await s2.call('/chat', { method: 'POST', body: JSON.stringify(body) });
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /згоди/);
  } finally {
    await s2.b.close();
  }
});

test('ChatGPT без входу не вдає роботу', async () => {
  const { b, call } = await setup();
  try {
    const r = await call('/chat', { method: 'POST', body: JSON.stringify({ backend: 'openai-siwc', system: 's', messages: [{ role: 'user', content: 'x' }], paidConsent: false }) });
    assert.equal(r.status, 409);
  } finally {
    await b.close();
  }
});

test('некоректні запити відхиляються', async () => {
  const { b, call } = await setup();
  try {
    assert.equal((await call('/chat', { method: 'POST', body: '{bad' })).status, 400);
    assert.equal((await call('/chat', { method: 'POST', body: JSON.stringify({ backend: 'x', system: '', messages: [] }) })).status, 400);
    assert.equal((await call('/nope')).status, 404);
  } finally {
    await b.close();
  }
});

test('знімок і вхідні: обмін через теку стану', async () => {
  const { b, call, stateDir } = await setup();
  try {
    const snap = { format: 'pomrezh-backup', productions: [{ id: 'p1', title: 'Тест' }], tables: {} };
    assert.equal((await call('/sync/snapshot', { method: 'POST', body: JSON.stringify(snap) })).status, 200);
    assert.ok(fs.existsSync(path.join(stateDir, 'snapshot.json')));
    assert.equal((await call('/sync/snapshot', { method: 'POST', body: JSON.stringify({ hello: 1 }) })).status, 400);

    fs.writeFileSync(path.join(stateDir, 'outbox.json'), JSON.stringify({ items: [{ id: 'o1', productionId: 'p1', kind: 'note', title: 'Т', text: 'x', createdAt: new Date().toISOString(), source: 'test' }] }));
    const s = await (await call('/status')).json();
    assert.equal(s.sync.outboxCount, 1);
    assert.ok(s.sync.snapshotAt);
    const r = await (await call('/sync/outbox', { method: 'POST', body: '{}' })).json();
    assert.equal(r.items.length, 1);
    const r2 = await (await call('/sync/outbox', { method: 'POST', body: '{}' })).json();
    assert.equal(r2.items.length, 0);
  } finally {
    await b.close();
  }
});

test('код сполучення зберігається між запусками', async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pomrezh-bridge-'));
  const a = createBridge({ port: 0, quiet: true, stateDir });
  const b = createBridge({ port: 0, quiet: true, stateDir });
  assert.equal(a.token, b.token);
  assert.ok(a.token.length >= 32);
});
