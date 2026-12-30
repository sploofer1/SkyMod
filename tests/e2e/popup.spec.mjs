import { test, expect } from '@playwright/test';
import { launchExtension, resetStorage, openPopup, seedStorage, waitForStorage } from './helpers/extension.mjs';

let ext;

test.beforeAll(async () => {
  ext = await launchExtension();
});

test.afterAll(async () => {
  await ext.close();
});

test.beforeEach(async () => {
  await resetStorage(ext.sw);
});

test('renders all six tabs and opens a collapsed group', async () => {
  const page = await openPopup(ext.context, ext.id);
  const labels = await page.locator('#tabs .tab-btn').allTextContents();
  expect(labels.map(s => s.trim())).toEqual(['Вид', 'Расписание', 'Удобство', 'Telegram', 'Попап', 'Ещё']);

  const group = page.locator('.group', { has: page.locator('.group-header', { hasText: 'Фон страницы' }) });
  await expect(group).not.toHaveClass(/\bopen\b/);
  await group.locator('.group-header').click();
  await expect(group).toHaveClass(/\bopen\b/);
  await expect(group.locator('input[type="text"]')).toBeVisible();
  await page.close();
});

test('toggle externalLinksNewTab persists to storage and survives reopen', async () => {
  const page = await openPopup(ext.context, ext.id);
  await page.locator('#tabs .tab-btn', { hasText: 'Удобство' }).click();
  const toggle = page.locator('.field', { hasText: 'Внешние ссылки — в новой вкладке' }).locator('input[type="checkbox"]');
  await expect(toggle).toBeChecked();
  await page.locator('.field', { hasText: 'Внешние ссылки — в новой вкладке' }).locator('.switch-track').click();
  const stored = await waitForStorage(ext.sw, data => data.externalLinksNewTab === false);
  expect(stored.externalLinksNewTab).toBe(false);
  await page.close();

  const reopened = await openPopup(ext.context, ext.id);
  await reopened.locator('#tabs .tab-btn', { hasText: 'Удобство' }).click();
  await expect(reopened.locator('.field', { hasText: 'Внешние ссылки — в новой вкладке' }).locator('input[type="checkbox"]')).not.toBeChecked();
  await reopened.close();
});

test('changing popupSize updates data-size and stores the value', async () => {
  const page = await openPopup(ext.context, ext.id);
  await page.locator('#tabs .tab-btn', { hasText: 'Попап' }).click();
  const select = page.locator('.field', { hasText: 'Размер попапа' }).locator('select');
  await select.selectOption('compact');
  await expect(page.locator('html')).toHaveAttribute('data-size', 'compact');
  const stored = await waitForStorage(ext.sw, data => data.popupSize === 'compact');
  expect(stored.popupSize).toBe('compact');
  await page.close();
});

test('switching tabs stores lastActiveTab and reopens on it', async () => {
  const page = await openPopup(ext.context, ext.id);
  await page.locator('#tabs .tab-btn', { hasText: 'Попап' }).click();
  await expect(page.locator('#tabs .tab-btn.active')).toContainText('Попап');
  const stored = await waitForStorage(ext.sw, data => data.lastActiveTab === 'popup');
  expect(stored.lastActiveTab).toBe('popup');
  await page.close();

  const reopened = await openPopup(ext.context, ext.id);
  await expect(reopened.locator('#tabs .tab-btn.active')).toContainText('Попап');
  await expect(reopened.locator('.field', { hasText: 'Размер попапа' })).toBeVisible();
  await reopened.close();
});

test('reset clears site color keys and restores new popup defaults', async () => {
  await seedStorage(ext.sw, {
    primaryColor: { mode: 'solid', solid: '#123456', gradientType: 'linear', angle: 135, stops: [], custom: '' },
    cardColor: '#abcdef',
    mathBtnColor: '#111111',
    nowLineColor: '#222222',
    popupUiColor: { mode: 'solid', solid: '#ff0000', gradientType: 'linear', angle: 135, stops: [], custom: '' },
    modColor: { mode: 'solid', solid: '#00ff00', gradientType: 'linear', angle: 135, stops: [], custom: '' },
    builderEnabled: true,
  });
  const page = await openPopup(ext.context, ext.id, '?tab=more');
  await page.locator('#resetBtn').click();
  await expect(page.locator('#resetBtn')).toContainText('Точно?');
  await page.locator('#resetBtn').click();

  const stored = await waitForStorage(ext.sw, data => data.builderEnabled === false && data.primaryColor === undefined);
  for (const key of ['primaryColor', 'cardColor', 'mathBtnColor', 'nowLineColor']) {
    expect(stored[key]).toBeUndefined();
  }
  expect(stored.builderEnabled).toBe(false);
  expect(stored.popupUiColor.solid).toBe('#a312f3');
  expect(stored.modColor.mode).toBe('gradient');
  expect(stored.modColor.stops[0].color).toBe('#a312f3');
  expect(stored.modColor.stops[1].color).toBe('#f94919');
  await page.close();
});

test('export button downloads JSON with exported settings', async () => {
  await seedStorage(ext.sw, { popupSize: 'xl', builderCss: 'body{color:red}' });
  const page = await openPopup(ext.context, ext.id, '?tab=more');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#exportAllBtn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('skymod-settings.json');
  const filePath = await download.path();
  const fs = await import('node:fs/promises');
  const payload = JSON.parse(await fs.readFile(filePath, 'utf8'));
  expect(payload.skymodExport).toBe('all-settings');
  expect(payload.settings.popupSize).toBe('xl');
  expect(payload.settings.builderCss).toBe('body{color:red}');
  await expect(page.locator('#backupStatus')).toContainText('скачан');
  await page.close();
});
