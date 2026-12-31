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

test('saves, applies and clears site presets with code, layer and cursor option', async () => {
  const page = await openBuilder();
  await page.locator('.mode-btn[data-mode="site"]').click();
  const html = '<canvas id="c"></canvas>';
  const css = '#c { position: fixed; inset: 0; }';
  const js = 'console.log("site");';
  await page.locator('#site-code-html').fill(html);
  await page.locator('#site-code-css').fill(css);
  await page.locator('#site-code-js').fill(js);
  await page.locator('#site-opt-layer').selectOption('over');
  await page.locator('label.switch', { has: page.locator('#site-opt-interactive') }).locator('.switch-track').click();
  await waitForStorage(ext.sw, data =>
    data.siteBuilderHtml === html && data.siteBuilderCss === css && data.siteBuilderJs === js &&
    data.siteBuilderLayer === 'over' && data.siteBuilderInteractive === true,
  );

  page.once('dialog', dialog => dialog.accept('Фон на ночь'));
  await page.locator('#site-preset-save').click();
  const withPreset = await waitForStorage(ext.sw, data => Array.isArray(data.siteBuilderPresets) && data.siteBuilderPresets.length === 1);
  expect(withPreset.siteBuilderPresets[0]).toMatchObject({
    name: 'Фон на ночь', html, css, js, layer: 'over', interactive: true,
  });
  expect(typeof withPreset.siteBuilderPresets[0].parts).toBe('object');
  await expect(page.locator('#site-preset-list')).toContainText('Фон на ночь');

  const changed = '#c { color: red; }';
  await page.locator('#site-code-css').fill(changed);
  await waitForStorage(ext.sw, data => data.siteBuilderCss === changed);
  await page.locator('#site-preset-list .preset-name', { hasText: 'Фон на ночь' }).click();
  const restored = await waitForStorage(ext.sw, data => data.siteBuilderCss === css && data.siteBuilderLayer === 'over');
  expect(restored.siteBuilderHtml).toBe(html);
  expect(restored.siteBuilderJs).toBe(js);
  expect(restored.siteBuilderInteractive).toBe(true);
  await expect(page.locator('#site-code-css')).toHaveValue(css);
  await expect(page.locator('#site-opt-layer')).toHaveValue('over');

  page.once('dialog', dialog => dialog.accept());
  await page.locator('#clear-site-code').click();
  const cleared = await waitForStorage(ext.sw, data =>
    data.siteBuilderHtml === '' && data.siteBuilderCss === '' && data.siteBuilderJs === '',
  );
  expect(cleared.siteBuilderHtml).toBe('');
  expect(cleared.siteBuilderCss).toBe('');
  expect(cleared.siteBuilderJs).toBe('');
  await expect(page.locator('#site-code-html')).toHaveValue('');
  await page.close();
});

test('exports and imports popup constructor file and reports malformed JSON', async () => {
  const fs = await import('node:fs/promises');
  await seedStorage(ext.sw, {
    builderHtml: '<b id="x"></b>',
    builderCss: '#x { color: red; }',
    builderJs: 'root.dataset.ok = "1";',
    builderLayer: 'over',
    builderScope: 'header',
    builderInteractive: true,
    builderGlobalCss: '.tab-content { opacity: 1; }',
    builderGlobalCssEnabled: true,
  });
  const page = await openBuilder();
  await expect(page.locator('#code-html')).toHaveValue('<b id="x"></b>');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#file-export').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('skymod-constructor.json');
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  expect(exported).toMatchObject({
    html: '<b id="x"></b>',
    css: '#x { color: red; }',
    js: 'root.dataset.ok = "1";',
    layer: 'over',
    scope: 'header',
    interactive: true,
    globalCss: '.tab-content { opacity: 1; }',
    globalCssEnabled: true,
  });

  const imported = {
    html: '<i id="y"></i>',
    css: '#y { opacity: .5; }',
    js: 'console.log("imported");',
    layer: 'under',
    scope: 'panel',
    interactive: false,
    globalCss: 'body { color: blue; }',
    globalCssEnabled: true,
  };
  await page.locator('#file-import-input').setInputFiles({
    name: 'preset.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  const stored = await waitForStorage(ext.sw, data => data.builderCss === imported.css && data.builderHtml === imported.html);
  expect(stored).toMatchObject({
    builderHtml: imported.html,
    builderCss: imported.css,
    builderJs: imported.js,
    builderLayer: 'under',
    builderScope: 'panel',
    builderInteractive: false,
    builderGlobalCss: imported.globalCss,
    builderGlobalCssEnabled: true,
  });
  await expect(page.locator('#code-css')).toHaveValue(imported.css);
  await expect(page.locator('#opt-scope')).toHaveValue('panel');

  await page.locator('#file-import-input').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{broken'),
  });
  await expect(page.locator('#error-list .error-entry').last()).toContainText('Не удалось прочитать файл');
  await page.close();
});
