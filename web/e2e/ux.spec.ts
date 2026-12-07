import { expect, test } from '@playwright/test';

const TOKEN = 'e2e-token';

function silentWav(seconds = 5): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function seconds(text: string): number {
  const [m, s] = text.split(':').map(Number);
  return (m || 0) * 60 + (s || 0);
}

test.use({ viewport: { width: 1277, height: 640 } });

test('колесо прокручивает библиотеку, пауза не сбрасывает трек, меню переключает разделы', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.clear(); } catch { /* noop */ } });
  // Плеер проверяем на локальном WAV: сеть Internet Archive не должна делать тест флаки.
  await page.route('**/api/stream/**', (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: silentWav() }));
  await page.goto(`/?k=${TOKEN}`);
  // Тесты идут в одном сервере: сбрасываем демо-сессию, оставшуюся от соседнего теста.
  await page.request.post('/api/app/logout');
  await page.reload();
  await expect(page.locator('.account-gate')).toBeVisible();
  await page.getByRole('button', { name: /Попробовать демо/ }).click();
  await expect(page.locator('.dotify-shell')).toBeVisible({ timeout: 20_000 });

  await page.locator('.nav-btn', { hasText: 'Библиотека' }).click();
  await expect(page.locator('.track-row').first()).toBeVisible({ timeout: 20_000 });

  // Колесо мыши над библиотекой.
  const scroll = page.locator('.dotify-main');
  const box = await scroll.boundingBox();
  const before = await scroll.evaluate((element) => element.scrollTop);
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.wheel(0, 700);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(before);

  // Пауза и возобновление не должны начинать трек с нуля.
  await page.locator('.track-row').first().click();
  const title = await page.locator('.track-row').first().locator('.track-title').innerText();
  await expect(page.locator('.now-bar-meta .strong')).toHaveText(title);
  await expect
    .poll(async () => seconds(await page.locator('.now-bar-progress .time').first().innerText()), { timeout: 25_000 })
    .toBeGreaterThan(0);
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
  await page.locator('.nav-btn', { hasText: 'Плеер' }).click();
  await expect(page.getByText('Очередь')).toBeVisible();
  await expect(page.locator('.now-bar-meta .strong')).toHaveText(title);

  await page.screenshot({ path: '../docs/player-fixed.png' });
});
