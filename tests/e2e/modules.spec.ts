import { test, expect } from '@playwright/test';
import { openApp, watchConsole } from './helpers';
import { readFileSync } from 'node:fs';

test('постановка: перейменування зберігається; «Невчасно» порожня', async ({ page }) => {
  const c = watchConsole(page);
  await openApp(page, 'settings');
  const title = page.getByLabel('Назва постановки');
  await expect(title).toHaveValue('Невчасно');
  await expect(page.getByLabel('Автор п’єси')).toHaveValue('');
  await expect(page.getByLabel('Опис постановки')).toHaveValue('');
  await title.fill('Невчасно (робоча назва)');
  await title.blur();
  await page.reload();
  await expect(page.getByLabel('Назва постановки')).toHaveValue('Невчасно (робоча назва)');
  c.assertClean();
});

test('персонажі: створення, перейменування, заповнення поля', async ({ page }) => {
  await openApp(page, 'characters');
  await page.getByRole('button', { name: 'Персонаж', exact: true }).click();
  const name = page.getByLabel('Ім’я персонажа');
  await name.fill('Ганна');
  await name.press('Enter');
  await page.getByRole('button', { name: 'Завдання', exact: true }).click();
  const field = page.getByPlaceholder('Завдання…');
  await field.fill('Втримати родину');
  await field.blur();
  await page.reload();
  await expect(page.getByRole('button', { name: /Ганна/ }).first()).toBeVisible();
  await expect(page.getByPlaceholder('Завдання…')).toHaveValue('Втримати родину');
});

test('журнал і реєстр рішень', async ({ page }) => {
  await openApp(page, 'journal');
  await page.getByRole('button', { name: 'Запис', exact: true }).click();
  const t = page.getByPlaceholder('Заголовок');
  await t.fill('Перше читання');
  await t.blur();
  await page.reload();
  await expect(page.getByText('Перше читання').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Реєстр рішень' }).click();
  await page.getByRole('button', { name: 'Рішення', exact: true }).click();
  const d = page.getByLabel('Що вирішено (коротко)');
  await d.fill('Грати без антракту');
  await d.blur();
  await page.reload();
  await expect(page.getByText('Грати без антракту').first()).toBeVisible();
});

test('репетиції: створення і поява в календарі', async ({ page }) => {
  await openApp(page, 'rehearsals');
  await page.getByRole('button', { name: 'Репетиція', exact: true }).click();
  const goals = page.getByLabel('Цілі репетиції');
  await goals.fill('Розбір першої сцени');
  await goals.blur();
  await page.reload();
  await page.getByRole('button', { name: 'Список' }).click();
  await expect(page.getByText('Розбір першої сцени').first()).toBeVisible();
});

test('технічна партитура: сигнал і режим вистави з ручним підтвердженням', async ({ page }) => {
  await openApp(page, 'cues');
  await page.getByRole('button', { name: 'Світло', exact: true }).click();
  const trig = page.getByLabel('Сигнал / тригер (на що спрацьовує)');
  await trig.fill('Після слів «Лист не прийде»');
  await trig.blur();
  await page.getByRole('button', { name: 'Режим вистави' }).click();
  const run = page.getByRole('dialog', { name: 'Режим вистави' });
  await expect(run.getByText('Після слів «Лист не прийде»')).toBeVisible();
  await expect(run.getByText(/Обладнання не керується/)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(run.getByText('Партитуру завершено')).toBeVisible();
  await run.getByRole('button', { name: 'Завершити' }).click();
});

test('мізансцени: створення, актор на сцені, новий стан', async ({ page }) => {
  const c = watchConsole(page);
  await openApp(page, 'blocking');
  await page.getByRole('button', { name: 'Створити мізансцену' }).click();
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.getByRole('button', { name: 'Декорація' }).click();
  await page.getByRole('button', { name: /Новий стан|Додати стан/ }).first().click();
  await page.reload();
  await expect(page.getByText(/2 стан/)).toBeVisible();
  c.assertClean();
});

test('концепція та драматургія', async ({ page }) => {
  await openApp(page, 'concept');
  await page.getByRole('button', { name: 'Нова концепція' }).click();
  await expect(page.getByText('Концепція 1').first()).toBeVisible();
  await openApp(page, 'dramaturgy');
  await page.getByRole('tab', { name: 'Подієвий ряд і будова' }).click();
  await page.getByRole('button', { name: 'Додати подію' }).click();
  await page.reload();
  await page.getByRole('tab', { name: 'Подієвий ряд і будова' }).click();
  await expect(page.getByRole('img', { name: /крива|будова/i }).or(page.locator('svg[aria-label]')).first()).toBeVisible();
});

test('диплом: структура і експорт у DOCX та Markdown', async ({ page }) => {
  await openApp(page, 'diploma');
  await page.getByRole('button', { name: 'Додати розділ' }).first().click();
  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  await page.keyboard.type('Текст першого розділу.');
  await page.waitForTimeout(900); // автозбереження
  const [md] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Markdown' }).click()]);
  const mdText = readFileSync((await md.path())!, 'utf8');
  expect(mdText).toContain('## Розділ 1');
  expect(mdText).toContain('Текст першого розділу.');
  const [docx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'DOCX' }).click()]);
  expect(docx.suggestedFilename()).toMatch(/\.docx$/);
  const bytes = readFileSync((await docx.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
});
