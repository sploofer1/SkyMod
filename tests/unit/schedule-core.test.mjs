import test from 'node:test';
import assert from 'node:assert/strict';
import { loadScript, evalIn } from './helpers/load-script.mjs';

const ctx = loadScript('schedule-core.js');
const call = (name, ...args) => evalIn(ctx, `${name}(...${JSON.stringify(args)})`);
const plain = (v) => JSON.parse(JSON.stringify(v));

test('parses slot labels with different dash characters', () => {
  assert.deepEqual(plain(call('skymodParseSlotLabel', 'Занятие, 11:10-12:45, Алгоритмы')), {
    startMin: 670,
    endMin: 765,
    kind: 'Занятие',
    title: 'Алгоритмы',
  });
  assert.deepEqual(plain(call('skymodParseSlotLabel', 'Тест – 09:05 — 10:00, Математика')), {
    startMin: 545,
    endMin: 600,
    kind: 'Тест',
    title: 'Математика',
  });
});

test('slot ending before start wraps over midnight', () => {
  const parsed = call('skymodParseSlotLabel', 'Ночь, 23:30-00:45, Сон');
  assert.equal(parsed.startMin, 23 * 60 + 30);
  assert.equal(parsed.endMin, 24 * 60 + 45);
});

test('invalid slot label returns null', () => {
  assert.equal(call('skymodParseSlotLabel', 'без времени'), null);
  assert.equal(call('skymodParseSlotLabel', null), null);
});

test('auto subject colors are stable, valid and differ by code', () => {
  const a1 = call('skymodAutoSubjectColor', 'math');
  const a2 = call('skymodAutoSubjectColor', 'math');
  const b = call('skymodAutoSubjectColor', 'english');
  assert.equal(a1, a2);
  assert.match(a1, /^#[0-9a-f]{6}$/);
  assert.notEqual(a1, b);
  assert.equal(call('skymodIsHexColor', a1), true);
  assert.equal(call('skymodIsHexColor', '#abc'), false);
  assert.equal(call('skymodIsHexColor', 'red'), false);
});

test('subject color uses valid override and falls back to auto', () => {
  assert.equal(call('skymodSubjectColor', 'math', { math: '#123456' }), '#123456');
  assert.equal(call('skymodSubjectColor', 'math', { math: 'oops' }), call('skymodAutoSubjectColor', 'math'));
  assert.equal(call('skymodSubjectColor', 'math', null), call('skymodAutoSubjectColor', 'math'));
});

test('hex color converts to rgb triplet', () => {
  assert.equal(call('skymodHexToRgbString', '#a312f3'), '163, 18, 243');
});

test('builds schedule with sorted lessons and computed phases', () => {
  const base = new Date(2026, 11, 29, 10, 0, 0).getTime();
  const lessons = [
    { id: 'b', subject: 'eng', title: 'English', type: 'lesson', start: base + 60 * 60000, end: base + 120 * 60000 },
    { id: 'a', subject: 'math', title: 'Math', type: 'lesson', start: base - 30 * 60000, end: base + 30 * 60000 },
    { id: 'bad', start: base, end: base },
  ];

  const during = JSON.parse(JSON.stringify(call('skymodBuildSchedule', lessons, base, { math: '#111111' })));
  assert.equal(during.ready, true);
  assert.equal(during.phase, 'lesson');
  assert.equal(during.lessons.length, 2);
  assert.equal(during.lessons[0].id, 'a');
  assert.equal(during.lessons[0].color, '#111111');
  assert.equal(during.current.id, 'a');
  assert.equal(during.current.minutesLeft, 30);
  assert.equal(during.next.id, 'b');
  assert.equal(during.previous, null);
  assert.equal(during.remaining, 2);
  assert.equal(during.date, '2026-12-29');
  assert.equal(during.color, '#111111');
  assert.equal(typeof during.dayProgress, 'number');

  const before = JSON.parse(JSON.stringify(call('skymodBuildSchedule', lessons, base - 60 * 60000, {})));
  assert.equal(before.phase, 'before');
  assert.equal(before.current, null);
  assert.equal(before.next.id, 'a');
  assert.equal(before.color, before.next.color);

  const breakTime = JSON.parse(JSON.stringify(call('skymodBuildSchedule', lessons, base + 40 * 60000, {})));
  assert.equal(breakTime.phase, 'break');
  assert.equal(breakTime.previous.id, 'a');
  assert.equal(breakTime.next.id, 'b');
  assert.equal(breakTime.color, breakTime.next.color);

  const after = JSON.parse(JSON.stringify(call('skymodBuildSchedule', lessons, base + 180 * 60000, {})));
  assert.equal(after.phase, 'after');
  assert.equal(after.color, null);
  assert.equal(after.remaining, 0);

  const empty = JSON.parse(JSON.stringify(call('skymodBuildSchedule', [], base, {})));
  assert.equal(empty.ready, false);
  assert.equal(empty.phase, 'free');
  assert.equal(empty.dayProgress, null);

  const overlap = JSON.parse(JSON.stringify(call('skymodBuildSchedule', [
    { id: 'early', subject: 'a', start: base - 60 * 60000, end: base + 60 * 60000 },
    { id: 'late', subject: 'b', start: base - 10 * 60000, end: base + 10 * 60000 },
  ], base, {})));
  assert.equal(overlap.current.id, 'late');
});

test('date key helpers round-trip local dates', () => {
  const ts = call('skymodDateKeyToTs', '2026-12-29', 670);
  assert.equal(call('skymodLocalDateKey', ts), '2026-12-29');
  assert.equal(call('skymodTimeLabel', ts), '11:10');
  assert.ok(Number.isNaN(call('skymodDateKeyToTs', 'bad', 0)));
});

test('loads today schedule from cache and ignores stale cache', async () => {
  const now = new Date();
  const today = evalIn(ctx, `skymodLocalDateKey(${now.getTime()})`);
  const storage = {
    siteScheduleCache: {
      date: today,
      lessons: [{ id: 'x', subject: 'math', title: 'Math', start: now.getTime() - 60000, end: now.getTime() + 60000 }],
    },
  };
  ctx.chrome = { storage: { local: { get: async () => ({ siteScheduleCache: storage.siteScheduleCache }) } } };
  const fresh = await evalIn(ctx, 'skymodLoadScheduleFromCache({ math: "#222222" })');
  assert.equal(fresh.ready, true);
  assert.equal(fresh.current.id, 'x');
  assert.equal(fresh.current.color, '#222222');

  ctx.chrome = {
    storage: {
      local: {
        get: async () => ({ siteScheduleCache: { date: '1999-01-01', lessons: storage.siteScheduleCache.lessons } }),
      },
    },
  };
  const stale = await evalIn(ctx, 'skymodLoadScheduleFromCache({})');
  assert.equal(stale.ready, false);
  assert.equal(stale.phase, 'free');
});

test('push schedule posts message to frame window', async () => {
  const messages = [];
  ctx.chrome = { storage: { local: { get: async () => ({}) } } };
  ctx.__posted = messages;
  const frame = { contentWindow: { postMessage: (msg, target) => messages.push({ msg, target }) } };
  ctx.__frame = frame;
  await evalIn(ctx, 'skymodPushSchedule(__frame, {})');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].msg.type, 'skymod-schedule');
  assert.equal(messages[0].target, '*');
  assert.equal(messages[0].msg.data.ready, false);
  await evalIn(ctx, 'skymodPushSchedule({}, {})');
  assert.equal(messages.length, 1);
});

test('slot parser accepts dot times, empty kind/title and equal times as next day', () => {
  assert.deepEqual(plain(call('skymodParseSlotLabel', '  ; 9.05–10.00 ; ')), {
    startMin: 545,
    endMin: 600,
    kind: '',
    title: '',
  });
  assert.deepEqual(plain(call('skymodParseSlotLabel', 'Занятие 10:00-10:00')), {
    startMin: 600,
    endMin: 2040,
    kind: 'Занятие',
    title: '',
  });
});

test('hsl conversion and uppercase subject colors stay valid', () => {
  assert.equal(call('skymodHslToHex', 0, 100, 50), '#ff0000');
  assert.equal(call('skymodHslToHex', 120, 100, 50), '#00ff00');
  assert.equal(call('skymodHslToHex', 240, 100, 50), '#0000ff');
  assert.equal(call('skymodHslToHex', 0, 0, 100), '#ffffff');
  assert.equal(call('skymodSubjectColor', 'math', { math: '#ABCDEF' }), '#ABCDEF');
  assert.equal(call('skymodIsHexColor', '#ABCDEF'), true);
  assert.equal(call('skymodIsHexColor', null), false);
});

test('schedule boundaries and empty inputs produce exact phases, counters and progress', () => {
  const base = new Date(2026, 11, 29, 10, 0, 0).getTime();
  const lesson = { id: 'a', subject: 'math', start: base, end: base + 60 * 60000 };
  const start = plain(call('skymodBuildSchedule', [lesson], base, {}));
  assert.equal(start.phase, 'lesson');
  assert.equal(start.current.id, 'a');
  assert.equal(start.current.progress, 0);
  assert.equal(start.current.minutesLeft, 60);
  assert.equal(start.dayProgress, 0);
  assert.equal(start.remaining, 1);

  const end = plain(call('skymodBuildSchedule', [lesson], base + 60 * 60000, {}));
  assert.equal(end.phase, 'after');
  assert.equal(end.current, null);
  assert.equal(end.previous.id, 'a');
  assert.equal(end.next, null);
  assert.equal(end.remaining, 0);
  assert.equal(end.dayProgress, 1);
  assert.equal(end.color, null);

  const broken = plain(call('skymodBuildSchedule', [null, { start: base, end: base }, { start: 'x', end: base + 1 }], base, {}));
  assert.equal(broken.ready, false);
  assert.equal(broken.phase, 'free');
  assert.equal(broken.lessons.length, 0);
  assert.equal(plain(call('skymodBuildSchedule', null, base, null)).ready, false);
});

test('next lesson minutesUntil is rounded up and before-phase uses its color', () => {
  const base = new Date(2026, 11, 29, 10, 0, 0).getTime();
  const lesson = { id: 'a', subject: 'math', start: base + 90000, end: base + 3690000 };
  const before = plain(call('skymodBuildSchedule', [lesson], base, {}));
  assert.equal(before.phase, 'before');
  assert.equal(before.next.id, 'a');
  assert.equal(before.next.minutesUntil, 2);
  assert.equal(before.color, before.next.color);
  assert.equal(before.dayProgress, 0);
  assert.equal(before.remaining, 1);
});

test('schedule cache and push tolerate missing cache or frame', async () => {
  ctx.chrome = { storage: { local: { get: async () => ({}) } } };
  const empty = await evalIn(ctx, 'skymodLoadScheduleFromCache({})');
  assert.equal(empty.ready, false);
  assert.equal(empty.phase, 'free');
  await assert.doesNotReject(() => evalIn(ctx, 'skymodPushSchedule(null, {})'));
  await assert.doesNotReject(() => evalIn(ctx, 'skymodPushSchedule({}, {})'));
});
