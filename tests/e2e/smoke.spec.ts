import { test, expect } from '@playwright/test';
import { watchConsole, openApp, MODULE_ROUTES } from './helpers';

test('кожен модуль відкривається без помилок консолі', async ({ page }) => {
  const c = watchConsole(page);
  await openApp(page);
  await expect(page.getByText('Невчасно').filter({ visible: true }).first()).toBeVisible();
  for (const r of MODULE_ROUTES) {
    await page.goto(`./#/${r}`);
    await expect(page.locator('main').getByRole('heading').first()).toBeVisible();
  }
  c.assertClean();
});
