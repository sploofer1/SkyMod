import { test, expect } from '@playwright/test';
import {
  launchExtension, resetStorage, seedStorage, openExtensionPage, waitForStorage, storageSnapshot,
  mockSkyengPage, simplePageHtml,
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

const TEST_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TASK_1 = '11111111-1111-1111-1111-111111111111';
const TASK_2 = '22222222-2222-2222-2222-222222222222';
const TASK_3 = '33333333-3333-3333-3333-333333333333';

test('list page collects task links and observes dynamically added ones', async () => {
  const html = `<!doctype html><html><body>
    <div class="list">
      <a href="/code/task/${TASK_1}">Задание 1</a>
      <a href="https://avatar.skyeng.ru/code/task/${TASK_2}">Задание 2</a>
    </div>
  </body></html>`;
  const page = await ext.context.newPage();
  await mockSkyengPage(page, `/student/test-preparation/${TEST_ID}`, html);
  const stored = await waitForStorage(ext.sw, data => data.skyengTaskList && data.skyengTaskList.testId === TEST_ID);
  expect(stored.skyengTaskList.taskIds).toEqual([TASK_1, TASK_2]);
  expect(typeof stored.skyengTaskList.savedAt).toBe('number');

  await page.evaluate(taskId => {
    const a = document.createElement('a');
    a.href = `/code/task/${taskId}`;
    a.textContent = 'Задание 3';
    document.querySelector('.list').appendChild(a);
  }, TASK_3);
  const updated = await waitForStorage(ext.sw, data => data.skyengTaskList && data.skyengTaskList.taskIds.length === 3, 3000);
  expect(updated.skyengTaskList.taskIds).toEqual([TASK_1, TASK_2, TASK_3]);
  await page.close();
});

test('task page shows next-task button with saved list, applies color and navigates', async () => {
  await seedStorage(ext.sw, {
    skyengTaskList: { testId: TEST_ID, taskIds: [TASK_1, TASK_2], savedAt: Date.now() },
    mathButtonEnabled: true,
    mathBtnColor: '#00ff00',
  });
  const back = encodeURIComponent(`/student/test-preparation/${TEST_ID}`);
  const page = await ext.context.newPage();
  await mockSkyengPage(page, `/code/task/${TASK_1}?backButtonUrl=${back}`, simplePageHtml('Задание'));
  await page.waitForSelector('#skyeng-next-task-btn');
  const btn = page.locator('#skyeng-next-task-btn');
  await expect(btn).toHaveText('Следующее задание (2/2) →');
  await expect(btn).toBeEnabled();

  const stored = await waitForStorage(ext.sw, data => true);
  expect(stored).toBeTruthy();
  const styleText = await page.evaluate(() => document.getElementById('skyplus-theme')?.textContent || '');
  expect(styleText).toContain('#skyeng-next-task-btn:not(:disabled) { background: #00ff00 !important; }');

  await Promise.all([
    page.waitForURL(`**/code/task/${TASK_2}?nonext=1&backButtonUrl=${back}`),
    btn.click(),
  ]);
  await expect(page.locator('#skyeng-next-task-btn')).toHaveText('Это было последнее задание ✓');
  await page.close();
});

test('task page hides the next-task button when mathButtonEnabled is false', async () => {
  await seedStorage(ext.sw, {
    skyengTaskList: { testId: TEST_ID, taskIds: [TASK_1, TASK_2], savedAt: Date.now() },
    mathButtonEnabled: false,
  });
  const page = await ext.context.newPage();
  await mockSkyengPage(page, `/code/task/${TASK_1}`, simplePageHtml('Задание'));
  await page.waitForSelector('#skyplus-theme', { state: 'attached' });
  const styleText = await page.evaluate(() => document.getElementById('skyplus-theme').textContent);
  expect(styleText).toContain('#skyeng-next-task-btn { display: none !important; }');
  await page.close();
});

test('backup page exports settings to JSON and imports selected categories', async () => {
  await seedStorage(ext.sw, { popupSize: 'compact', primaryColor: '#123456', mathButtonEnabled: true });
  const page = await openExtensionPage(ext.context, ext.id, 'popup/backup.html');

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-btn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('skymod-settings.json');
  const fs = await import('node:fs/promises');
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  expect(exported.skymodExport).toBe('all-settings');
  expect(exported.settings.popupSize).toBe('compact');
  expect(exported.settings.primaryColor).toBe('#123456');
  await expect(page.locator('#status')).toHaveText('Файл скачан.');

  const importPayload = {
    skymodExport: 'all-settings',
    version: 1,
    settings: { popupSize: 'xl', primaryColor: '#abcdef', mathButtonEnabled: false },
  };
  await page.locator('#import-input').setInputFiles({
    name: 'skymod-settings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(importPayload)),
  });
  await expect(page.locator('#confirm-row')).toBeVisible();
  const rows = page.locator('#category-list .modal-row');
  expect(await rows.count()).toBeGreaterThan(0);
  await page.locator('#confirm-btn').click();
  const stored = await waitForStorage(ext.sw, data => data.popupSize === 'xl');
  expect(stored.popupSize).toBe('xl');
  expect(stored.primaryColor).toBe('#abcdef');
  expect(stored.mathButtonEnabled).toBe(false);
  await expect(page.locator('#status')).toContainText('Готово: импортировано');
  await page.close();
});

test('docs page renders parts and prompts and copies prompts to clipboard', async () => {
  await ext.context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await openExtensionPage(ext.context, ext.id, 'popup/docs.html');
  await page.waitForSelector('#parts-list .part-card');
  const cardCount = await page.locator('#parts-list .part-card').count();
  expect(cardCount).toBeGreaterThanOrEqual(4);
  const laserCard = page.locator('#parts-list .part-card', { hasText: 'Полоска «сейчас»' });
  await expect(laserCard).toBeVisible();
  await expect(laserCard).toContainText('student schedule now marker');

  const promptText = await page.locator('#ai-prompt-block').textContent();
  expect(promptText).not.toContain('{{SKYMOD_PARTS_LIST}}');
  expect(promptText).toContain('Полоска «сейчас»');

  await laserCard.locator('.copy-btn').first().click();
  await expect(laserCard.locator('.copy-btn').first()).toHaveText('Скопировано');
  const copiedPart = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  if (copiedPart) expect(copiedPart).toContain('Полоска «сейчас»');

  await page.locator('#copy-site-bg-prompt').click();
  await expect(page.locator('#copy-site-bg-prompt')).toHaveText('Скопировано');
  await expect(page.locator('#site-bg-prompt-preview code')).not.toBeEmpty();

  await page.locator('#copy-prompt-btn').click();
  await expect(page.locator('#copy-prompt-btn')).toHaveText('Скопировано ✓');
  await page.close();
});

test('task page returns to test list from the last task and disables button for missing or foreign lists', async () => {
  const back = encodeURIComponent(`/student/test-preparation/${TEST_ID}`);
  await seedStorage(ext.sw, {
    skyengTaskList: { testId: TEST_ID, taskIds: [TASK_1, TASK_2], savedAt: Date.now() },
    mathButtonEnabled: true,
  });
  const page = await ext.context.newPage();
  await mockSkyengPage(page, `/code/task/${TASK_2}?backButtonUrl=${back}`, simplePageHtml('Задание'));
  await page.waitForSelector('#skyeng-next-task-btn');
  const last = page.locator('#skyeng-next-task-btn');
  await expect(last).toHaveText('Это было последнее задание ✓');
  await expect(last).toBeEnabled();
  await Promise.all([
    page.waitForURL(`**/student/test-preparation/${TEST_ID}`),
    last.click(),
  ]);
  await page.close();

  await ext.sw.evaluate(async () => {
    await chrome.storage.local.remove('skyengTaskList');
  });
  const missing = await ext.context.newPage();
  await mockSkyengPage(missing, `/code/task/${TASK_1}?backButtonUrl=${back}`, simplePageHtml('Задание'));
  await missing.waitForSelector('#skyeng-next-task-btn');
  await expect(missing.locator('#skyeng-next-task-btn')).toHaveText('Список заданий не найден');
  await expect(missing.locator('#skyeng-next-task-btn')).toBeDisabled();
  await expect(missing.locator('#skyeng-next-task-btn')).toHaveAttribute('title', 'Откройте страницу со списком заданий этой темы хотя бы раз, затем вернитесь на страницу задания.');
  await missing.close();

  await seedStorage(ext.sw, {
    skyengTaskList: { testId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', taskIds: [TASK_1, TASK_2], savedAt: Date.now() },
  });
  const foreign = await ext.context.newPage();
  await mockSkyengPage(foreign, `/code/task/${TASK_1}?backButtonUrl=${back}`, simplePageHtml('Задание'));
  await foreign.waitForSelector('#skyeng-next-task-btn');
  await expect(foreign.locator('#skyeng-next-task-btn')).toHaveText('Список заданий не найден');
  await expect(foreign.locator('#skyeng-next-task-btn')).toBeDisabled();
  await foreign.close();

  await seedStorage(ext.sw, {
    skyengTaskList: { testId: TEST_ID, taskIds: [TASK_2], savedAt: Date.now() },
  });
  const unknown = await ext.context.newPage();
  await mockSkyengPage(unknown, `/code/task/${TASK_1}?backButtonUrl=${back}`, simplePageHtml('Задание'));
  await unknown.waitForSelector('#skyeng-next-task-btn');
  await expect(unknown.locator('#skyeng-next-task-btn')).toHaveText('Задание не найдено в списке');
  await expect(unknown.locator('#skyeng-next-task-btn')).toBeDisabled();
  await unknown.close();
});

test('Alt+N opens the next task while keeping backButtonUrl', async () => {
  const back = encodeURIComponent(`/student/test-preparation/${TEST_ID}`);
  await seedStorage(ext.sw, {
    skyengTaskList: { testId: TEST_ID, taskIds: [TASK_1, TASK_2], savedAt: Date.now() },
    mathButtonEnabled: true,
  });
  const page = await ext.context.newPage();
  await mockSkyengPage(page, `/code/task/${TASK_1}?backButtonUrl=${back}`, simplePageHtml('Задание'));
  await page.waitForSelector('#skyeng-next-task-btn');
  await expect(page.locator('#skyeng-next-task-btn')).toHaveText('Следующее задание (2/2) →');
  await page.keyboard.press('Alt+n');
  await page.waitForURL(url => url.pathname === `/code/task/${TASK_2}`, { waitUntil: 'domcontentloaded' });
  expect(new URL(page.url()).search).toBe(`?nonext=1&backButtonUrl=${back}`);
  await expect(page.locator('#skyeng-next-task-btn')).toHaveText('Это было последнее задание ✓');
  await page.close();
});

test('backup page rejects malformed files, imports only checked categories and cancels cleanly', async () => {
  await seedStorage(ext.sw, { popupSize: 'compact', mathButtonEnabled: true });
  const page = await openExtensionPage(ext.context, ext.id, 'popup/backup.html');
  const input = page.locator('#import-input');

  await input.setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{broken'),
  });
  await expect(page.locator('#status')).toContainText('Не удалось прочитать файл');
  await expect(page.locator('#status')).toHaveClass(/err/);
  await expect(page.locator('#confirm-row')).toBeHidden();
  await expect(page.locator('#category-list .modal-row')).toHaveCount(0);

  const payload = {
    skymodExport: 'all-settings',
    version: 1,
    settings: { popupSize: 'xl', mathButtonEnabled: false },
  };
  await input.setInputFiles({
    name: 'skymod-settings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(payload)),
  });
  await expect(page.locator('#confirm-row')).toBeVisible();
  expect(await page.locator('#category-list .modal-row').count()).toBeGreaterThan(1);
  await page.evaluate(() => {
    document.querySelectorAll('#category-list input[type="checkbox"]').forEach(cb => {
      cb.checked = cb.dataset.cat === 'popup';
    });
  });
  await page.locator('#confirm-btn').click();
  const stored = await waitForStorage(ext.sw, data => data.popupSize === 'xl');
  expect(stored.popupSize).toBe('xl');
  expect(stored.mathButtonEnabled).toBe(true);
  await expect(page.locator('#status')).toContainText('импортировано 1 параметров');
  await expect(page.locator('#confirm-row')).toBeHidden();

  await input.setInputFiles({
    name: 'skymod-settings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      skymodExport: 'all-settings',
      version: 1,
      settings: { popupSize: 'compact', mathButtonEnabled: false },
    })),
  });
  await expect(page.locator('#confirm-row')).toBeVisible();
  await page.locator('#cancel-btn').click();
  await expect(page.locator('#confirm-row')).toBeHidden();
  await expect(page.locator('#category-list .modal-row')).toHaveCount(0);
  await expect(page.locator('#status')).toHaveText('');
  const snapshot = await storageSnapshot(ext.sw);
  expect(snapshot.popupSize).toBe('xl');
  expect(snapshot.mathButtonEnabled).toBe(true);
  await page.close();
});

test('docs copies behavior and generic prompts from their buttons', async () => {
  await ext.context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await openExtensionPage(ext.context, ext.id, 'popup/docs.html');
  await page.waitForSelector('#parts-list .part-card');
  const behaviorButtons = page.locator('#parts-list .copy-behavior-btn');
  await expect(behaviorButtons).toHaveCount(2);

  const card = page.locator('#parts-list .part-card', { hasText: 'Карточка занятия в расписании' });
  const behaviorBtn = card.locator('.copy-behavior-btn');
  await behaviorBtn.click();
  await expect(behaviorBtn).toHaveText('Скопировано');
  const behaviorClipboard = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  if (behaviorClipboard) {
    expect(behaviorClipboard).toContain('api.onCards');
    expect(behaviorClipboard).toContain('[data-test="student schedule slot"]');
  }

  const genericBtn = page.locator('#copy-generic-part-prompt');
  await genericBtn.click();
  await expect(genericBtn).toHaveText('Скопировано');
  const genericClipboard = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  if (genericClipboard) {
    expect(genericClipboard).toContain('outerHTML');
    expect(genericClipboard).toContain('DevTools');
  }
  await page.close();
});
