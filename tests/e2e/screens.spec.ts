import { test } from '@playwright/test';
import { MODULE_ROUTES, openApp } from './helpers';

// Visual review helper: produces screenshots of every module with demo data.
// Run explicitly: SCREENS=1 npx playwright test screens
test.skip(!process.env.SCREENS, 'only for manual visual review');

for (const theme of ['dark', 'light'] as const) {
  test(`скриншоти модулів (${theme})`, async ({ page }, info) => {
    await openApp(page, 'settings');
    await page.getByText('Демонстраційні дані').click();
    await page.getByRole('button', { name: 'Створити демо-постановку' }).click();
    await page.waitForTimeout(800);
    if (theme === 'light') {
      await page.evaluate(() => {
        const raw = localStorage.getItem('pomrezh-ui');
        const s = raw ? JSON.parse(raw) : { state: {} };
        s.state.theme = 'light';
        localStorage.setItem('pomrezh-ui', JSON.stringify(s));
      });
    }
    for (const r of MODULE_ROUTES) {
      await page.goto(`./#/${r}`);
      await page.reload();
      await page.waitForTimeout(700);
      await page.screenshot({ path: `test-results/screens/${info.project.name}-${theme}-${r}.png`, fullPage: false });
    }
  });
}
