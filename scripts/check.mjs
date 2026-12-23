// npm test: checks the arithmetic of a video (what plays when), the same cases as the private engine's own checks.
import assert from 'node:assert/strict';
import * as T from '../public/timeline.js';

const timings = Array.from({ length: 12 }, (_, i) => ({ word: `w${i}`, start: i * 0.5 }));
const wide = { vertical: false, duration: 6 }, tall = { vertical: true, duration: 6 }, tall2 = { vertical: true, duration: 6 };
const said = (clip, start, n) => ({ clip, start, narration: Array(n).fill('w').join(' ') });
const own = (clip, start, duration, more = {}) => ({ clip, start, own: true, duration, said: 'hello there friends', ...more });
const build = (...segs) => { T.attachVoice(segs, timings, 6); return segs; };

const base = build(said(wide, 5, 4), said(tall, 1, 4), said(wide, 0, 4));
assert.deepEqual(base.map((s) => s.voice), [[0, 2], [2, 4], [4, 6]]);
assert.deepEqual(base.map((s) => s.words.length), [4, 4, 4]);
assert.equal(T.timeline(base, false).end, 6 + T.TAIL_SECONDS);

const mixed = build(said(wide, 0, 4), own(tall, 1, 2), said(wide, 2, 8));
assert.deepEqual(mixed.map((s) => s.voice), [[0, 2], undefined, [2, 6]]);
const line = T.timeline(mixed, false);
assert.deepEqual(T.voicePieces(line.segs, line.starts), [{ from: 0, to: 2, at: 0 }, { from: 2, to: 6, at: 4 }]);
assert.equal(T.voicePieces(T.timeline(base, true).segs, T.timeline(base, true).starts).length, 1);
assert.equal(T.captionWords(line.segs, line.starts).length, 15);

const talls = build(said(tall, 0, 4), said(tall2, 0, 4), said(wide, 0, 4));
assert.deepEqual(T.planShots(talls, [2, 2, 3.5], false, 'side-by-side').map((s) => [s.segs.length, s.seconds]), [[2, 4], [1, 3.5]]);
assert.deepEqual(T.planShots(talls, [2, 2, 3.5], false, 'blur').map((s) => s.segs.length), [1, 1, 1]);

const part = own(wide, 2, 2);
const clips = [{ name: 'a', clip: wide, seconds: 6, place: 'Here' }, { name: 'b', clip: tall, seconds: 6, place: '' }];
assert.deepEqual(T.wholeClips([part], clips).map((p) => [p.clip === wide, p.start, T.secondsOf(p), Boolean(p.fill)]),
  [[true, 0, 2, true], [true, 2, 2, false], [true, 4, 2, true], [false, 0, 6, true]]);
const capped = T.wholeClips([part], clips, 8);
assert.ok(Math.abs(capped.reduce((n, p) => n + T.secondsOf(p), 0) - 8) < 0.6 && capped.some((p) => !p.fill));
assert.deepEqual(T.keepWhole([part, own(tall, 1, 3)], clips, new Set(['a'])).map((p) => p.start), [0, 2, 4, 1]);

const placed = [['Bogotá, Colombia', 'Arriving'], ['Bogotá, Colombia', 'Too soon'], ['Medellín, Colombia', 'Medellín'], ['', 'Food']]
  .map(([place, chapter]) => own(wide, 0, 12, { place, chapter }));
const p = T.timeline(placed, true);
assert.deepEqual(T.placeTimes(p.segs, p.starts), [{ from: 3, to: 6.5, text: 'Bogotá, Colombia' }, { from: 27, to: 30.5, text: 'Medellín, Colombia' }]);
assert.equal(T.chapters(placed, true, false), '0:00 Arriving\n0:14 Too soon\n0:26 Medellín\n0:38 Food');
assert.equal(T.chapters(placed.slice(0, 2), false, false), '');

const talk = timings.map((w, i) => ({ word: i === 5 ? 'Bogotá,' : `x${i}`, start: w.start }));
const popped = [{ clip: wide, start: 0, narration: 'a b c d', popup: 'nowhere' }, { clip: tall, start: 0, narration: 'a b c d', popup: 'Bogotá' }];
T.attachVoice(popped, talk, 6);
assert.deepEqual(T.popTimes(popped, [0, 2]), [{ from: 0.3, to: 2, text: 'nowhere' }]);
assert.deepEqual(T.popTimes(popped.slice(1), [2]), [{ from: 2.5, to: 4.5, text: 'Bogotá' }]);

assert.deepEqual(T.shortGroups(base, 4.5, 1).map((g) => g.length), [2, 1]);
const hundred = (n) => Array.from({ length: n }, () => own(wide, 0, 100));
assert.equal(T.instagramGroups(hundred(5)).length, 1);
assert.equal(T.instagramGroups(hundred(12)).flat().length, 12);
assert.ok(T.instagramGroups(hundred(12)).every((g) => g.length * 100 <= 900 && g.length > 3));

assert.deepEqual(T.momentPlan(0, [60, 600], 3), { plan: [3, 3], longest: 20 });
const long = T.momentPlan(10, [60, 540], 3), asked = long.plan.reduce((a, n) => a + n * ((4 + long.longest) / 2) * 0.8, 0);
assert.ok(long.longest === 40 && asked >= 600 && asked <= 900);
assert.deepEqual(T.wordTimings({ characters: [...'Hi you'], character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5] }), [{ word: 'Hi', start: 0 }, { word: 'you', start: 0.3 }]);
const text = 'One two three. Four five six! Seven?';
assert.equal(T.chunkScript(text, 20).join(' '), text);

// Gemini's answers sometimes come with stray characters after them; none of these may loop or be misread.
const { parseAnswer } = await import('../public/keys.js');
for (const t of ['{"a":{"b":1}}', '{"a":{"b":1}}}', '{"a":{"b":1}} ok}', '{"a":{"b":1}}\n```']) assert.deepEqual(parseAnswer(t), { a: { b: 1 } });
for (const t of ['', '}', '}}', 'nope', '{"a":']) assert.throws(() => parseAnswer(t));

// Keys are kept for the account that added them, and dropped when another one signs in.
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
globalThis.window = {};
const K = await import('../public/keys.js');
K.belongTo('ann'); K.save('vm_gemini', 'g'); assert.ok(!K.ready());
K.save('vm_eleven', 'e'); K.belongTo('ann'); assert.ok(K.ready());
K.belongTo('bob'); assert.ok(!K.geminiKey() && !K.elevenKey());
// A handler that returns false cancels what was pressed: "(e) => e.key === 'Enter' && go()" stops all typing.
const { readFileSync } = await import('node:fs');
for (const line of readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').split('\n')) assert.ok(!/\bon(key\w+|click|paste|beforeinput|wheel|touch\w+|drag\w*|pointer\w+|mouse\w+)(:| =) (\([^)]*\)|\w+) => [^{,\n]*&&/.test(line), 'this handler can cancel keys or clicks: ' + line.trim());
console.log('all checks passed');
