import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript, evalIn } from './helpers/load-script.mjs';

const ctx = loadScript('popup/settings-io.js');
const get = (expr) => evalIn(ctx, expr);

test('settings categories have unique keys and cover builder groups', () => {
  const categories = JSON.parse(JSON.stringify(get('SETTINGS_CATEGORIES')));
  const groups = JSON.parse(JSON.stringify(get('SKYMOD_KEY_GROUPS')));
  const keys = categories.flatMap(c => c.keys);
  assert.equal(new Set(keys).size, keys.length, 'duplicate keys');
  for (const k of groups.builder) assert.ok(keys.includes(k), `missing builder key ${k}`);
  for (const k of groups.siteBuilder) assert.ok(keys.includes(k), `missing site builder key ${k}`);
});

test('telegram export excludes secrets', () => {
  const keys = JSON.parse(JSON.stringify(get('SETTINGS_CATEGORIES'))).flatMap(c => c.keys);
  assert.ok(keys.includes('tgEnabled'));
  assert.ok(keys.includes('tgNotifyLessons'));
  assert.equal(keys.includes('tgBotToken'), false);
  assert.equal(keys.includes('tgChatId'), false);
});

test('export requests all category keys and builds a file from stored settings only', async () => {
  const requested = [];
  const clicks = [];
  const blobs = [];
  let revoked = false;
  ctx.chrome = {
    storage: {
      local: {
        get: async (keys) => {
          requested.push(keys);
          const all = JSON.parse(JSON.stringify(get('SETTINGS_CATEGORIES'))).flatMap(c => c.keys);
          const out = {};
          for (const k of keys) out[k] = all.indexOf(k) === 0 ? 'value-0' : all.indexOf(k);
          return out;
        },
      },
    },
  };
  ctx.__blobs = blobs;
  ctx.Blob = class FakeBlob {
    constructor(parts, opts) { this.parts = parts; this.opts = opts; blobs.push(this); }
  };
  ctx.URL = { createObjectURL: () => 'blob:test', revokeObjectURL: () => { revoked = true; } };
  ctx.setTimeout = (fn) => { fn(); return 1; };
  ctx.document = {
    createElement: () => ({
      click() { clicks.push(this._download); },
      set href(v) { this._href = v; },
      set download(v) { this._download = v; },
    }),
  };

  await evalIn(ctx, 'skymodExportAllToFile()');

  assert.equal(requested.length, 1);
  const requestedKeys = JSON.parse(JSON.stringify(requested[0]));
  const expectedKeys = JSON.parse(JSON.stringify(get('SETTINGS_CATEGORIES'))).flatMap(c => c.keys);
  assert.deepEqual(requestedKeys, expectedKeys);
  assert.equal(blobs.length, 1);
  const payload = JSON.parse(blobs[0].parts.join(''));
  assert.equal(payload.skymodExport, 'all-settings');
  assert.equal(payload.version, 1);
  assert.equal(payload.settings.tgBotToken, undefined);
  assert.equal(payload.settings.primaryColor, 'value-0');
  assert.equal(blobs[0].opts.type, 'application/json');
  assert.deepEqual(clicks, ['skymod-settings.json']);
  assert.equal(revoked, true);
});
