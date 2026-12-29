import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readJson, repoRoot } from './helpers/load-script.mjs';

const manifest = readJson('manifest.json');
const pkg = readJson('package.json');

test('manifest is MV3 with expected extension entrypoints', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'SkyMod');
  assert.equal(manifest.action.default_popup, 'popup/popup.html');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.deepEqual(manifest.sandbox.pages, ['popup/sandbox.html', 'popup/behavior-sandbox.html']);
  assert.equal(manifest.permissions.includes('storage'), true);
  assert.equal(manifest.permissions.includes('declarativeNetRequest'), true);
  assert.equal(manifest.host_permissions.includes('https://avatar.skyeng.ru/*'), true);
});

test('manifest icon paths exist as PNGs with sizes declared in manifest', () => {
  const sizes = ['16', '32', '48', '128'];
  assert.ok(manifest.icons, 'manifest.icons missing');
  assert.ok(manifest.action.default_icon, 'action.default_icon missing');
  for (const size of sizes) {
    assert.equal(manifest.icons[size], `icons/icon-${size}.png`);
    assert.equal(manifest.action.default_icon[size], `icons/icon-${size}.png`);
    const file = path.join(repoRoot, manifest.icons[size]);
    assert.ok(fs.existsSync(file), file);
    const buf = fs.readFileSync(file);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(buf.readUInt32BE(16), Number(size));
    assert.equal(buf.readUInt32BE(20), Number(size));
  }
});

test('content script order keeps shared modules before entrypoints', () => {
  const main = manifest.content_scripts.find(c => c.js.includes('content.js'));
  assert.deepEqual(main.js, ['schedule-core.js', 'part-runtime.js', 'content.js']);
  assert.equal(main.run_at, 'document_start');
  const mathTask = manifest.content_scripts.find(c => c.js.includes('math/task-page.js'));
  assert.ok(mathTask.css.includes('math/style.css'));
  const mainWorld = manifest.content_scripts.find(c => c.world === 'MAIN');
  assert.deepEqual(mainWorld.js, ['diag-hook.js', 'antilock.js']);
});

test('each content script file exists', () => {
  for (const cs of manifest.content_scripts) {
    for (const f of [...(cs.js || []), ...(cs.css || [])]) {
      assert.ok(fs.existsSync(path.join(repoRoot, f)), f);
    }
  }
});

test('tracker rules block GA and GTM and have unique ids', () => {
  const rules = readJson('rules/trackers.json');
  const ids = rules.map(r => r.id);
  assert.equal(new Set(ids).size, ids.length);
  const filters = rules.map(r => r.condition.urlFilter).join('\n');
  assert.match(filters, /googletagmanager\.com/);
  assert.match(filters, /google-analytics\.com/);
  for (const r of rules) {
    assert.equal(r.action.type, 'block');
    assert.ok(Array.isArray(r.condition.resourceTypes) && r.condition.resourceTypes.length);
  }
  assert.equal(manifest.declarative_net_request.rule_resources[0].path, 'rules/trackers.json');
});

test('test tooling is dev-only and repo has test scripts', () => {
  assert.equal(pkg.dependencies, undefined);
  assert.ok(pkg.devDependencies['@playwright/test']);
  assert.equal(pkg.scripts.test, 'npm run test:unit && npm run test:e2e');
  assert.equal(pkg.scripts['test:unit'], 'node --test tests/unit/*.test.mjs');
});
