// The arithmetic behind a video: what plays when. No browser features in here, so scripts/check.mjs can test it.
// Segments are {clip, start, narration, popup, chapter, place} (narrated) or {clip, start, own: true, duration, said}
// (the creator talking on camera: plays at full volume and the narration waits).

export const FPS = 30;
export const INTRO_SECONDS = 2.5, OUTRO_SECONDS = 3, SHORT_MAX_SECONDS = 45, TAIL_SECONDS = 1.5, FADE_OUT_SECONDS = 1.5;
export const POPUP_SECONDS = 2, POPUP_MIN_GAP = 10, PLACE_SECONDS = 3.5, TRANSITION_SECONDS = 0.4, CAPTION_MAX_HOLD = 2.5, WORDS_PER_LINE = 5;
export const INSTAGRAM_MAX_SECONDS = 15 * 60;

export const snap = (seconds) => Math.round(seconds * FPS) / FPS; // to the frame grid, so picture and voice can't drift apart
const words = (text) => String(text || '').split(/\s+/).filter(Boolean);
const sum = (list) => list.reduce((a, b) => a + b, 0);

// Gives each narrated segment its slice of the voiceover: voice = [from, to] and its timed words.
export function attachVoice(segments, timings, voiceDuration) {
  const narrated = segments.filter((s) => !s.own);
  if (!narrated.length) return;
  const counts = narrated.map((s) => words(s.narration).length);
  const starts = [];
  let i = 0;
  for (const n of counts) { starts.push(timings[i].start); i += n; }
  starts[0] = 0;
  const edges = [...starts.map(snap), snap(voiceDuration)];
  i = 0;
  narrated.forEach((seg, k) => {
    seg.voice = [edges[k], edges[k + 1]];
    seg.words = timings.slice(i, i + counts[k]);
    i += counts[k];
  });
}

export const secondsOf = (seg) => (seg.own ? snap(seg.duration) : seg.voice[1] - seg.voice[0]);

// Consecutive runs of segments no longer than max, so each can be a video of its own.
export function shortGroups(segments, max, min = 8) {
  const groups = [];
  let current = [], length = 0;
  for (const seg of segments) {
    const d = secondsOf(seg);
    if (current.length && length + d > max) { groups.push([current, length]); current = []; length = 0; }
    current.push(seg);
    length += d;
  }
  groups.push([current, length]);
  return groups.filter(([, n]) => n >= min && n <= max).map(([group]) => group);
}

// The whole video when it fits Instagram, otherwise the fewest parts, as equal as the segments allow.
export function instagramGroups(parts, max = INSTAGRAM_MAX_SECONDS) {
  const total = sum(parts.map(secondsOf));
  if (total <= max) return [parts];
  for (const limit of [Math.min(max, (total / Math.ceil(total / max)) * 1.2), max]) {
    const groups = shortGroups(parts, limit, 0);
    if (sum(groups.map((g) => g.length)) === parts.length) return groups;
  }
  return [parts];
}

// Clips played start to finish ([{clip, seconds, place}]), the script's parts in their place and the clip's own sound between them.
export function wholeClips(parts, clips, maxSeconds = 0) {
  let out = [];
  const fill = (clip, start, duration, place) => out.push({ clip, start, own: true, fill: true, duration, said: '', place });
  for (const { clip, seconds, place } of clips) {
    let at = 0;
    for (const part of parts.filter((p) => p.clip === clip).sort((a, b) => a.start - b.start)) {
      const start = Math.max(Number(part.start), at);
      if (start - at >= 0.5) fill(clip, at, start - at, place);
      out.push({ ...part, start });
      at = start + secondsOf(part);
    }
    if (seconds - at >= 0.5) fill(clip, at, seconds - at, place);
  }
  const fills = sum(out.filter((p) => p.fill).map((p) => p.duration));
  const total = sum(out.map(secondsOf));
  if (maxSeconds && total > maxSeconds && fills) {
    const share = Math.max(0, maxSeconds - (total - fills)) / fills;
    out = out.map((p) => (p.fill ? { ...p, duration: p.duration * share } : p)).filter((p) => !p.fill || p.duration >= 0.5);
  }
  return out;
}

// Marked clips ("Use whole clip" / "Always use") play in full; the others keep their best moments.
export function keepWhole(parts, clips, keep) {
  return clips.flatMap(({ name, clip, seconds, place }) => {
    const mine = parts.filter((p) => p.clip === clip);
    return keep.has(name) ? wholeClips(mine, [{ clip, seconds, place }]) : mine;
  });
}

// Segments with screen time, how long each shows, when each starts, and when the last one ends (before the outro card).
export function timeline(segments, intro) {
  const segs = segments.filter((s) => secondsOf(s) > 0);
  const durations = segs.map(secondsOf);
  durations[durations.length - 1] += TAIL_SECONDS;
  let end = intro ? INTRO_SECONDS : 0;
  const starts = durations.map((d) => { const at = end; end += d; return at; });
  return { segs, durations, starts, end };
}

// YouTube chapters for the description. YouTube wants three or more, the first at 0:00, each at least 10 seconds.
export function chapters(segments, intro, outro) {
  const { segs, starts, end } = timeline(segments, intro);
  const total = end + (outro ? OUTRO_SECONDS : 0);
  const marks = [];
  segs.forEach((seg, i) => {
    const name = String(seg.chapter || '').trim();
    if (name && (!marks.length || starts[i] - marks.at(-1)[0] >= 10)) marks.push([marks.length ? starts[i] : 0, name]);
  });
  while (marks.length > 1 && total - marks.at(-1)[0] < 10) marks.pop();
  if (marks.length < 3) return '';
  return marks.map(([at, name]) => `${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')} ${name}`).join('\n');
}

// [{from, to, text}]: the place name, each time it changes.
export function placeTimes(segs, starts) {
  const labels = [];
  let last = '';
  segs.forEach((seg, i) => {
    const place = String(seg.place || '');
    if (place && place !== last) {
      const to = Math.min(starts[i] + 0.5 + PLACE_SECONDS, starts[i] + secondsOf(seg));
      if (to - starts[i] >= 1.5) labels.push({ from: starts[i] + 0.5, to, text: place });
    }
    last = place || last;
  });
  return labels;
}

// [{from, to, text}]: each pop-up word, from the moment it is said, at least POPUP_MIN_GAP apart.
export function popTimes(segs, starts) {
  const plain = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '');
  const pops = [];
  let last = -POPUP_MIN_GAP;
  segs.forEach((seg, i) => {
    const text = String(seg.popup || '').trim();
    if (seg.own || !text) return;
    const first = plain(words(text)[0]);
    const said = seg.words.find((w) => plain(w.word) === first)?.start ?? seg.voice[0] + 0.3;
    const from = said - seg.voice[0] + starts[i];
    const to = Math.min(from + POPUP_SECONDS, starts[i] + secondsOf(seg));
    if (from - last >= POPUP_MIN_GAP && to - from >= 0.5) { pops.push({ from, to, text }); last = from; }
  });
  return pops;
}

// Every caption word in video time. The creator's own words have no timings, so they are spread evenly.
export function captionWords(segs, starts) {
  return segs.flatMap((seg, i) => {
    if (!seg.own) return seg.words.map((w) => ({ word: w.word, start: w.start - seg.voice[0] + starts[i] }));
    const said = words(seg.said);
    return said.map((word, k) => ({ word, start: starts[i] + (k * secondsOf(seg)) / said.length }));
  });
}

// The captions as lines of five words, one entry per highlighted word: [{from, to, line, lit}].
export function captionLines(all, speechEnd) {
  return all.map((w, i) => {
    const first = i - (i % WORDS_PER_LINE);
    return { from: w.start, to: Math.min(all[i + 1]?.start ?? speechEnd, w.start + CAPTION_MAX_HOLD),
      line: all.slice(first, first + WORDS_PER_LINE).map((x) => x.word), lit: i - first };
  }).filter((c) => c.to > c.from);
}

// Which stretches of the voiceover play when: [{from, to, at}].
export function voicePieces(segs, starts) {
  const pieces = [];
  segs.forEach((seg, i) => {
    if (seg.own) return;
    const [from, to] = seg.voice, last = pieces.at(-1);
    if (last && Math.abs(last.to - from) < 1e-6 && Math.abs(last.at + last.to - last.from - starts[i]) < 1e-6) last.to = to;
    else pieces.push({ from, to, at: starts[i] });
  });
  return pieces;
}

// Groups segments into shots: [{segs: one or two, seconds}]. Side by side: two clips that both don't match the frame share it.
export function planShots(segs, durations, tall, fill) {
  const misfit = (seg) => !seg.own && seg.clip.vertical !== tall;
  const shots = [];
  for (let i = 0; i < segs.length; i++) {
    const next = segs[i + 1];
    if (fill === 'side-by-side' && next && next.clip !== segs[i].clip && misfit(segs[i]) && misfit(next)) {
      shots.push({ segs: [segs[i], next], seconds: durations[i] + durations[++i] });
    } else shots.push({ segs: [segs[i]], seconds: durations[i] });
  }
  return shots;
}

// How many moments to ask for from each clip, and how long one may be, to fill `minutes` (0 = Auto).
export function momentPlan(minutes, lengths, usual) {
  if (!minutes) return { plan: lengths.map(() => usual), longest: 20 };
  const longest = minutes <= 5 ? 20 : 40;
  const average = ((4 + longest) / 2) * 0.8; // moments mostly come out shorter than the longest allowed
  const total = sum(lengths) || 1;
  return { plan: lengths.map((s) => Math.max(1, Math.min(40, Math.round((minutes * 60 * 1.25 * s) / total / average + 0.5)))), longest };
}

// ElevenLabs times every character; this groups them into words.
export function wordTimings(alignment) {
  const out = [];
  let open = false;
  (alignment?.characters || []).forEach((ch, i) => {
    if (!ch.trim()) { open = false; return; }
    if (open) out.at(-1).word += ch;
    else { out.push({ word: ch, start: alignment.character_start_times_seconds[i] }); open = true; }
  });
  return out;
}

// Long scripts are recorded in pieces, split between sentences.
export function chunkScript(text, max = 2200) {
  const chunks = [];
  let current = '';
  for (const sentence of text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) /)) {
    if (current && current.length + 1 + sentence.length > max) { chunks.push(current); current = sentence; }
    else current = current ? `${current} ${sentence}` : sentence;
  }
  if (current) chunks.push(current);
  return chunks;
}
