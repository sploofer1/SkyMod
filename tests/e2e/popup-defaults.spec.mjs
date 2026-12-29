import { test, expect } from '@playwright/test';
import { launchExtension, resetStorage, openPopup } from './helpers/extension.mjs';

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

test('popup starts with icon-matched default palette on empty storage', async () => {
  const page = await openPopup(ext.context, ext.id);

  const values = await page.evaluate(() => {
    const root = document.documentElement;
    const style = getComputedStyle(root);
    const body = getComputedStyle(document.body);
    const gradient = style.getPropertyValue('--mod-bg');
    const mod = getComputedStyle(document.querySelector('.logo-mod'));
    return {
      bg: body.backgroundColor,
      elevated2: style.getPropertyValue('--bg-elevated-2').trim(),
      text: style.getPropertyValue('--text').trim(),
      accent: style.getPropertyValue('--accent').trim(),
      accentRgb: style.getPropertyValue('--accent-rgb').trim(),
      modBg: gradient,
      modBgImage: mod.backgroundImage,
      pcbNodeFill: typeof pcbNodeFill === 'string' ? pcbNodeFill : null,
    };
  });

  expect(values.bg).toBe('rgb(21, 16, 17)');
  expect(values.elevated2).toBe('#211a1d');
  expect(values.text).toBe('#f7f1e8');
  expect(values.accent).toBe('#a312f3');
  expect(values.accentRgb).toBe('163, 18, 243');
  expect(values.modBg.toLowerCase()).toContain('#a312f3');
  expect(values.modBg.toLowerCase()).toContain('#f94919');
  expect(values.modBgImage).toContain('rgb(163, 18, 243)');
  expect(values.modBgImage).toContain('rgb(249, 73, 25)');
  expect(values.pcbNodeFill).toBe('#f94919');

  await page.close();
});
