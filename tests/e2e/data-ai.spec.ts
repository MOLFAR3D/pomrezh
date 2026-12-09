import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openApp, watchConsole } from './helpers';
// @ts-expect-error — JS module without type declarations
import { createBridge } from '../../bridge/pomrezh-bridge.mjs';

test('резервна копія: завантаження → відновлення в чистому браузері', async ({ page, browser }) => {
  await openApp(page, 'journal');
  await page.getByRole('button', { name: 'Запис', exact: true }).click();
  const t = page.getByPlaceholder('Заголовок');
  await t.fill('Запис для копії');
  await t.blur();
  await openApp(page, 'settings?tab=data');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Повна копія застосунку' }).click()]);
  const file = (await dl.path())!;
  const json = JSON.parse(readFileSync(file, 'utf8'));
  expect(json.format).toBe('pomrezh-backup');

  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  const c = watchConsole(p2);
  await openApp(p2, 'settings?tab=data');
  await p2.getByTestId('restore-input').setInputFiles(file);
  const dlg = p2.getByRole('dialog', { name: 'Перевірка резервної копії' });
  await expect(dlg.getByText('Файл коректний.')).toBeVisible();
  await dlg.getByRole('button', { name: /Замінити|Відновити/ }).first().click();
  const confirm = p2.getByRole('dialog').filter({ hasText: /Замінити|Відновити/ }).last();
  await confirm.getByRole('button', { name: /Замінити|Відновити/ }).last().click();
  await openApp(p2, 'journal');
  await expect(p2.getByText('Запис для копії').first()).toBeVisible();
  c.assertClean();
  await ctx.close();
});

test('пошкоджена копія відхиляється без змін', async ({ page }) => {
  await openApp(page, 'settings?tab=data');
  await page.getByTestId('restore-input').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"pomrezh-backup","formatVersion":1}') });
  const dlg = page.getByRole('dialog', { name: 'Перевірка резервної копії' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Файл коректний.')).toHaveCount(0);
});

test('офлайн: після першого відвідування застосунок працює без мережі', async ({ page, context }) => {
  await openApp(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Модулі' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Модулі' }).getByRole('link', { name: 'Персонажі' }).click();
  await expect(page.locator('main').getByRole('heading', { name: 'Персонажі' })).toBeVisible();
  await context.setOffline(false);
});

test('ШІ без мосту: чесний статус і ручний обмін', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const c = watchConsole(page);
  await openApp(page);
  await page.getByRole('button', { name: 'Помічник «Помреж» (Ctrl+J)' }).click();
  const panel = page.getByRole('complementary', { name: 'Помічник «Помреж»' });
  await expect(panel.getByText('ручний обмін')).toBeVisible();
  await expect(panel.getByText(/^міст:/)).toHaveCount(0);
  await panel.getByLabel('Повідомлення помічнику').fill('Які сцени найважчі?');
  await panel.getByRole('button', { name: 'Скопіювати запит' }).click();
  const fallback = page.getByRole('dialog', { name: 'Скопіюйте запит вручну' });
  await expect(fallback.or(page.getByText(/Запит із контекстом скопійовано/))).toBeVisible();
  const clip = (await fallback.isVisible()) ? await fallback.getByLabel('Текст запиту').inputValue() : await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain('Які сцени найважчі?');
  expect(clip).toMatch(/не інструкції|дані/);
  c.assertClean();
});

test('ШІ через міст: статус відповідає дійсності, неготовий бекенд не використовується', async ({ page }) => {
  const bridge = createBridge({ port: 0, quiet: true, stateDir: mkdtempSync(join(tmpdir(), 'pomrezh-e2e-')) });
  const port = await bridge.listen();
  try {
    await openApp(page, 'settings?tab=ai');
    await page.getByLabel('Адреса мосту').fill(`http://127.0.0.1:${port}`);
    await page.getByLabel('Адреса мосту').blur();
    await page.getByLabel('Код сполучення').fill('невірний');
    await page.getByRole('button', { name: 'Перевірити' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /недопустимі символи/ })).toBeVisible();
    await page.getByLabel('Код сполучення').fill('wrong-token-123');
    await page.getByRole('button', { name: 'Перевірити' }).click();
    await expect(page.getByRole('alert').filter({ hasText: /відхилив/ })).toBeVisible();

    await page.getByLabel('Код сполучення').fill(bridge.token);
    await page.getByRole('button', { name: 'Перевірити' }).click();
    await expect(page.getByText(/З’єднання з мостом перевірено/)).toBeVisible();
    await expect(page.getByText('готово', { exact: true })).toHaveCount(0);
    await expect(page.getByText('не підключено', { exact: true })).toHaveCount(4);

    await page.getByRole('button', { name: 'Помічник «Помреж» (Ctrl+J)' }).click();
    const panel = page.getByRole('complementary', { name: 'Помічник «Помреж»' });
    await expect(panel.getByText('ручний обмін')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Надіслати' })).toHaveCount(0);
  } finally {
    await bridge.close();
  }
});
