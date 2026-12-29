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
