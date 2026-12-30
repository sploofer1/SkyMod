import { test, expect } from '@playwright/test';
import { launchExtension, resetStorage, seedStorage, openExtensionPage, waitForStorage } from './helpers/extension.mjs';

let ext;

test.beforeAll(async () => {
  ext = await launchExtension();
});

test.afterAll(async () => {
  await ext.close();
});

test.beforeEach(async () => {
  await resetStorage(ext.sw);
  await seedStorage(ext.sw, { builderTourDone: true });
});

async function openBuilder() {
  const page = await openExtensionPage(ext.context, ext.id, 'popup/builder.html');
  await page.waitForSelector('.mode-btn.active');
  await page.waitForFunction(() => document.querySelector('#mode-hint').textContent.trim().length > 0);
  return page;
}

test('switches between popup and site modes', async () => {
  const page = await openBuilder();
  await expect(page.locator('.mode-btn[data-mode="popup"]')).toHaveClass(/active/);
  expect(await page.locator('#mode-hint').textContent()).toContain('окне расширения');
  await expect(page.locator('#layout')).not.toHaveClass(/mode-site/);

  await page.locator('.mode-btn[data-mode="site"]').click();
  await expect(page.locator('.mode-btn[data-mode="site"]')).toHaveClass(/active/);
  expect(await page.locator('#mode-hint').textContent()).toContain('avatar.skyeng.ru');
  await expect(page.locator('#layout')).toHaveClass(/mode-site/);
  await expect(page.locator('#parts-block')).toBeVisible();
  const stored = await waitForStorage(ext.sw, data => data.builderPageMode === 'site');
  expect(stored.builderPageMode).toBe('site');
  await page.close();
});

test('autosaves popup HTML/CSS/JS and enabled toggle', async () => {
  const page = await openBuilder();
  const css = '#c { width: 100%; height: 100%; }';
  await page.locator('#code-css').fill(css);
  const stored = await waitForStorage(ext.sw, data => data.builderCss === css);
  expect(stored.builderCss).toBe(css);

  await page.locator('label.switch', { has: page.locator('#opt-enabled') }).locator('.switch-track').click();
  const enabled = await waitForStorage(ext.sw, data => data.builderEnabled === true);
  expect(enabled.builderEnabled).toBe(true);
  await page.close();
});

test('saves a preset and inserts an example', async () => {
  const page = await openBuilder();
  await page.locator('#code-css').fill('.x { color: red; }');
  await waitForStorage(ext.sw, data => data.builderCss === '.x { color: red; }');

  page.once('dialog', dialog => dialog.accept('Мой пресет'));
  await page.locator('#preset-save').click();
  const stored = await waitForStorage(ext.sw, data => Array.isArray(data.builderPresets) && data.builderPresets.length === 1);
  expect(stored.builderPresets[0].name).toBe('Мой пресет');
  expect(stored.builderPresets[0].css).toBe('.x { color: red; }');

  await page.locator('#example-select').selectOption('1');
  await page.locator('#example-btn').click();
  const css = await page.locator('#code-css').inputValue();
  expect(css.length).toBeGreaterThan(0);
  await waitForStorage(ext.sw, data => data.builderCss === css);
  await expect(page.locator('#preset-list')).toContainText('Мой пресет');
  await page.close();
});

test('edits a site part CSS and saves sitePartsCss', async () => {
  const page = await openBuilder();
  await page.locator('.mode-btn[data-mode="site"]').click();
  await page.locator('#part-select').selectOption('now-line');
  const css = '[data-test="student schedule now marker"] { background: #ff00ff !important; }';
  await page.locator('#part-css').fill(css);
  const stored = await waitForStorage(ext.sw, data => data.sitePartsCss && data.sitePartsCss['now-line'] && data.sitePartsCss['now-line'].css === css);
  expect(stored.sitePartsCss['now-line'].css).toBe(css);
  expect(stored.sitePartsCss['now-line'].enabled).toBe(true);
  await expect(page.locator('#part-state-label')).toHaveText('Применяется на сайте');
  await page.close();
});
