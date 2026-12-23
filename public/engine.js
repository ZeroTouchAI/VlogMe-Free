// Makes the videos, in this browser tab: watches the clips, writes the script, records the voice, builds and saves.
// One video at a time, the rest wait their turn. Everything it makes goes to the person's Google Drive; the list of
// what was made (runs.json) lives there too. The steps follow build_vlog() in the private VlogMe engine.
import * as D from './drive.js';
import * as K from './keys.js';
import * as T from './timeline.js';
import * as W from './writer.js';
import { STYLES } from './styles-data.js';

let R; // render.js and the video library behind it: loaded when the first video starts
const WINDOW = 180;          // a long clip is watched in pieces this long, so every minute of it is seen
const MAX_MINUTES = 30;      // no video runs longer, whatever the settings
const MIN_FREE = 1024 ** 3;  // a video needs room in Drive for its copied clips and finished files
const OUTRO_TEXT = 'Thanks for watching!\nSubscribe for more.';
const FULL_TIP = 'To make room: use Clean Up Storage in the dashboard, then empty your Google Drive trash (drive.google.com/drive/trash), or get more space at one.google.com/storage. Then try again. Clips already copied are kept, so nothing is lost.';
const wait = (seconds) => new Promise((r) => setTimeout(r, seconds * 1000));
const now = () => new Date().toISOString();
const cleanName = (name) => name.replace(/[^A-Za-z0-9._ -]/g, '_'); // how a Google Photos item is named in Drive

let F = {};                 // Drive folder ids
let runs = [], runsId = null, readAt = 0;
const mine = new Set();     // ids of the runs this tab is making or has waiting
const files = new Map();    // "folder/name" -> the clip itself, so a video made right after uploading isn't downloaded again
const recordings = new Map(); // voice + text -> a recording already paid for, in case saving it goes wrong
let onChange = () => {};    // (video name, {doing, fraction, at}) as a video moves along
let onDone = () => {};      // (video name, "script" | "video" | "failed")
export const busy = () => mine.size > 0;
export const remember = (folder, name, file) => files.set(folder + '/' + name, file);
const device = () => { try { let id = localStorage.getItem('vm_device'); if (!id) localStorage.setItem('vm_device', id = crypto.randomUUID()); return id; } catch { return ''; } };

export async function init(folders, handlers) {
  F = folders;
  ({ onChange, onDone } = handlers);
  if (window.demo) return;
  import('./render.js').then((r) => r.clearOldFiles(), () => {});
  await readRuns();
}

// ---------- the list of runs ----------

const lockName = (id) => 'vlogme-run-' + id;
async function readRuns() {
  const [found] = runsId ? [{ id: runsId }] : await D.list(`'${F.root}' in parents and name='runs.json' and trashed=false`);
  runsId = found?.id || null;
  merge(found ? await D.readJson(found.id).catch(() => []) : []);
  readAt = Date.now();
  // A video whose tab was closed never finished: say so, so it can be tried again.
  const held = new Set((await navigator.locks.query()).held.map((l) => l.name));
  const dead = runs.filter((r) => r.status !== 'completed' && !mine.has(r.id)
    && (r.device === device() ? !held.has(lockName(r.id)) : Date.now() - new Date(r.updated_at) > 15 * 60000));
  for (const r of dead) {
    Object.assign(r, { status: 'completed', conclusion: 'failure', updated_at: now() });
    await saveNote(r.folder, 'error.json', { doing: 'being made', voice_spent: false,
      reason: 'The VlogMe tab was closed, reloaded or the computer went to sleep before it was finished. Videos are made in your browser, so keep the tab open until it says Completed. Anything already done (your clips, the script, the voiceover) is saved and used again.' }).catch(() => {});
  }
  if (dead.length) await saveRuns();
}
function merge(saved) { // this tab knows best about its own runs, Drive about the rest
  const own = runs.filter((r) => mine.has(r.id) || !saved.some((s) => s.id === r.id && s.updated_at >= r.updated_at));
  runs = [...own, ...saved.filter((s) => !own.some((r) => r.id === s.id))].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 40);
}
// ponytail: read, merge, write. Two devices saving in the same second could drop one run from the list (never a video).
let saving = Promise.resolve();
const saveRuns = () => (saving = saving.catch(() => {}).then(async () => {
  if (runsId) merge(await D.readJson(runsId).catch(() => []));
  runsId = await D.writeJson('runs.json', runs, F.root, runsId);
}));

async function saveNote(folder, name, data) {
  const [old] = await D.list(`'${folder}' in parents and name='${name}' and trashed=false`);
  return D.writeJson(name, data, folder, old?.id);
}

// ---------- what the dashboard asks for ----------

export async function api(path, body) {
  if (path === 'runs') {
    if (Date.now() - readAt > 60000) await readRuns();
    return runs;
  }
  if (path === 'run') return start(body.folder, Boolean(body.script_only));
  if (path === 'credits') return K.credits();
  if (path === 'rewrite') return W.rewrite(body);
  if (path === 'meta') return W.newMeta(body);
  if (path.startsWith('log?run=')) {
    const run = runs.find((r) => String(r.id) === path.slice(8));
    if (!run) return { lines: [] };
    if (run.lines) return { lines: run.lines() };
    const [f] = await D.list(`'${run.folder}' in parents and name='log.json' and trashed=false`);
    const log = f ? await D.readJson(f.id) : {};
    return { lines: log.run === run.id ? log.lines : [] };
  }
  throw new Error('Not found.');
}

async function start(name, scriptOnly) {
  R ??= await import('./render.js');
  R.checkBrowser();
  const [project] = await D.list(`'${F.Inbox}' in parents and name='${D.quote(name)}' and mimeType='${D.FOLDER}' and trashed=false`);
  if (!project) throw new Error(`There is no folder "${name}" in your Google Drive's VlogMe Free > Inbox.`);
  const run = { id: Date.now(), title: `${name} · ${scriptOnly ? 'script' : 'video'}`, status: 'in_progress', conclusion: null, folder: project.id, device: device(), created_at: now(), started_at: now(), updated_at: now() };
  mine.add(run.id);
  runs.unshift(run);
  let running;
  await new Promise((resolve) => { running = navigator.locks.request(lockName(run.id), async () => { resolve(); await navigator.locks.request('vlogme-engine', () => make(project, run, scriptOnly)); }); });
  running.catch(console.error);
  onChange(name, { doing: 'waiting for its turn', fraction: 0.01, at: now() });
  await saveRuns();
  return { started: true };
}

addEventListener('beforeunload', (e) => { if (busy()) e.preventDefault(); });
let awake = null; // keeps the computer from sleeping while a video is being made
const stayAwake = async () => { if (busy() && !document.hidden) awake = await navigator.wakeLock?.request('screen').catch(() => null); };
document.addEventListener('visibilitychange', stayAwake);

async function make(project, run, scriptOnly) {
  const lines = [`=== ${project.name} ===`];
  const log = (text) => { lines.push('  ' + text); };
  Object.defineProperty(run, 'lines', { value: () => lines, enumerable: false }); // never saved with the list
  run.started_at = run.updated_at = now();
  const beat = setInterval(() => { run.updated_at = now(); saveRuns().catch(() => {}); }, 4 * 60000);
  const state = { doing: 'getting started', spent: false };
  let progressId, wroteAt = 0;
  const report = (doing, fraction) => {
    const data = { doing, fraction: Math.round(Math.min(fraction * (scriptOnly ? 2 : 1), 0.99) * 1000) / 1000, at: now() };
    onChange(project.name, data);
    if (doing === state.doing && Date.now() - wroteAt < 30000) return;
    state.doing = doing;
    wroteAt = Date.now();
    progressId = Promise.resolve(progressId).then((id) => (id ? D.writeJson('progress.json', data, project.id, id) : saveNote(project.id, 'progress.json', data))).catch(() => null); // only a bar: never stops a video
  };
  stayAwake();
  let conclusion = 'success';
  try {
    await build(project, scriptOnly, { report, log, state });
    log('Done.');
  } catch (e) {
    console.error(e);
    conclusion = 'failure';
    const reason = explain(e);
    log(`FAILED while ${state.doing}: ${reason}`);
    if (!e.closed) await saveNote(project.id, 'error.json', { doing: state.doing, reason, voice_spent: state.spent, voice_saved: Boolean(state.saved) }).catch(() => {});
  } finally {
    clearInterval(beat);
    await progressId;
    await saveNote(project.id, 'log.json', { run: run.id, lines: lines.map((l) => (l.length > 220 ? l.slice(0, 220) + '…' : l)).slice(-500) }).catch(() => {});
    Object.assign(run, { status: 'completed', conclusion, updated_at: now() });
    await saveRuns().catch(() => {});
    mine.delete(run.id);
    if (!busy()) awake?.release().catch(() => {});
    onDone(project.name, conclusion === 'failure' ? 'failed' : scriptOnly ? 'script' : 'video');
  }
}

// The failure in words the person can act on.
export function explain(e) {
  const said = String(e.said || e.message || e).slice(0, 240);
  if (e.full) return "Your Google Drive ran out of space while saving your video's files. " + FULL_TIP;
  if (e.service === 'Gemini') {
    if (e.status === 429) return "Google's AI service says your key's free allowance is used up for now, or requests came too fast. It resets by itself: wait a while and try again.";
    if (e.status >= 500) return "Google's AI service was too busy to look at your clips, even after trying for several minutes. That is on Google's side and usually clears up soon.";
    if ([400, 401, 403].includes(e.status) && /key/i.test(said)) return `Google didn't accept your Gemini key. Check it under Keys. It said: ${said}`;
    return "Google's AI service returned an error while looking at your clips. " + said;
  }
  if (e.service === 'Google Photos') return `Google Photos wouldn't hand over a clip (${said}). That usually passes. The clips already copied are kept in your Drive, so Try again carries on from where it stopped.`;
  if (e.service === 'ElevenLabs') return 'The voice service (ElevenLabs) refused to record the voiceover. It said: ' + String(e.message).replace(/^ElevenLabs: /, '').slice(0, 240);
  if (e.service === 'Google') return 'Google Drive returned an error. ' + said;
  if (e.name === 'QuotaExceededError') return "Your computer's disk is too full to build the video. Free up a few GB and try again.";
  return said;
}

// ---------- one video ----------

// The Formats setting as [main video's shape, also an Instagram 4:5 copy?, how many Shorts].
export function readFormats(settings) {
  const f = settings.formats;
  if (Array.isArray(f) && (f.includes('horizontal') || f.includes('portrait'))) {
    const main = f.includes('horizontal') ? 'horizontal' : 'portrait';
    return [main, main === 'horizontal' && f.includes('portrait'), f.includes('shorts') ? 3 : 0];
  }
  return [settings.orientation === 'portrait' ? 'portrait' : 'horizontal', false, Math.max(0, Math.min(3, Number(settings.shorts) || 0))];
}
const keepNames = (settings) => new Set((settings.keep || []).flatMap((k) => [String(k), cleanName(String(k))]));

async function build(project, scriptOnly, { report, log, state }) {
  const inside = async () => new Map((await D.list(`'${project.id}' in parents and trashed=false`, 'id,name,mimeType')).map((f) => [f.name, f]));
  const free = await D.freeSpace().catch(() => null);
  if (free !== null && free < MIN_FREE) throw new Error(`Your Google Drive has only ${(free / MIN_FREE).toFixed(1)} GB free, and a video needs about 1 GB of room. ${FULL_TIP}`);
  report('copying your clips from Google Drive', 0.03);
  let folder = await inside();
  if (folder.has('error.json')) {
    const note = await D.readJson(folder.get('error.json').id).catch(() => ({}));
    if (note.voice_spent) throw Object.assign(new Error('This video stopped earlier after its voiceover had already been paid for, so it is not run again. Delete it and make a new video instead.'), { closed: true });
    await D.trash(folder.get('error.json').id); // the note left by an earlier try that cost nothing
  }
  const settings = folder.has('settings.json') ? await D.readJson(folder.get('settings.json').id) : {};
  if (settings.photos) {
    report('copying your clips from Google Photos', 0.02);
    await importPhotos(settings.photos, project.id, folder, log);
    folder = await inside();
  }

  const clips = new Map(); // name -> the opened clip, in the order of the dashboard's list
  try {
    const order = new Map();
    (settings.order || []).forEach((name, i) => { for (const n of [name, cleanName(name)]) if (!order.has(n)) order.set(n, i); });
    const media = [...folder.values()].filter((f) => /^(video\/|image\/(jpeg|png))/.test(f.mimeType)).sort((a, b) => (order.get(a.name) ?? 1e6) - (order.get(b.name) ?? 1e6));
    for (const [i, f] of media.entries()) {
      const key = project.id + '/' + f.name;
      if (!files.has(key)) {
        report(`copying your clips from Google Drive (${i + 1} of ${media.length})`, 0.03);
        log(`Downloading ${f.name}...`);
        files.set(key, await D.download(f));
      }
      clips.set(f.name, await R.openClip(f.name, files.get(key), log));
    }
    if (!clips.size) throw new Error("There are no clips in this video's folder. Delete it and make a new video.");
    const drives = folder.has('notes.txt') ? await (await D.download(folder.get('notes.txt'))).text() : '';
    const notes = [drives.trim(), String(settings.notes || '').trim()].filter(Boolean).join('\n');

    let script;
    if (folder.has('script.json')) {
      log('Using the script already in the folder.');
      script = await D.readJson(folder.get('script.json').id);
    } else {
      script = await newScript(clips, settings, notes, { report, log });
      await D.writeJson('script.json', script, project.id);
    }
    if (scriptOnly) return;
    await buildVideo(project, folder, clips, settings, script, { report, log, state });
    for (const name of clips.keys()) files.delete(project.id + '/' + name);
  } finally {
    for (const clip of clips.values()) R.closeClip(clip);
  }
}

async function importPhotos(photos, folderId, have, log) {
  const wanted = new Map((photos.items || []).filter((i) => !have.has(cleanName(i.name))).map((i) => [i.id, cleanName(i.name)]));
  for (const session of wanted.size ? photos.sessions || [] : []) {
    let items;
    try { items = await D.pickedItems(session); } catch (e) { log(`Warning: couldn't read the Google Photos selection (it may have expired): ${e.message}`); continue; }
    for (const item of items) {
      const name = wanted.get(item.id);
      if (!name) continue;
      wanted.delete(item.id);
      const video = item.type === 'VIDEO', media = item.mediaFile;
      if (video && ![undefined, 'READY'].includes(media.mediaFileMetadata?.videoMetadata?.processingStatus)) { log(`Warning: Google Photos is still processing ${name}, skipping it.`); continue; }
      log(`Copying ${name} from Google Photos...`);
      for (let n = 1; ; n++) { // it sometimes answers a big video with an error, then sends it fine a moment later
        try {
          const got = await D.photoFile(media.baseUrl + (video ? '=dv' : '=w2560-h2560')); // sized photos come as JPEG, whatever the phone took
          const file = got.slice(0, got.size, video ? (/^video\//.test(got.type) ? got.type : 'video/mp4') : got.type);
          await D.uploadFile(file, folderId, () => {}, name);
          remember(folderId, name, file);
          break;
        } catch (e) {
          if (n > 3 || e.full || (e.status && e.status < 500)) throw e;
          log(`Google Photos error on ${name}, trying again in ${n * 10} s...`);
          await wait(n * 10);
        }
      }
    }
  }
  if (wanted.size) log(`Warning: ${wanted.size} Google Photos item(s) could not be copied: ${[...wanted.values()].join(', ')}`);
}

async function base64(blob) {
  const url = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
  return url.slice(url.indexOf(',') + 1);
}

// Gemini watches a small copy of the whole clip and returns its best moments, in order. A long clip is watched in
// pieces: each puts forward its best moments with a score, and the best of the whole clip are kept.
async function watch(name, clip, wanted, longest, keepVoice, log) {
  if (clip.photo) {
    const seen = await W.gemini(W.PHOTO_PROMPT, { mime_type: 'image/jpeg', data: await base64(await R.photoCopy(clip)) }, log);
    return [{ clip: name, start: 0, end: 6, description: String(seen.description || 'A photo.'), speech: false, said: '' }];
  }
  const starts = [0];
  for (let w = WINDOW; clip.duration - w >= 8; w += WINDOW) starts.push(w); // a last piece of a few seconds joins the one before it
  const found = [];
  for (const [k, w] of starts.entries()) {
    const length = k === starts.length - 1 ? clip.duration - w : WINDOW;
    const where = starts.length > 1 ? `\nThis is part ${k + 1} of ${starts.length} of a ${(clip.duration / 60).toFixed(0)}-minute clip. Give times from the start of this part.\n` : '';
    const small = await R.smallCopy(clip, w, length);
    const result = await W.gemini(W.momentsPrompt(wanted, keepVoice, where, longest), { mime_type: 'video/mp4', data: await base64(small) }, log);
    for (const m of (result.moments || []).slice(0, wanted)) {
      const start = Math.max(0, w + seconds(m.start)), end = Math.min(w + seconds(m.end), w + length);
      if (!(end - start >= 1)) continue;
      const said = keepVoice && m.speech === true ? String(m.said || '').trim() : '';
      found.push({ score: Number(m.score) || 5, clip: name, start, end, description: String(m.description || ''), speech: Boolean(said), said });
    }
  }
  return found.sort((a, b) => b.score - a.score).slice(0, wanted).sort((a, b) => a.start - b.start);
}
const seconds = (x) => (/^\d+:\d/.test(x) ? String(x).split(':').reduce((a, b) => a * 60 + Number(b), 0) : Number(x)); // Gemini sometimes says "1:05"

async function newScript(clips, settings, notes, { report, log }) {
  const whole = settings.clip_use === 'whole';
  const wanted = Math.max(2, Math.min(5, Number(settings.moments) || 3));
  let minutes = whole ? 0 : Math.max(0, Math.min(MAX_MINUTES, Number(settings.length) || 0));
  if (!minutes && !whole && wanted * clips.size * 9.6 > MAX_MINUTES * 60) {
    minutes = MAX_MINUTES;
    log(`Lots of clips: aiming for ${MAX_MINUTES} minutes, the longest a video can be.`);
  }
  const lengths = [...clips.values()].map((c) => c.duration), have = lengths.reduce((a, b) => a + b, 0);
  if (minutes && have < minutes * 60) log(`Note: ${minutes} minutes asked for, but the clips only run ${(have / 60).toFixed(1)}.`);
  const { plan, longest } = T.momentPlan(minutes, lengths, wanted);
  const moments = [];
  for (const [k, [name, clip]] of [...clips].entries()) {
    log(`Watching ${name}...`);
    report(`looking at your clips (${k + 1} of ${clips.size})`, 0.05 + (0.4 * k) / clips.size);
    moments.push(...await watch(name, clip, plan[k], longest, settings.keep_voice !== false, log));
  }
  if (!moments.length) throw new Error('The AI looked at every clip and found nothing it could use. That usually means the clips are very short, very dark or shaky. Try adding other clips.');
  log(`Writing script from ${moments.length} moments...`);
  report('writing the script', 0.47);
  return W.writeScript(moments, { style: STYLES[settings.style] ? settings.style : 'travel', notes, tone: settings.tone, whole, minutes, keep: keepNames(settings) }, log);
}

// The voiceover: {blob, timings}. It is kept in the video's folder with what it says, and used again whenever the
// narration is the same, so it is never paid for twice.
async function voiceover(text, voiceId, project, folder, { report, log, state }) {
  if (folder.has('voice.json') && folder.has('voiceover.mp3')) {
    const kept = await D.readJson(folder.get('voice.json').id);
    if (kept.script === text) {
      log('Using the voiceover already recorded for this script (no new charge).');
      state.saved = true;
      return { blob: await D.download(folder.get('voiceover.mp3')), timings: kept.timings };
    }
  }
  report('recording the voiceover', 0.55);
  log('Generating voiceover...');
  const voice = voiceId || K.defaultVoice() || (await K.checkEleven(K.elevenKey()))[0].id;
  const pieces = [];
  for (const chunk of T.chunkScript(text)) {
    const key = voice + '\n' + chunk;
    for (let n = 1; !recordings.has(key); n++) {
      try { recordings.set(key, await K.speak(chunk, voice)); } catch (e) {
        if (!(e.status === 429 || e.status >= 500) || n > 2) throw e;
        log(`ElevenLabs error ${e.status}, retrying in ${n * 3}s...`);
        await wait(n * 3);
      }
    }
    pieces.push(recordings.get(key));
  }
  state.spent = true; // paid for: from here until it is saved, a failure closes the video
  const blobs = pieces.map((p) => new Blob([Uint8Array.from(atob(p.audio), (c) => c.charCodeAt(0))], { type: 'audio/mpeg' }));
  const { blob, starts } = blobs.length > 1 ? await R.joinRecordings(blobs) : { blob: blobs[0], starts: [0] };
  let timings = pieces.flatMap((p, i) => T.wordTimings(p.alignment).map((w) => ({ word: w.word, start: w.start + starts[i] })));
  const words = text.split(/\s+/).filter(Boolean);
  if (timings.length !== words.length) {
    log('Warning: word timings incomplete, falling back to even spacing.');
    const step = (await R.audioDuration(blob)) / words.length;
    timings = words.map((word, i) => ({ word, start: i * step }));
  }
  for (const old of ['voiceover.mp3', 'voice.json']) if (folder.has(old)) await D.trash(folder.get(old).id); // of a script since changed
  await D.uploadFile(blob, project.id, () => {}, 'voiceover.mp3');
  await D.writeJson('voice.json', { script: text, timings }, project.id);
  Object.assign(state, { spent: false, saved: true }); // safe in Drive: trying again can't charge again
  recordings.clear();
  return { blob, timings };
}

// {clip name: "City, Country"} for clips whose phone saved where they were filmed. The name comes from OpenStreetMap,
// one lookup a second at most (its rule), from a position rounded to about a kilometre.
async function clipPlaces(clips) {
  const found = {}, names = new Map();
  for (const [name, clip] of clips) {
    const spot = clip.photo ? null : await R.clipLocation(clip.file).catch(() => null);
    if (!spot) continue;
    const [lat, lon] = spot.map((x) => x.toFixed(2)), key = lat + lon;
    if (!names.has(key)) {
      await wait(1);
      const url = `https://nominatim.openstreetmap.org/reverse?${new URLSearchParams({ format: 'jsonv2', lat, lon, zoom: 10, 'accept-language': 'en' })}`;
      const a = (await fetch(url, { referrerPolicy: 'origin' }).then((r) => r.json()).catch(() => ({}))).address || {}; // a label is a nice-to-have
      names.set(key, [a.city || a.town || a.village || a.county, a.country].filter(Boolean).join(', '));
    }
    if (names.get(key)) found[name] = names.get(key);
  }
  return found;
}

// The Music Mood setting as one of the person's own tracks. (The private version also has built-in tracks, which
// can't be given away with a public app.)
async function chooseMusic(mood, log) {
  try {
    const own = (await D.list(`'${F.Music}' in parents and trashed=false`, 'id,name,mimeType,appProperties')).filter((f) => /^audio\//.test(f.mimeType));
    if (!own.length) { log('No music: My Music is empty.'); return null; }
    const tag = (f) => f.appProperties?.mood;
    const picked = own.filter((f) => f.id === mood.slice(6) && mood.startsWith('track:'));
    const fits = picked.length ? picked : mood === 'mine' ? own : own.filter((f) => (mood === 'any' ? tag(f) && tag(f) !== 'none' : tag(f) === mood));
    const pool = fits.length ? fits : own;
    const track = pool[Math.floor(Math.random() * pool.length)];
    log(`Using ${track.name} from My Music.`);
    return await D.download(track);
  } catch (e) {
    log(`Warning: couldn't use the My Music track: ${e.message}`);
    return null;
  }
}

async function buildVideo(project, folder, clips, settings, script, { report, log, state }) {
  const segments = (script.segments || []).filter((s) => clips.has(s.clip) && (s.own || String(s.narration || '').trim()));
  if (!segments.length) throw new Error("The script doesn't use any clip in this video's folder.");
  const text = segments.filter((s) => !s.own).map((s) => s.narration.trim()).join(' ');
  log(`Script: ${text.length} characters, ${text.split(/\s+/).filter(Boolean).length} words, ${segments.filter((s) => s.own).length} own-voice part(s)`);
  const voice = text ? await voiceover(text, String(settings.voice_id || '').trim(), project, folder, { report, log, state }) : null;

  const places = settings.places !== false ? await clipPlaces(clips) : {};
  let parts = segments.map((s) => ({ clip: clips.get(s.clip), start: Number(s.start) || 0, place: places[s.clip] || '', chapter: s.chapter || '',
    ...(s.own ? { own: true, duration: Number(s.duration) || 5, said: s.said || '' } : { narration: s.narration, popup: s.popup || '' }) }));
  if (voice) T.attachVoice(parts, voice.timings, await R.audioDuration(voice.blob));
  const all = [...clips].map(([name, clip]) => ({ name, clip, seconds: clip.duration, place: places[name] || '' }));
  if (settings.clip_use === 'whole') parts = T.wholeClips(parts, all, MAX_MINUTES * 60);
  else if (keepNames(settings).size) parts = T.keepWhole(parts, all, keepNames(settings));

  const [orientation, instagram, wantedShorts] = readFormats(settings);
  const music = settings.music !== false ? await chooseMusic(String(settings.music_mood || 'any'), log) : null;
  const look = { captions: settings.captions !== false, clipSound: settings.clip_sound !== false, transitions: settings.transitions, popups: settings.popups, popupColors: script.popup_colors,
    places: Object.keys(places).length > 0, watermark: String(settings.watermark || ''), watermarkPosition: settings.watermark_position };
  const title = String(script.title || 'My Vlog'), intro = settings.intro ? title : '', outro = settings.outro ? OUTRO_TEXT : '';
  const safe = title.replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'vlog';
  // Builds one version and saves it to Drive: {id, blob, seconds, drop}.
  const produce = async (group, name, shape, extra, doing, from, to) => {
    report(doing, from);
    const made = await R.assemble(group, voice?.blob, music, shape, { ...look, ...extra }, (f) => report(doing, from + (to - from) * 0.75 * f));
    try {
      const saving = doing.startsWith('making') ? doing : 'saving the finished video to Google Drive';
      const id = await D.uploadFile(made.blob, F.Finished, (f) => report(saving, from + (to - from) * (0.75 + 0.25 * f)), name);
      return { ...made, id };
    } catch (e) { made.drop(); throw e; }
  };

  log('Assembling video...');
  const fill = ['black', 'side-by-side'].includes(settings.fill) ? settings.fill : 'blur';
  const main = await produce(parts, `${safe}.mp4`, orientation, { fill, intro, outro }, 'putting the video together', 0.65, 0.88);
  log('Uploaded to Drive.');
  const thumb = script.thumbnail || {};
  const picture = await R.makeThumbnail(clips.get(thumb.clip) || parts[0].clip, Number(thumb.time) || 0, String(script.thumbnail_text ?? script.thumbnail_text_ideas?.[0] ?? ''));
  const thumbId = await D.uploadFile(picture, F.Finished, () => {}, `${safe} thumbnail.jpg`);
  const marks = T.chapters(parts, Boolean(intro), Boolean(outro));
  const description = String(script.description || '') + (marks ? `\n\nChapters:\n${marks}` : '');

  let publishAt = String(settings.publish_at || '');
  if (publishAt && !(new Date(publishAt) > new Date())) { log('The publish time has passed: uploading as private instead.'); publishAt = ''; }
  const toYouTube = async (file, name, text, thumbnail, doing, fraction) => { // the video is safe in Drive: YouTube saying no must not lose it
    if (!settings.youtube) return '';
    log('Uploading to YouTube...');
    report(doing, fraction);
    try { return await D.uploadToYouTube(file, { title: name, description: text, tags: script.hashtags || [], thumbnail, publishAt }, () => report(doing, fraction), log); } catch (e) {
      log(`Warning: YouTube refused the upload, so it's only in your Google Drive. It said: ${e.said || e.message}`);
      return '';
    }
  };
  const youtube = await toYouTube(main.blob, title, description, picture, 'uploading to YouTube', 0.88);
  main.drop();

  // The Instagram version: the same parts and voiceover again in 4:5, always filling the frame. Drive only.
  let insta = {};
  if (instagram) {
    const groups = T.instagramGroups(parts), split = groups.length > 1, made = [];
    if (split) log(`Longer than Instagram allows in one video, so the Instagram version is made in ${groups.length} parts.`);
    for (const [i, group] of groups.entries()) {
      const what = split ? `part ${i + 1} of ${groups.length} of the Instagram version` : 'the Instagram version';
      log(`Making ${what} (4:5)...`);
      try {
        const one = await produce(group, split ? `${safe} Instagram part ${i + 1}.mp4` : `${safe} Instagram.mp4`, 'portrait',
          { fill: 'crop', intro: i ? '' : intro, outro: i === groups.length - 1 ? outro : '' }, `making ${what}`, 0.88 + (0.04 * i) / groups.length, 0.88 + (0.04 * (i + 1)) / groups.length);
        one.drop();
        made.push({ drive_link: D.fileLink(one.id), seconds: Math.round(one.seconds), ...(split && { part: i + 1 }) });
      } catch (e) { log(`Warning: ${what} failed and was skipped: ${e.message}`); }
    }
    if (made.length) insta = { ...made[0], ...(split && { parts: made }) };
  }

  // Shorts: tall cuts made from runs of the video's own parts, with the same voiceover.
  const shorts = [];
  if (wantedShorts) {
    const groups = T.shortGroups(parts, T.SHORT_MAX_SECONDS).slice(0, wantedShorts);
    if (!groups.length) log(`No Shorts: the video has no run of parts between 8 and ${T.SHORT_MAX_SECONDS} seconds.`);
    const titles = await W.shortTitles(title, groups.map((group) => group.map((p) => p.narration || p.said || '').join(' ')), log);
    for (const [i, group] of groups.entries()) {
      const doing = `making Short ${i + 1} of ${groups.length}`, from = 0.92 + (0.07 * i) / groups.length;
      log(`Making Short ${i + 1} of ${groups.length}: ${titles[i]}`);
      try {
        const one = await produce(group, `${safe} Short ${i + 1}.mp4`, 'vertical', { fill: 'crop' }, doing, from, from + 0.07 / groups.length);
        const link = await toYouTube(one.blob, `${titles[i].slice(0, 85)} #Shorts`, String(script.description || ''), null, doing, from);
        one.drop();
        shorts.push({ title: titles[i], drive_link: D.fileLink(one.id), youtube_link: link, seconds: Math.round(one.seconds) });
      } catch (e) { log(`Warning: Short ${i + 1} failed and was skipped: ${e.message}`); }
    }
  }

  report('finishing up', 0.99);
  const { hashtags, thumbnail_text_ideas, thumbnail_prompts, playlist_title } = script;
  await D.writeJson('result.json', { drive_link: D.fileLink(main.id), youtube_link: youtube, minutes: Math.round(main.seconds / 6) / 10, seconds: Math.round(main.seconds),
    shorts, instagram: insta, thumbnail_link: D.fileLink(thumbId), publish_at: youtube ? publishAt : '', title, hashtags, thumbnail_text_ideas, thumbnail_prompts, playlist_title, description }, project.id);
  // A re-edit replaces the video it was made from: the old files go to the trash only now the new ones are saved.
  for (const old of settings.replaces || []) await D.trash(old).catch((e) => log(`Warning: couldn't remove an old copy: ${e.message}`));
  await D.postJson(`${D.DRIVE}/${project.id}?addParents=${F.Processed}&removeParents=${F.Inbox}`, {}, 'PATCH');
}

// Signing out: nothing more is started or kept, and closing the page needs no warning.
export function stop() { mine.clear(); files.clear(); recordings.clear(); }
