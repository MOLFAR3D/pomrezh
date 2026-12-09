import { useEffect, useState } from 'react';
import { CheckCircle2, CircleSlash, PlugZap, RefreshCw, LogIn, LogOut, UploadCloud, Inbox } from 'lucide-react';
import { db } from '../../db/db';
import { useProduction } from '../../app/hooks';
import { nowIso, todayIso, uid } from '../../db/repo';
import { createBackup } from '../../db/backup';
import { Badge, Button, Field, Section, confirmAction, toast } from '../../ui/kit';
import {
  BridgeError,
  bridgeLogoutOpenAi,
  bridgePushSnapshot,
  bridgeStartOpenAiLogin,
  bridgeStatus,
  bridgeTakeOutbox,
  loadBridgeConfig,
  saveBridgeConfig,
  type BridgeConfig,
  type BridgeStatus,
} from '../../ai/providers';
import { escapeHtml, safeUrl } from '../../lib/sanitize';
import { fmtDateTime } from '../../lib/format';

/** Verified findings (December 2026) — see AI_INTEGRATION.md for sources. */
const OPTIONS: { name: string; status: 'ok' | 'bridge' | 'no'; text: string }[] = [
  {
    name: 'Ручний обмін (без підключення)',
    status: 'ok',
    text: 'Працює завжди: ПОМРЕЖ копіює запит із вибраним контекстом, ви вставляєте його у ChatGPT чи Claude у браузері, відповідь вставляєте назад. Підписка використовується в офіційному інтерфейсі постачальника.',
  },
  {
    name: 'Вхід через ChatGPT (план ChatGPT)',
    status: 'bridge',
    text: 'OpenAI офіційно дозволяє відкритим і локальним застосункам використовувати план ChatGPT через «Sign in with ChatGPT» (PKCE, без секрету). Але повернення після входу дозволене лише на локальну адресу 127.0.0.1, тож статична сторінка GitHub Pages не може завершити вхід сама — потрібен локальний міст ПОМРЕЖ. Наскрізно з реальним акаунтом не перевірено.',
  },
  {
    name: 'Підписка Claude (Pro/Max)',
    status: 'bridge',
    text: 'Anthropic прямо забороняє використовувати OAuth-токени підписок у сторонніх застосунках. ПОМРЕЖ їх не використовує. Опційно міст може викликати офіційний Claude Code CLI (claude -p) на вашому комп’ютері під вашим власним входом, без доступу до файлів. Чи відповідає це вашим умовам користування — перевірте самостійно; за замовчуванням вимкнено.',
  },
  {
    name: 'API-ключ (Anthropic / OpenAI)',
    status: 'bridge',
    text: 'Платно за кожен запит. Ключ зберігається лише в змінній середовища мосту, ніколи в браузері. Використовується тільки якщо ви явно дозволите платні запити нижче.',
  },
  {
    name: 'Прямий виклик із браузера',
    status: 'no',
    text: 'Не реалізовано: потребував би ключа у фронтенді або неофіційних механізмів. ПОМРЕЖ не використовує куки сесій, приватні ендпоінти чи вкрадені токени.',
  },
];

export function AiSettings() {
  const { production } = useProduction();
  const [cfg, setCfg] = useState<BridgeConfig | null>(null);
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    void loadBridgeConfig().then(setCfg);
  }, []);

  const check = async (c = cfg) => {
    if (!c) return;
    setChecking(true);
    setError(null);
    try {
      setStatus(await bridgeStatus(c));
    } catch (e) {
      setStatus(null);
      setError(e instanceof BridgeError ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    if (cfg?.token) void check(cfg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg?.token]);

  if (!cfg) return null;
  const update = async (patch: Partial<BridgeConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    await saveBridgeConfig(next);
  };

  return (
    <div className="max-w-3xl">
      <p className="mb-4 text-text-2">
        ПОМРЕЖ повністю працює без ШІ. Помічник лише допомагає думати і ніколи не змінює ваші матеріали без перегляду й підтвердження. Статус нижче показує лише те, що реально перевірено.
      </p>
      <Section title="Можливості підключення">
        <ul className="space-y-2">
          {OPTIONS.map((o) => (
            <li key={o.name} className="rounded-md border border-border p-3">
              <div className="mb-1 flex items-center gap-2">
                <span className="font-medium">{o.name}</span>
                <Badge tone={o.status === 'ok' ? 'success' : o.status === 'bridge' ? 'accent' : 'danger'}>{o.status === 'ok' ? 'доступно' : o.status === 'bridge' ? 'через локальний міст' : 'недоступно'}</Badge>
              </div>
              <p className="text-[13px] text-text-2">{o.text}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Локальний міст ПОМРЕЖ">
        <p className="mb-3 text-[13px] text-text-2">
          Окрема програма на Node.js із репозиторію (тека <code>bridge/</code>). Запустіть її на своєму комп’ютері — вона покаже код сполучення. Міст приймає запити лише з дозволених адрес сайту і лише з цим кодом. Докладно — у AI_INTEGRATION.md.
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Адреса мосту">
            <input className="field" value={cfg.url} onChange={(e) => setCfg({ ...cfg, url: e.target.value })} onBlur={() => void update({ url: cfg.url.trim() })} />
          </Field>
          <Field label="Код сполучення">
            <input className="field" type="password" autoComplete="off" value={cfg.token} onChange={(e) => setCfg({ ...cfg, token: e.target.value })} onBlur={() => void update({ token: cfg.token.trim() })} placeholder="з вікна мосту" />
          </Field>
          <div className="flex items-end">
            <Button icon={checking ? RefreshCw : PlugZap} disabled={checking || !cfg.token} onClick={() => void update({}).then(() => check())}>
              Перевірити
            </Button>
          </div>
        </div>
        {error && (
          <p className="mt-3 flex items-center gap-2 text-[13px] text-danger" role="alert">
            <CircleSlash size={14} /> {error}
          </p>
        )}
        {!cfg.token && <p className="mt-3 text-[13px] text-text-3">Міст не налаштовано — використовується ручний обмін.</p>}
        {status && (
          <div className="mt-4 space-y-2">
            <p className="flex items-center gap-2 text-[13px] text-success">
              <CheckCircle2 size={14} /> З’єднання з мостом перевірено (версія {status.version}).
            </p>
            <ul className="divide-y divide-border rounded-md border border-border">
              {status.backends.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="flex-1 text-[13.5px]">
                    {b.label} {b.paid && <Badge tone="warning">платно</Badge>}
                    <span className="block text-[12px] text-text-3">{b.detail}</span>
                  </span>
                  <Badge tone={b.ready ? 'success' : 'neutral'}>{b.ready ? 'готово' : 'не підключено'}</Badge>
                  {b.id === 'openai-siwc' &&
                    (b.ready ? (
                      <Button size="sm" icon={LogOut} onClick={async () => (await bridgeLogoutOpenAi(cfg), check())}>
                        Вийти
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        icon={LogIn}
                        onClick={async () => {
                          try {
                            const { authorizeUrl } = await bridgeStartOpenAiLogin(cfg);
                            const u = safeUrl(authorizeUrl);
                            if (u && new URL(u).hostname === 'auth.openai.com') window.open(u, '_blank', 'noopener,noreferrer');
                            else toast('Міст повернув неочікувану адресу входу — вхід скасовано.', 'error');
                            toast('Завершіть вхід у вікні OpenAI, потім натисніть «Перевірити».');
                          } catch (e) {
                            toast(e instanceof Error ? e.message : String(e), 'error');
                          }
                        }}
                      >
                        Увійти через ChatGPT
                      </Button>
                    ))}
                </li>
              ))}
            </ul>
            <label className="mt-2 flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-1" checked={cfg.allowPaid} onChange={(e) => void update({ allowPaid: e.target.checked })} />
              <span>
                Дозволити платні API-запити через міст.
                <span className="block text-[12px] text-text-3">Кожен запит тарифікується за вашим API-ключем. Без цієї позначки платні постачальники не використовуються.</span>
              </span>
            </label>
          </div>
        )}
      </Section>

      <Section title="MCP: доступ зовнішніх ШІ-клієнтів" defaultOpen={!!status}>
        <p className="mb-3 text-[13px] text-text-2">
          MCP-сервер (тека <code>mcp/</code>) не має доступу до сховища браузера. Він читає лише знімок, який ви явно передасте мосту, і за замовчуванням працює лише на читання. Записи, які ШІ-клієнт пропонує (якщо ви дозволите запис під час запуску сервера), потрапляють у «вхідні» і стають нотатками журналу з позначкою «не перевірено».
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            icon={UploadCloud}
            disabled={!status || !production}
            onClick={async () => {
              if (!production || !cfg) return;
              if (!(await confirmAction('Передати знімок постановки мосту?', `Знімок «${production.title}» (без файлів і зображень) буде записано на ваш комп’ютер у теку мосту, звідки його читатиме MCP-сервер.`, { confirmLabel: 'Передати', danger: false }))) return;
              const b = await createBackup(production.id, false);
              await bridgePushSnapshot(cfg, b);
              toast('Знімок передано мосту', 'success');
              void check();
            }}
          >
            Передати знімок для MCP
          </Button>
          <Button
            icon={Inbox}
            disabled={!status || !production}
            onClick={async () => {
              const items = await bridgeTakeOutbox(cfg);
              for (const it of items) {
                await db.journal.add({
                  id: uid(),
                  productionId: production?.id === it.productionId ? it.productionId : production!.id,
                  date: todayIso(),
                  kind: 'idea',
                  title: `${it.title} (через MCP, не перевірено)`,
                  body: `<p><em>Запропоновано зовнішнім ШІ-клієнтом (${escapeHtml(it.source)}) ${fmtDateTime(it.createdAt)}. Не є рішенням режисера.</em></p><p>${escapeHtml(it.text).replace(/\n/g, '<br>')}</p>`,
                  tags: ['mcp', 'ші'],
                  links: [],
                  createdAt: nowIso(),
                  updatedAt: nowIso(),
                });
              }
              toast(items.length ? `Отримано пропозицій: ${items.length}. Вони в журналі з тегом «mcp».` : 'Вхідних пропозицій немає');
            }}
          >
            Забрати вхідні пропозиції{status?.sync.outboxCount ? ` (${status.sync.outboxCount})` : ''}
          </Button>
        </div>
        {status?.sync.snapshotAt && <p className="mt-2 text-[12.5px] text-text-3">Останній знімок: {fmtDateTime(status.sync.snapshotAt)}. Запис через MCP {status.sync.mcpWriteAllowed ? 'дозволено' : 'вимкнено'}.</p>}
      </Section>
    </div>
  );
}
