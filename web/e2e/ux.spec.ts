import { expect, test } from '@playwright/test';

const TOKEN = 'e2e-token';

function seconds(text: string): number {
  const [m, s] = text.split(':').map(Number);
  return (m || 0) * 60 + (s || 0);
}

test.use({ viewport: { width: 1277, height: 640 } });

test('колесо прокручивает библиотеку, пауза не сбрасывает трек, рельс переключает разделы', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* noop */ } });
  await page.goto(`/?k=${TOKEN}`);
  // Тесты идут в одном сервере: сбрасываем демо-сессию, оставшуюся от соседнего теста.
  await page.request.post('/api/auth/logout');
  await page.reload();
  await page.getByRole('button', { name: /Попробовать демо/ }).click();
  await expect(page.locator('.dotify-shell')).toBeVisible({ timeout: 20_000 });

  await page.locator('.rail-btn', { hasText: 'Библиотека' }).click();
  await expect(page.locator('.track-row').first()).toBeVisible({ timeout: 20_000 });

  // Колесо мыши над библиотекой.
  const scroll = page.locator('.dotify-view');
  const box = await scroll.boundingBox();
  const before = await scroll.evaluate((element) => element.scrollTop);
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.wheel(0, 700);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(before);

  // Пауза и возобновление не должны начинать трек с нуля.
  await page.locator('.track-row').first().click();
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

  // Рельс переключает разделы и оставляет плеер на месте.
  await page.locator('.rail-btn', { hasText: 'Плеер' }).click();
  await expect(page.getByText('Очередь')).toBeVisible();
  await expect(page.locator('.now-bar-meta .strong')).toHaveText('Night Drive');

  await page.screenshot({ path: '../docs/player-fixed.png' });
});
