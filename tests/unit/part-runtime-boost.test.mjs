import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript, evalIn } from './helpers/load-script.mjs';

const ctx = loadScript('part-runtime.js');
const call = (name, ...args) => evalIn(ctx, `${name}(...${JSON.stringify(args)})`);

const cssRule = { STYLE_RULE: 1, MEDIA_RULE: 4, SUPPORTS_RULE: 12 };
const CUSTOM = '.skymod-custom-block';

function installSheet(rules, invalid = []) {
  ctx.CSSRule = cssRule;
  ctx.CSSStyleSheet = class FakeSheet {
    replaceSync(css) {
      if (invalid.includes(css)) throw new Error('bad css');
      this.cssRules = rules;
    }
  };
}

test('boostSelectorList prefixes root and regular selectors and ignores empty items', () => {
  assert.equal(call('boostSelectorList', 'html'), 'html:not(#skymod-boost)');
  assert.equal(call('boostSelectorList', ':root .card'), 'html:not(#skymod-boost) .card');
  assert.equal(
    call('boostSelectorList', '.a, .b:is(.c, .d), , html body, html5'),
    'html:not(#skymod-boost) .a, html:not(#skymod-boost) .b:is(.c, .d), html:not(#skymod-boost) body, html:not(#skymod-boost) html5',
  );
});

test('importantDeclarations appends important, preserves existing ones and ignores semicolons in strings', () => {
  assert.equal(
    call('importantDeclarations', 'color: red; background: url("a;b"); opacity: .5 !IMPORTANT; ;'),
    'color: red !important; background: url("a;b") !important; opacity: .5 !IMPORTANT',
  );
  assert.equal(call('importantDeclarations', '   '), '');
});

test('boostPartCss boosts style rules, wraps media rules and keeps keyframes intact', () => {
  const rules = [
    {
      type: cssRule.STYLE_RULE,
      selectorText: 'html, :root .x, .a:is(.b, .c)',
      style: { cssText: 'color: red; background: url("a;b")' },
    },
    {
      type: cssRule.MEDIA_RULE,
      cssText: '@media (max-width: 600px) { .x { opacity: .5 !important } }',
      cssRules: [{ type: cssRule.STYLE_RULE, selectorText: '.x', style: { cssText: 'opacity: .5 !important' } }],
    },
    {
      type: 7,
      cssText: '@keyframes spin { from { opacity: 0 } to { opacity: 1 } }',
    },
  ];
  installSheet(rules);
  const out = evalIn(ctx, 'boostPartCss("source")');
  assert.equal(
    out,
    'html:not(#skymod-boost), html:not(#skymod-boost) .x, html:not(#skymod-boost) .a:is(.b, .c) { color: red !important; background: url("a;b") !important; }\n' +
      '@media (max-width: 600px) {\nhtml:not(#skymod-boost) .x { opacity: .5 !important; }\n}\n' +
      '@keyframes spin { from { opacity: 0 } to { opacity: 1 } }\n',
  );
});

test('boostPartCss skips CSS marked skymod:raw and falls back on parser errors', () => {
  installSheet([], ['broken']);
  const warnings = [];
  ctx.console = { ...console, warn: (...args) => warnings.push(args.join(' ')) };
  const raw = '/* SKYMOD:RAW */ .x { color: red; }';
  assert.equal(call('boostPartCss', raw), raw);
  assert.equal(call('boostPartCss', 'broken'), 'broken');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /bad css/);
});

test('mapCardSelector maps nested selectors and rejects unmapped card internals', () => {
  assert.equal(call('mapCardSelector', '.slot-box .titles .subject'), `${CUSTOM} .t`);
  assert.equal(call('mapCardSelector', '.slot-box .titles .time'), `${CUSTOM} .m`);
  assert.equal(call('mapCardSelector', 'app-schedule-slot-card > .card'), CUSTOM);
  assert.equal(call('mapCardSelector', '[data-test="student schedule slot"] > .card .titles .subject'), `${CUSTOM} .t`);
  for (const bad of ['.card.-past .titles .subject', '.card.-on-track', '.card .type-icon', '.card .head', '.card .open', '[data-test="student schedule slot"] .open', '.day-col.-past']) {
    assert.equal(call('mapCardSelector', bad), '', bad);
  }
});

test('mapCardCssForCustomBlocks mirrors mapped rules, skips unmapped ones and wraps media', () => {
  installSheet([
    {
      type: cssRule.STYLE_RULE,
      selectorText: '[data-test="student schedule slot"], .card .titles .subject, .card.-past .titles .subject',
      style: { cssText: 'border-radius: 12px;' },
    },
    {
      type: cssRule.STYLE_RULE,
      selectorText: '.card .type-icon, .slot-box .open',
      style: { cssText: 'display: none;' },
    },
    {
      type: cssRule.MEDIA_RULE,
      cssText: '@media (prefers-reduced-motion: reduce) { .card { transition: none; } }',
      cssRules: [{ type: cssRule.STYLE_RULE, selectorText: '.card', style: { cssText: 'transition: none;' } }],
    },
    {
      type: cssRule.MEDIA_RULE,
      cssText: '@media print { .card .open { display: none; } }',
      cssRules: [{ type: cssRule.STYLE_RULE, selectorText: '.card .open', style: { cssText: 'display: none;' } }],
    },
    {
      type: cssRule.STYLE_RULE,
      selectorText: '.card',
      cssText: '.card { color: red; }',
      style: { cssText: 'color: red;' },
      cssRules: [{ type: cssRule.STYLE_RULE }],
    },
  ]);
  const out = evalIn(ctx, 'mapCardCssForCustomBlocks("source")');
  assert.equal(
    out,
    `${CUSTOM}, ${CUSTOM} .t { border-radius: 12px; }\n` +
      `@media (prefers-reduced-motion: reduce) {\n${CUSTOM} { transition: none; }\n}\n`,
  );
  ctx.CSSStyleSheet = class BrokenSheet { replaceSync() { throw new Error('bad css'); } };
  assert.equal(call('mapCardCssForCustomBlocks', 'broken'), '');
});

test('isCardLevelSelector recognizes card and head selectors, rejects internal text and state selectors', () => {
  for (const yes of ['[data-test="student schedule slot"]', '[data-test="student schedule slot"]:hover', '.card', '.card.-past', '.head', '.card .head']) {
    assert.equal(call('isCardLevelSelector', yes), true, yes);
  }
  for (const no of ['', '.card .subject', '.card .time', '.card .type-icon', '.card .titles .subject', '.slot-box', '.day-col', '[data-test="other"]', '.card .open']) {
    assert.equal(call('isCardLevelSelector', no), false, no);
  }
});

test('bridgeCardText mirrors only card text properties and wraps media rules', () => {
  const style = (props) => ({ getPropertyValue: (p) => props[p] || '' });
  installSheet([
    {
      type: cssRule.STYLE_RULE,
      selectorText: '.card, [data-test="student schedule slot"]:hover, .card .subject, .card.-past, .head',
      style: style({ color: 'red', 'font-size': '12px', 'background-color': 'blue', 'letter-spacing': '1px' }),
    },
    {
      type: cssRule.STYLE_RULE,
      selectorText: '.card .type-icon, .day-col',
      style: style({ color: 'red' }),
    },
    {
      type: cssRule.MEDIA_RULE,
      cssText: '@media (max-width: 600px) { .head { font-weight: 700; } }',
      cssRules: [{ type: cssRule.STYLE_RULE, selectorText: '.head', style: style({ 'font-weight': '700' }) }],
    },
  ]);
  const out = evalIn(ctx, 'bridgeCardText("source")');
  assert.equal(
    out,
    '.card .subject, .card .time, [data-test="student schedule slot"]:hover .subject, [data-test="student schedule slot"]:hover .time, ' +
      '.card.-past .subject, .card.-past .time, .head .subject, .head .time { color: inherit; font-size: inherit; letter-spacing: inherit; }\n' +
      '@media (max-width: 600px) {\n.head .subject, .head .time { font-weight: inherit; }\n}\n',
  );
  ctx.CSSStyleSheet = class BrokenSheet { replaceSync() { throw new Error('bad css'); } };
  assert.equal(call('bridgeCardText', 'broken'), '');
});
