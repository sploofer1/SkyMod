import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript, evalIn } from './helpers/load-script.mjs';

const ctx = loadScript('part-runtime.js');
const call = (name, ...args) => evalIn(ctx, `${name}(...${JSON.stringify(args)})`);

test('part owns settings only when enabled with non-empty CSS', () => {
  assert.equal(call('skymodPartOwnsSettings', { 'now-line': { enabled: true, css: 'a{}' } }, 'now-line'), true);
  assert.equal(call('skymodPartOwnsSettings', { 'now-line': { enabled: false, css: 'a{}' } }, 'now-line'), false);
  assert.equal(call('skymodPartOwnsSettings', { 'now-line': { enabled: true, css: '   ' } }, 'now-line'), false);
  assert.equal(call('skymodPartOwnsSettings', null, 'now-line'), false);
  assert.equal(call('skymodPartOwnsSettings', { 'now-line': { enabled: true, css: 'a{}' } }, 'missing'), false);
});

test('splitTopLevel respects commas inside functions, brackets and quotes', () => {
  assert.deepEqual(
    JSON.parse(JSON.stringify(call('splitTopLevel', 'a, b(c, d), "e,f", [g,h]', ','))),
    ['a', ' b(c, d)', ' "e,f"', ' [g,h]'],
  );
  assert.deepEqual(JSON.parse(JSON.stringify(call('splitTopLevel', 'a;b:(c;d)', ';'))), ['a', 'b:(c;d)']);
});

test('mapCardSelector maps card selectors to custom block selectors', () => {
  const cases = [
    ['[data-test="student schedule slot"] .titles .subject', '.skymod-custom-block .t'],
    ['[data-test="student schedule slot"] .titles .time', '.skymod-custom-block .m'],
    ['.card .titles .subject', '.skymod-custom-block .t'],
    ['.slot-box', '.skymod-custom-block'],
    ['[data-test="student schedule slot"]', '.skymod-custom-block'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(call('mapCardSelector', input), expected, input);
  }
  assert.equal(call('mapCardSelector', '.subject'), '');
  assert.equal(call('mapCardSelector', '.card .type-icon'), '');
  assert.equal(call('mapCardSelector', '[data-test="student schedule slot"] .open'), '');
});

test('behavior escaping and template rendering escape values and keep missing empty', () => {
  assert.equal(call('behaviorEscape', `<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  const html = call('behaviorRenderTemplate', '<b>{{ title }}</b> {{ missing }}', { title: '<img onerror=x>' });
  assert.equal(html, '<b>&lt;img onerror=x&gt;</b> ');
});

test('behaviorCleanValue rejects unsafe and non-string values, truncates long strings', () => {
  assert.equal(call('behaviorCleanValue', 42), '42');
  assert.equal(call('behaviorCleanValue', NaN), null);
  assert.equal(call('behaviorCleanValue', 'safe-value'), 'safe-value');
  for (const bad of ['a;b', 'a{b}', 'x<y', 'url(x)', 'expression(1)', '@import x']) {
    assert.equal(call('behaviorCleanValue', bad), null, bad);
  }
  assert.equal(call('behaviorCleanValue', 'x'.repeat(200)).length, 120);
});

test('behaviorCleanState filters reserved data keys and normalizes groups', () => {
  const cleaned = JSON.parse(JSON.stringify(call('behaviorCleanState', {
    classes: ['ok', 'BAD', 'ok-2', 5],
    vars: { accent: '#fff', 'bad name': 'x', color: 'red;' },
    data: { blockId: 'reserved', part: 'reserved', safe: 7, bad: '<x>' },
    text: { title: 'hello', 'bad slot': 'x', long: 12 },
  })));
  assert.deepEqual(cleaned, {
    classes: ['ok', 'ok-2'],
    vars: { accent: '#fff' },
    data: { safe: '7' },
    text: { title: 'hello' },
  });
  assert.equal(call('behaviorCleanState', null), null);
  assert.equal(call('behaviorCleanState', 'x'), null);
});

test('custom block base CSS defines core block classes', () => {
  const css = call('skymodCustomBlockBaseCss');
  assert.match(css, /\.skymod-custom-block\b/);
  assert.match(css, /\.skymod-custom-block \.t\b/);
  assert.match(css, /\.skymod-custom-block \.m\b/);
  assert.match(css, /var\(--skymod-cb-color\)/);
});
