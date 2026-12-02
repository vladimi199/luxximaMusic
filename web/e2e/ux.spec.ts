import { expect, test } from '@playwright/test';

const TOKEN = 'e2e-token';

function seconds(text: string): number {
  const [m, s] = text.split(':').map(Number);
  return (m || 0) * 60 + (s || 0);
}

test.use({ viewport: { width: 1277, height: 640 } });

test('колесо прокручивает список, пауза не сбрасывает трек, меню поверх панелей', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* noop */ } });
  await page.goto(`/?k=${TOKEN}`);
  // Тесты идут в одном сервере: сбрасываем демо-сессию, оставшуюся от соседнего теста.
  await page.request.post('/api/auth/logout');
  await page.reload();
  await page.getByRole('button', { name: /Попробовать демо/ }).click();
  await expect(page.locator('.track-row').first()).toBeVisible({ timeout: 20_000 });

  // Колесо мыши над списком треков.
  const scroll = page.locator('.dock-root .panel-scroll').filter({ has: page.locator('.track-row') }).first();
  const box = await scroll.boundingBox();
  const before = await scroll.evaluate((element) => element.scrollTop);
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(before);

  // Пауза и возобновление не должны начинать трек с нуля.
  await page.locator('.track-row .track-play').first().click();
  await expect(page.locator('.now-bar-meta .strong')).toHaveText('Night Drive');
  await page.waitForTimeout(2600);
  const playing = seconds(await page.locator('.now-bar-progress .time').first().innerText());
  await page.locator('.play-round').click();
  await page.waitForTimeout(1200);
  const paused = seconds(await page.locator('.now-bar-progress .time').first().innerText());
  await page.locator('.play-round').click();
  await page.waitForTimeout(1200);
  const resumed = seconds(await page.locator('.now-bar-progress .time').first().innerText());
  expect(playing).toBeGreaterThan(0);
  expect(paused).toBeGreaterThan(0);
  expect(resumed).toBeGreaterThanOrEqual(paused);

  // Меню панелей должно быть выше докинга, а не за ним.
  await page.locator('.panel-menu > button').click();
  const menu = await page.locator('.menu').boundingBox();
  const menuOnTop = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.menu') !== null, {
    x: menu!.x + 20,
    y: menu!.y + 40
  });
  expect(menuOnTop).toBe(true);

  await page.screenshot({ path: '../docs/menu-fixed.png' });
});
