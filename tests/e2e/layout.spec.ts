import { test, expect } from '@playwright/test';
import { MODULE_ROUTES, openApp, watchConsole } from './helpers';

test('немає горизонтального переповнення сторінки в жодному модулі', async ({ page }) => {
  const c = watchConsole(page);
  await openApp(page);
  for (const r of MODULE_ROUTES) {
    await page.goto(`./#/${r}`);
    await expect(page.locator('main').getByRole('heading').first()).toBeVisible();
    await page.waitForTimeout(200);
    const overflow = await page.evaluate(() => {
      const m = document.querySelector('main')!;
      return Math.max(document.documentElement.scrollWidth - window.innerWidth, m.scrollWidth - m.clientWidth);
    });
    expect(overflow, `модуль ${r}`).toBeLessThanOrEqual(1);
  }
  c.assertClean();
});

test('навігація: на мобільному — через меню, на десктопі — бічна панель', async ({ page, isMobile }) => {
  await openApp(page);
  if (isMobile) {
    await expect(page.getByRole('navigation', { name: 'Модулі' })).toBeHidden();
    await page.getByRole('button', { name: 'Меню' }).click();
  }
  const nav = page.getByRole('navigation', { name: 'Модулі' }).filter({ visible: true });
  await nav.getByRole('link', { name: 'Репетиції' }).click();
  await expect(page.locator('main').getByRole('heading', { name: 'Репетиції' })).toBeVisible();
});

test('палітра команд відкривається з клавіатури', async ({ page, isMobile }) => {
  test.skip(isMobile, 'клавіатурні скорочення — для десктопа');
  await openApp(page);
  await page.keyboard.press('Control+k');
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await page.keyboard.type('Диплом');
  await page.keyboard.press('Enter');
  await expect(page.locator('main').getByRole('heading', { name: 'Диплом' })).toBeVisible();
});
