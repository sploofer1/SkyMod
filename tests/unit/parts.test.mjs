import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript, evalIn } from './helpers/load-script.mjs';

const ctx = loadScript('popup/parts.js');
const get = (expr) => JSON.parse(JSON.stringify(evalIn(ctx, expr)));
const call = (name, ...args) => evalIn(ctx, `${name}(...${JSON.stringify(args)})`);

test('parts registry has unique ids and expected core parts', () => {
  const parts = get('SKYMOD_PARTS');
  const ids = parts.map(p => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, ['now-line', 'schedule-card', 'custom-block', 'schedule-popup']);
  for (const p of parts) {
    assert.ok(p.name, p.id);
    assert.ok(Array.isArray(p.aliases) && p.aliases.length, p.id);
    assert.ok(Array.isArray(p.elements) && p.elements.length, p.id);
    assert.ok(Array.isArray(p.settings), p.id);
    assert.ok(Array.isArray(p.notes), p.id);
  }
});

test('part CSS settings are covered by setting labels', () => {
  const parts = get('SKYMOD_PARTS');
  const labels = get('SKYMOD_SETTING_LABELS');
  for (const key of ['cardColor', 'nowLineColor', 'lessonPopupCustomize', 'lessonPopupBackdropBlur']) {
    assert.ok(labels[key], `no label for ${key}`);
  }
  for (const p of parts) {
    for (const key of p.settings) {
      if (key.startsWith('lessonPopupPanel')) continue;
      assert.ok(labels[key], `no label for ${key}`);
    }
  }
});

test('part prompt includes part data, selectors, rules and request placeholder', () => {
  const parts = get('SKYMOD_PARTS');
  const card = parts.find(p => p.id === 'schedule-card');
  const prompt = call('skymodBuildPartPrompt', card);
  assert.match(prompt, /SkyMod/);
  assert.match(prompt, new RegExp(card.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.ok(prompt.includes(card.elements[0].selector));
  assert.ok(prompt.includes(card.aliases[0]));
  assert.match(prompt, /<!\[\[|Вот что я хочу:/);
});

test('generic and site-bg prompts are non-empty and mention constraints', () => {
  const generic = call('skymodBuildGenericPartPrompt');
  const siteBg = evalIn(ctx, 'SKYMOD_SITE_BG_PROMPT');
  assert.match(generic, /SkyMod/);
  assert.match(generic, /селектор/i);
  assert.match(siteBg, /canvas|Canvas/);
  assert.match(siteBg, /requestAnimationFrame/);
});
