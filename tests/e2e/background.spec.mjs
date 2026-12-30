import { test, expect } from '@playwright/test';
import { launchExtension, resetStorage, seedStorage, openExtensionPage, waitForStorage, localDateKey } from './helpers/extension.mjs';

let ext;

test.beforeAll(async () => {
  ext = await launchExtension();
  await ext.sw.evaluate(async () => {
    if (typeof updateCheckPromise !== 'undefined' && updateCheckPromise) await updateCheckPromise;
  });
});

test.afterAll(async () => {
  await ext.close();
});

test.beforeEach(async () => {
  await resetStorage(ext.sw);
  await ext.sw.evaluate(async () => {
    try { await chrome.action.setBadgeText({ text: '' }); } catch {}
  });
});

test('blockTrackers enables and disables the declarativeNetRequest ruleset', async () => {
  await ext.sw.evaluate(() => setTrackerBlocking(true));
  let enabled = await ext.sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
  expect(enabled).toContain('block_trackers');

  await ext.sw.evaluate(() => setTrackerBlocking(false));
  enabled = await ext.sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
  expect(enabled).not.toContain('block_trackers');

  await seedStorage(ext.sw, { blockTrackers: true });
  await expect.poll(async () => ext.sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets())).toContain('block_trackers');

  await seedStorage(ext.sw, { blockTrackers: false });
  await expect.poll(async () => ext.sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets())).not.toContain('block_trackers');
});

test('alarms for telegram tick and update check are registered', async () => {
  await expect.poll(async () => {
    const alarms = await ext.sw.evaluate(() => chrome.alarms.getAll());
    return alarms.map(a => a.name).sort();
  }).toEqual(expect.arrayContaining(['skymod-tg-tick', 'skymod-update-check']));
});

test('update check stores version, validates release url and controls badge', async () => {
  await ext.sw.evaluate(() => {
    self.__origFetch = self.__origFetch || fetch;
    fetch = async (url) => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v99.1.0',
        html_url: 'https://example.evil/releases/v99.1.0',
      }),
    });
  });

  await ext.sw.evaluate(() => updateCheck());
  const stored = await waitForStorage(ext.sw, data => data.updateInfo && data.updateInfo.latestVersion === '99.1.0');
  expect(stored.updateInfo.latestVersion).toBe('99.1.0');
  expect(stored.updateInfo.isNewer).toBe(true);
  expect(stored.updateInfo.releaseUrl).toBe('https://github.com/sploofer1/SkyMod/releases');
  await expect.poll(async () => ext.sw.evaluate(() => chrome.action.getBadgeText({}))).toBe('↑');

  await seedStorage(ext.sw, { dismissedVersion: '99.1.0' });
  await expect.poll(async () => ext.sw.evaluate(() => chrome.action.getBadgeText({}))).toBe('');

  await ext.sw.evaluate(() => {
    fetch = async (url) => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v0.0.1',
        html_url: 'https://github.com/sploofer1/SkyMod/releases/tag/v0.0.1',
      }),
    });
  });
  await ext.sw.evaluate(() => chrome.storage.local.set({ updateInfo: { latestVersion: '0.0.1', releaseUrl: 'https://github.com/sploofer1/SkyMod/releases/tag/v0.0.1', checkedAt: 0, isNewer: true }, dismissedVersion: '' }));
  await ext.sw.evaluate(() => updateCheck());
  await expect.poll(async () => {
    const data = await ext.sw.evaluate(() => chrome.storage.local.get(['updateInfo']));
    return data.updateInfo && data.updateInfo.isNewer;
  }).toBe(false);
  await expect.poll(async () => ext.sw.evaluate(() => chrome.action.getBadgeText({}))).toBe('');

  await ext.sw.evaluate(() => { if (self.__origFetch) fetch = self.__origFetch; });
});

test('telegram send without bot token returns an error', async () => {
  const page = await openExtensionPage(ext.context, ext.id, 'popup/popup.html');
  const response = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'skymod-tg-send', text: 'привет' }));
  expect(response).toEqual({ ok: false, error: 'бот не привязан' });
  await page.close();
});

test('telegram tick sends due lesson via mocked fetch and records tgSentLog', async () => {
  const date = localDateKey();
  const now = new Date();
  const startMin = now.getHours() * 60 + now.getMinutes() + 10;
  await ext.sw.evaluate(async ({ date, startMin }) => {
    self.__tgCalls = [];
    self.__origFetch = self.__origFetch || fetch;
    fetch = async (url, init) => {
      self.__tgCalls.push({ url: String(url), body: JSON.parse(init.body) });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };
    return chrome.storage.local.set({
      tgEnabled: true,
      tgBotToken: '123:abc',
      tgChatId: '42',
      tgLeadMinutes: 15,
      tgNotifyLessons: true,
      tgNotifyTests: true,
      tgNotifyCustom: true,
      siteWeekLessons: {
        [date]: [{ id: 'lesson-1', title: 'Тест занятия', kind: 'Занятие', type: 'lesson', startMin, endMin: startMin + 45 }],
      },
    });
  }, { date, startMin });

  const stored = await waitForStorage(ext.sw, data => data.tgSentLog && Object.keys(data.tgSentLog).some(k => k.startsWith(`${date}|lesson-1|15`)));
  expect(Object.keys(stored.tgSentLog).some(k => k.startsWith(`${date}|lesson-1|15`))).toBe(true);

  const calls = await ext.sw.evaluate(() => self.__tgCalls);
  expect(calls.length).toBeGreaterThanOrEqual(1);
  expect(calls[0].url).toBe('https://api.telegram.org/bot123:abc/sendMessage');
  expect(calls[0].body.chat_id).toBe('42');
  expect(calls[0].body.text).toContain('Тест занятия');
  expect(calls[0].body.text).toContain('Занятие');

  await ext.sw.evaluate(() => { fetch = self.__origFetch; });
});
