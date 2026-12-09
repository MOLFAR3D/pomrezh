import { test, expect, type Page } from '@playwright/test';
import { openApp, watchConsole } from './helpers';
import { PLAY_TXT, makeDocx, makePdf, toCp1251 } from './fixtures';

async function importFile(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await openApp(page, 'script');
  await page.getByTestId('script-file-input').setInputFiles({ name, mimeType, buffer });
  await expect(page.getByLabel('Назва тексту')).toBeVisible();
  await page.getByRole('button', { name: 'Імпортувати', exact: true }).click();
}

test('імпорт TXT (UTF-8): структура, оригінал, збереження після перезавантаження', async ({ page }) => {
  const c = watchConsole(page);
  await importFile(page, 'pʼєса.txt', 'text/plain', Buffer.from(PLAY_TXT, 'utf8'));
  const outline = page.getByRole('navigation', { name: 'Зміст тексту' });
  await expect(outline.getByText('ДІЯ ПЕРША')).toBeVisible();
  await expect(outline.getByText('Сцена 1')).toBeVisible();
  await expect(outline.getByText('Сцена 2')).toBeVisible();
  await expect(page.getByText('Я чекав на лист.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Я чекав на лист.')).toBeVisible();
  // Оригінал зберігається окремо й доступний з історії.
  await page.getByRole('button', { name: 'Історія змін' }).click();
  await page.getByRole('button', { name: /Показати імпортований оригінал/ }).click();
  await expect(page.locator('pre').getByText('ГАННА. Ти знову не спав.')).toBeVisible();
  c.assertClean();
});

test('імпорт TXT у windows-1251 розпізнає кирилицю', async ({ page }) => {
  await importFile(page, 'cp1251.txt', 'text/plain', toCp1251(PLAY_TXT));
  await expect(page.getByText('Ти знову не спав.')).toBeVisible();
});

test('імпорт DOCX', async ({ page }) => {
  await importFile(page, 'pʼєса.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', await makeDocx());
  await expect(page.getByText('Двері зачинено зсередини.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Зміст тексту' }).getByText('Сцена 3')).toBeVisible();
});

test('імпорт PDF з текстовим шаром', async ({ page }) => {
  await importFile(page, 'play.pdf', 'application/pdf', makePdf(['ACT ONE', '', 'MARTA. The door is locked.']));
  await expect(page.getByText('The door is locked.')).toBeVisible();
});

test('позначка до фрагмента зберігається', async ({ page }) => {
  await importFile(page, 'p.txt', 'text/plain', Buffer.from(PLAY_TXT, 'utf8'));
  const block = page.locator('[id^="blk-"]').filter({ hasText: 'Я чекав на лист.' });
  await block.hover();
  await block.getByRole('button', { name: 'Позначка до блоку' }).click();
  const dlg = page.getByRole('dialog', { name: 'Нова позначка' });
  await dlg.getByLabel('Коментар').fill('Пауза перед реплікою');
  await dlg.getByRole('button', { name: 'Зберегти' }).click();
  const panel = page.getByRole('complementary', { name: 'Позначки' });
  await expect(panel.getByText('Пауза перед реплікою')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Позначки' }).getByText('Пауза перед реплікою')).toBeVisible();
});
