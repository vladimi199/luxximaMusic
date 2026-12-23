import { expect, test } from '@playwright/test';

const TOKEN = 'e2e-token';

test('профиль приложения, VK-профиль и настройки матового стекла (от 20%)', async ({ page }) => {
  await page.goto(`/?k=${TOKEN}`);

  await expect(page.locator('.account-gate')).toBeVisible();
  await page.getByRole('button', { name: /Попробовать демо/ }).click();
  await expect(page.locator('.dotify-shell')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.dot-motion-canvas')).toBeVisible();

  // 1. Страница профиля приложения
  await page.getByRole('button', { name: 'Профиль', exact: true }).click();
  await expect(page.locator('.profile-view')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.profile-hero')).toContainText('Демо');
  await expect(page.locator('.profile-stats')).toBeVisible();
  await expect(page.locator('.profile-stat-card')).toHaveCount(4);

  // 2. Переход в отдельную страницу VK-профиля и авто-вырезание токена из ссылки
  await page.getByRole('button', { name: 'VK', exact: true }).click();
  await expect(page.locator('.vk-profile-view')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.vk-profile-card')).toBeVisible();
  const vkTokenInput = page.locator('.vk-profile-view input[placeholder*="access_token"]');
  await expect(vkTokenInput).toBeVisible();
  await vkTokenInput.fill('https://oauth.vk.ru/blank.html#access_token=vk1.a.E2E_EXTRACTED_TOKEN_999&expires_in=0&user_id=1');
  await expect(vkTokenInput).toHaveValue('vk1.a.E2E_EXTRACTED_TOKEN_999');

  // 3. Настройки прозрачности окна (минимум 20%), Liquid Glass, размытия и прозрачных плашек
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.locator('button[data-theme-choice="light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.locator('button[data-theme-choice="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const opacitySlider = page.locator('input[data-setting="windowOpacity"]');
  await expect(opacitySlider).toBeAttached();
  await expect(opacitySlider).toHaveAttribute('min', '0.2');

  await opacitySlider.fill('0.35', { force: true });
  await opacitySlider.dispatchEvent('input');
  await opacitySlider.dispatchEvent('change');

  await expect(page.locator('html')).toHaveCSS('--window-opacity', '0.35');

  const blurSlider = page.locator('input[data-setting="blurStrength"]');
  await expect(blurSlider).toBeAttached();
  await blurSlider.fill('24', { force: true });
  await blurSlider.dispatchEvent('input');
  await blurSlider.dispatchEvent('change');
  await expect(page.locator('html')).toHaveCSS('--blur', '24px');

  const transparentSwitch = page.locator('[data-action="toggleTransparentPanels"]');
  await expect(transparentSwitch).toBeVisible();
  await transparentSwitch.click();
  await expect(page.locator('html')).toHaveAttribute('data-transparent-panels', 'on');
  await transparentSwitch.click();
  await expect(page.locator('html')).toHaveAttribute('data-transparent-panels', 'off');

  // Перезагрузка подтверждает сохранение настроек
  await page.reload();
  await expect(page.locator('.dotify-shell')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.dot-motion-canvas')).toBeVisible();
  await expect(page.locator('html')).toHaveCSS('--window-opacity', '0.35');

  // 4. Загрузка пользовательского GIF-фона, регулировка прозрачности и размытия, сброс
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  const fileInput = page.locator('input[data-setting="backgroundFile"]');
  await fileInput.setInputFiles({
    name: 'bg.gif',
    mimeType: 'image/gif',
    buffer: Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00])
  });

  await expect(page.locator('.dotify-custom-bg img')).toBeVisible({ timeout: 10_000 });

  const bgOpacity = page.locator('input[data-setting="backgroundOpacity"]');
  await bgOpacity.fill('0.45', { force: true });
  await bgOpacity.dispatchEvent('input');
  await bgOpacity.dispatchEvent('change');
  await expect(page.locator('html')).toHaveCSS('--bg-media-opacity', '0.45');

  const bgBlur = page.locator('input[data-setting="backgroundBlur"]');
  await bgBlur.fill('14', { force: true });
  await bgBlur.dispatchEvent('input');
  await bgBlur.dispatchEvent('change');
  await expect(page.locator('html')).toHaveCSS('--bg-media-blur', '14px');

  await page.locator('button[data-action="clearBackground"]').click();
  await expect(page.locator('.dotify-custom-bg')).toHaveCount(0);

  // 5. После выхода из Настроек капсула активной вкладки совпадает с кнопкой и не перекрывает соседние вкладки
  for (const tabLabel of ['Поиск', 'Библиотека', 'Плейлисты']) {
    await page.locator('.top-nav > .nav-btn', { hasText: tabLabel }).click();
    await page.waitForTimeout(350);
    const delta = await page.evaluate(() => {
      const btn = document.querySelector('.top-nav .nav-btn.active');
      const pill = btn?.querySelector('.nav-glass-pill')?.getBoundingClientRect();
      const rect = btn?.getBoundingClientRect();
      if (!pill || !rect) return null;
      return {
        dx: Math.abs(pill.left - rect.left),
        dy: Math.abs(pill.top - rect.top),
        dw: Math.abs(pill.width - rect.width),
        dh: Math.abs(pill.height - rect.height)
      };
    });
    expect(delta).not.toBeNull();
    expect(delta!.dx).toBeLessThanOrEqual(2.5);
    expect(delta!.dy).toBeLessThanOrEqual(2.5);
    expect(delta!.dw).toBeLessThanOrEqual(2.5);
    expect(delta!.dh).toBeLessThanOrEqual(2.5);
  }
});

test('в WebView2 хосте html и body строго прозрачны для просвета Windows', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __luxximaHostEmit?: () => void }).__luxximaHostEmit = () => {};
  });
  await page.goto(`/?k=${TOKEN}`);
  await page.getByRole('button', { name: /Попробовать демо/ }).click();
  await expect(page.locator('.dotify-shell')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('html')).toHaveAttribute('data-platform', 'webview');
  await expect(page.locator('html')).toHaveAttribute('data-transparent-bg', 'on');
  const bg = await page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).backgroundColor,
    body: getComputedStyle(document.body).backgroundColor
  }));
  expect(bg.html).toBe('rgba(0, 0, 0, 0)');
  expect(bg.body).toBe('rgba(0, 0, 0, 0)');
});
