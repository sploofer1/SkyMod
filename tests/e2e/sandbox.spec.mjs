import { test, expect } from '@playwright/test';
import {
  launchExtension, resetStorage, seedStorage, openPopup, waitForStorage,
  openExtensionPage, mockSkyengPage, simplePageHtml, schedulePageHtml, localDateKey,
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

test('popup sandbox runs user code with no chrome APIs and logs to parent', async () => {
  const page = await openPopup(ext.context, ext.id);
  const frame = page.frame({ url: /popup\/sandbox\.html/ });
  expect(frame).toBeTruthy();

  await page.evaluate(() => {
    window.__probeMsgs = [];
    window.addEventListener('message', ev => {
      if (ev.data && (ev.data.probe || (typeof ev.data.type === 'string' && ev.data.type.startsWith('skymod-')))) {
        window.__probeMsgs.push(ev.data);
      }
    });
  });

  await page.evaluate(() => {
    const frameEl = document.getElementById('builder-frame');
    frameEl.contentWindow.postMessage({
      type: 'skymod-sandbox-run',
      payload: {
        html: '<div id="probe"></div>',
        css: '#probe { color: rgb(1, 2, 3); }',
        js: `
          console.log('hello from sandbox');
          root.querySelector('#probe').textContent = 'started';
          parent.postMessage({
            probe: true,
            chromeType: typeof chrome === 'object' && chrome ? typeof chrome.runtime : 'undefined',
            storageType: typeof chrome === 'object' && chrome ? typeof chrome.storage : 'undefined',
            theme: theme.accent
          }, '*');
          storage.set('roundtrip', { n: 7 }).then(() => storage.get('roundtrip')).then(v => {
            root.querySelector('#probe').textContent = 'value:' + v.n;
          });
        `,
        theme: { accent: '#a312f3' },
      },
    }, '*');
  });

  await page.waitForFunction(() => window.__probeMsgs.some(m => m.probe === true));
  await page.waitForFunction(() => window.__probeMsgs.some(m => m.type === 'skymod-sandbox-ok'));
  const messages = await page.evaluate(() => window.__probeMsgs);
  const probe = messages.find(m => m.probe);
  expect(probe.chromeType).toBe('undefined');
  expect(probe.storageType).toBe('undefined');
  expect(probe.theme).toBe('#a312f3');
  expect(messages.some(m => m.type === 'skymod-sandbox-log' && m.level === 'log' && m.message.includes('hello from sandbox'))).toBe(true);

  const stored = await waitForStorage(ext.sw, data => data['builderData:roundtrip'] && data['builderData:roundtrip'].n === 7);
  expect(stored['builderData:roundtrip']).toEqual({ n: 7 });
  await expect(frame.locator('#probe')).toHaveText('value:7');

  const color = await frame.locator('#probe').evaluate(el => getComputedStyle(el).color);
  expect(color).toBe('rgb(1, 2, 3)');
  await page.close();
});

test('behavior sandbox protocol applies classes, vars, slots and sanitizes HTML', async () => {
  const page = await openExtensionPage(ext.context, ext.id, 'popup/behavior-sandbox.html');
  await page.evaluate(() => {
    window.__msgs = [];
    window.addEventListener('message', ev => {
      if (ev.data && typeof ev.data.type === 'string' && ev.data.type.startsWith('skymod-behavior-')) {
        window.__msgs.push(ev.data);
      }
    });
    window.postMessage({
      type: 'skymod-behavior-init',
      parts: [{
        partId: 'p1',
        js: `
          api.onCards(cards => {
            cards.forEach(card => {
              api.card(card.id).addClass('active').setVar('tint', '#123').setData('kind', 'x').setText('label', 'ready');
              api.log('card ' + card.id);
            });
          });
        `,
      }],
    }, '*');
  });
  await page.evaluate(() => {
    window.postMessage({ type: 'skymod-behavior-cards', partId: 'p1', cards: [{ id: 'c1', title: 'A' }] }, '*');
  });
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'skymod-behavior-state' && m.states && m.states.c1));
  const state = await page.evaluate(() => window.__msgs.find(m => m.type === 'skymod-behavior-state').states.c1);
  expect(state.classes).toEqual(['active']);
  expect(state.vars).toEqual({ tint: '#123' });
  expect(state.data).toEqual({ kind: 'x' });
  expect(state.text).toEqual({ label: 'ready' });
  expect(await page.evaluate(() => window.__msgs.some(m => m.type === 'skymod-behavior-log' && m.message.includes('card c1')))).toBe(true);

  await page.evaluate(() => {
    window.__msgs = [];
    window.postMessage({
      type: 'skymod-behavior-init',
      parts: [{ partId: 'p2', js: 'throw new Error("boom");' }],
    }, '*');
  });
  await page.waitForFunction(() => window.__msgs.some(m => m.type === 'skymod-behavior-error' && m.partId === 'p2'));
  const error = await page.evaluate(() => window.__msgs.find(m => m.type === 'skymod-behavior-error').message);
  expect(error).toContain('boom');
  await page.close();
});

test('content behavior part renders escaped slot, applies state and logs', async () => {
  const date = localDateKey();
  const rawTitle = '<img src=x onerror="window.__pwned=1">';
  const titleWithHtml = `Занятие 10:00-11:00 ${rawTitle}`;
  await seedStorage(ext.sw, {
    sitePartsCss: {
      'schedule-card': {
        enabled: true,
        css: '',
        html: '<span class="raw" data-skymod-slot="raw">{{title}}</span><span class="probe" data-skymod-slot="label">{{title}}</span>',
        js: `
          api.onCards(cards => {
            cards.forEach(card => {
              api.card(card.id).addClass('probe-on').setVar('probe', '1').setText('label', 'x' + card.id);
              api.log('seen ' + card.id);
            });
          });
        `,
      },
    },
  });
  const page = await ext.context.newPage();
  await mockSkyengPage(page, '/student/schedule', schedulePageHtml({ date, aria: titleWithHtml }));
  const card = page.locator('[data-test="student schedule slot"]');
  await expect(card).toHaveClass(/skymod-is-probe-on/);
  await expect(card.locator('.skymod-card-slot .probe')).toHaveText('xslot-1');
  await expect(card.locator('.skymod-card-slot .raw')).toHaveText(rawTitle);
  expect(await card.evaluate(el => el.style.getPropertyValue('--skymod-probe'))).toBe('1');
  expect(await page.locator('.skymod-card-slot img').count()).toBe(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();

  const stored = await waitForStorage(ext.sw, data => Array.isArray(data.behaviorLog) && data.behaviorLog.some(e => e.message === 'seen slot-1'));
  expect(stored.behaviorLog.some(e => e.message === 'seen slot-1')).toBe(true);
  await page.close();
});
