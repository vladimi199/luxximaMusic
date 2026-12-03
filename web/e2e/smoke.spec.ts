import { expect, test } from '@playwright/test';

const TOKEN = 'e2e-token';

test('демо-вход, библиотека, плеер и VK Mix работают', async ({ page }) => {
  await page.goto(`/?k=${TOKEN}`);

  await expect(page.getByText('Вход в аккаунт')).toBeVisible();
  await page.getByRole('button', { name: /Попробовать демо/ }).click();

  await expect(page.locator('.dotify-shell')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: /Звуки для вашего дня/ })).toBeVisible();

  await page.locator('.rail-btn', { hasText: 'Библиотека' }).click();
  const firstRow = page.locator('.track-row').first();
  await expect(firstRow).toBeVisible({ timeout: 20_000 });
  await expect(firstRow.locator('.track-title')).toHaveText('Night Drive');

  await firstRow.click();
  await expect(page.locator('.now-bar-meta .strong')).toHaveText('Night Drive');
  await expect(page.locator('.now-bar-meta .muted')).toContainText('Neon Tape');

  await page.screenshot({ path: '../docs/screenshot-library.png' });

  await page.locator('.rail-btn', { hasText: 'VK Mix' }).click();
  await expect(page.locator('.mix-card-row').first()).toBeVisible({ timeout: 20_000 });
  expect(await page.locator('.mix-card-row').count()).toBeGreaterThan(0);

  await page.locator('.mix-card-row').first().click();
  await expect(page.locator('.now-label')).toContainText('VK Mix');

  await page.screenshot({ path: '../docs/screenshot-mix.png' });
});
