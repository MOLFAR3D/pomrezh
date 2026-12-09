import { expect, type Page, type ConsoleMessage } from '@playwright/test';

/** Collects console errors and page errors; call `assertClean()` at the end of a test. */
export function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    // Expected: the optional local bridge is not running in tests.
    if (/127\.0\.0\.1:8787|ERR_CONNECTION_REFUSED|Failed to load resource/.test(t)) return;
    errors.push(t);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return {
    errors,
    assertClean: () => expect(errors, errors.join('\n')).toEqual([]),
  };
}

export async function openApp(page: Page, route = 'dashboard') {
  await page.goto(`./#/${route}`);
  await expect(page.locator('main')).toBeVisible();
}

export const MODULE_ROUTES = [
  'dashboard', 'roadmap', 'script', 'dramaturgy', 'characters', 'concept', 'blocking',
  'scenography', 'rehearsals', 'cues', 'journal', 'diploma', 'materials', 'settings',
];
