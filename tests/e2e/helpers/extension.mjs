import { chromium } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '../../..');
const chromiumPath = '/usr/bin/chromium';

export async function launchExtension() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skymod-e2e-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: chromiumPath,
    headless: process.env.SKYMOD_E2E_HEADED !== '1',
    args: [
      `--disable-extensions-except=${repoRoot}`,
      `--load-extension=${repoRoot}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--disable-background-networking',
    ],
    viewport: { width: 500, height: 700 },
  });

  await context.route('https://fonts.googleapis.com/**', route => route.abort());
  await context.route('https://fonts.gstatic.com/**', route => route.abort());

  let sw = null;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && !sw) {
    for (const worker of context.serviceWorkers()) {
      try {
        const name = await worker.evaluate(() => chrome.runtime.getManifest().name);
        if (name === 'SkyMod') { sw = worker; break; }
      } catch {}
    }
    if (!sw) await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!sw) {
    throw new Error('SkyMod service worker did not start: ' + context.serviceWorkers().map(w => w.url()).join(', '));
  }
  const id = new URL(sw.url()).host;

  return {
    context,
    sw,
    id,
    userDataDir,
    async close() {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    },
  };
}

export async function resetStorage(sw) {
  await sw.evaluate(async () => {
    await chrome.storage.local.clear();
  });
}

export async function openPopup(context, id, query = '') {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/popup/popup.html${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#tabs .tab-btn');
  return page;
}

export async function seedStorage(sw, data) {
  await sw.evaluate(async (payload) => {
    await chrome.storage.local.set(payload);
  }, data);
}

export async function openExtensionPage(context, id, path) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/${path}`, { waitUntil: 'domcontentloaded' });
  return page;
}

export async function mockSkyengPage(page, path, html) {
  await page.route('https://avatar.skyeng.ru/**', async route => {
    const req = route.request();
    if (req.resourceType() === 'document') {
      await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    } else {
      await route.abort();
    }
  });
  await page.goto(`https://avatar.skyeng.ru${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('load').catch(() => {});
}

export async function storageSnapshot(sw) {
  return sw.evaluate(async () => chrome.storage.local.get(null));
}

export async function waitForStorage(sw, predicate, timeout = 5000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await sw.evaluate(async () => chrome.storage.local.get(null));
    if (predicate(last)) return last;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return last;
}

export function localDateKey(date = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function schedulePageHtml({ date, aria = 'Занятие 10:00-11:00 Математика', body = '' } = {}) {
  const day = date || localDateKey();
  const esc = str => String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  return `<!doctype html><html><head><title>Расписание</title></head><body>
  <div class="topbar">Skyeng</div>
  <div class="page-scroll"><div class="dashboard-shell">
    <div class="day-col" data-test-date="${day}">
      <div class="slot-box" style="top:150px;height:150px">
        <div class="card" data-test="student schedule slot" data-test-subject="math" data-test-slot-id="slot-1" data-test-activity-type="lesson" data-test-card-state="open">
          <div class="titles"><span class="subject">Математика</span></div>
          <span class="time">10:00–11:00</span>
          <div data-test="student schedule slot open" aria-label="${esc(aria)}"></div>
        </div>
      </div>
      <div class="now-marker" data-test="student schedule now marker"></div>
      <div class="now-label">Сейчас 10:30</div>
    </div>
    <a id="ext-link" href="https://example.com/page">external</a>
    <a id="int-link" href="https://avatar.skyeng.ru/student">internal</a>
    ${body}
  </div></div>
  </body></html>`;
}

export function simplePageHtml(title = 'Skyeng') {
  return `<!doctype html><html><head><title>${title}</title></head><body><div class="page-scroll"><div class="topbar">${title}</div></div></body></html>`;
}
