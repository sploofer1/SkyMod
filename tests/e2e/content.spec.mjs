import { test, expect } from '@playwright/test';
import {
  launchExtension, resetStorage, seedStorage, waitForStorage,
  mockSkyengPage, schedulePageHtml, localDateKey,
} from './helpers/extension.mjs';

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

test('schedule page gets root colors, card CSS, parts CSS, custom block and schedule cache', async () => {
  const date = localDateKey();
  await seedStorage(ext.sw, {
    primaryColor: { mode: 'solid', solid: '#123456', gradientType: 'linear', angle: 135, stops: [], custom: '' },
    cardColor: { mode: 'solid', solid: '#ff0066', gradientType: 'linear', angle: 135, stops: [], custom: '' },
    scheduleSubjectColors: { math: '#00aa88' },
    nowLineColor: '#ff0000',
    customBlocks: [{ id: 'b1', title: 'Свой блок', startMin: 570, endMin: 600, color: '#f94919', date, weekdays: [] }],
    sitePartsCss: {
      'now-line': { enabled: true, css: '[data-test="student schedule now marker"] { opacity: 0.77; }' },
    },
  });

  const page = await ext.context.newPage();
  await mockSkyengPage(page, '/student/schedule', schedulePageHtml({ date }));
  await page.waitForSelector('#skyplus-theme', { state: 'attached' });

  const info = await page.evaluate(() => ({
    rootColor: document.documentElement.style.getPropertyValue('--ds-color-background-primary'),
    themeCss: document.getElementById('skyplus-theme').textContent,
    scheduleCss: document.getElementById('skymod-schedule-style')?.textContent || '',
    customBlockText: document.querySelector('.skymod-custom-block')?.textContent || '',
    customBlockColor: document.querySelector('.skymod-custom-block')?.style.getPropertyValue('--skymod-cb-color') || '',
    customBlockTitle: document.querySelector('.skymod-custom-block')?.getAttribute('title') || '',
  }));
  expect(info.rootColor).toBe('#123456');
  expect(info.themeCss).toContain('255, 0, 102');
  expect(info.themeCss).toContain('skymod part: now-line');
  expect(info.themeCss).toContain('opacity: 0.77');
  expect(info.scheduleCss).toContain('--skymod-subject-rgb: 0, 170, 136');
  expect(info.customBlockColor).toBe('#f94919');
  expect(info.customBlockText).toContain('Свой блок');
  expect(info.customBlockTitle).toContain('09:30–10:00');

  const stored = await waitForStorage(ext.sw, data => data.siteScheduleCache && data.siteScheduleCache.date === date);
  expect(stored.siteScheduleCache.lessons[0].title).toBe('Математика');
  expect(stored.siteScheduleCache.lessons[0].subject).toBe('math');
  expect(stored.siteScheduleCache.subjects.math).toBe('Математика');
  await page.close();
});

test('external links open in a new tab on plain click and through background on Ctrl+click', async () => {
  await seedStorage(ext.sw, { externalLinksNewTab: true });
  await ext.context.route('https://example.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>external</title>' }));

  const page = await ext.context.newPage();
  await mockSkyengPage(page, '/student/schedule', schedulePageHtml());
  await page.waitForSelector('#skyplus-theme', { state: 'attached' });

  const linkState = await page.evaluate(() => {
    const link = document.getElementById('ext-link');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    return { target: link.target, rel: link.rel };
  });
  expect(linkState.target).toBe('_blank');
  expect(linkState.rel).toContain('noopener');

  const pagePromise = ext.context.waitForEvent('page');
  await page.evaluate(() => {
    const link = document.getElementById('ext-link');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
  });
  const opened = await pagePromise;
  await opened.waitForLoadState('domcontentloaded').catch(() => {});
  expect(opened.url()).toBe('https://example.com/page');
  await opened.close();
  await page.close();
});

test('externalLinksNewTab disabled leaves link target untouched', async () => {
  await seedStorage(ext.sw, { externalLinksNewTab: false });
  const page = await ext.context.newPage();
  await mockSkyengPage(page, '/student/schedule', schedulePageHtml());
  await page.waitForSelector('#skyplus-theme', { state: 'attached' });
  const target = await page.evaluate(() => {
    const link = document.getElementById('ext-link');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    return link.target;
  });
  expect(target).toBe('');
  await page.close();
});

test('safe mode on test pages removes theme while safeModeOnTests=false applies it', async () => {
  const date = localDateKey();
  await seedStorage(ext.sw, {
    primaryColor: { mode: 'solid', solid: '#123456', gradientType: 'linear', angle: 135, stops: [], custom: '' },
    customBlocks: [{ id: 'b1', title: 'Свой блок', startMin: 570, endMin: 600, color: '#f94919', date, weekdays: [] }],
    safeModeOnTests: true,
  });
  const page = await ext.context.newPage();
  await mockSkyengPage(page, '/code/test/abc', schedulePageHtml({ date }));
  await page.waitForTimeout(600);
  const safe = await page.evaluate(() => ({
    style: !!document.getElementById('skyplus-theme'),
    scheduleStyle: !!document.getElementById('skymod-schedule-style'),
    customBlock: !!document.querySelector('.skymod-custom-block'),
    antilock: document.documentElement.getAttribute('data-skymod-antilock'),
  }));
  expect(safe).toEqual({ style: false, scheduleStyle: false, customBlock: false, antilock: '0' });
  await page.close();

  await seedStorage(ext.sw, { safeModeOnTests: false });
  const page2 = await ext.context.newPage();
  await mockSkyengPage(page2, '/code/test/abc', schedulePageHtml({ date }));
  await page2.waitForSelector('#skyplus-theme', { state: 'attached' });
  expect(await page2.evaluate(() => document.documentElement.style.getPropertyValue('--ds-color-background-primary'))).toBe('#123456');
  await page2.close();
});
