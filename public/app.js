import { OWNER, MORE_PROJECTS, LINKS, REFERRALS, DISCLOSURE, SUPPORT_EMAIL } from './referrals.js';
import { icon } from './icons.js';
import { STYLES } from './styles-data.js';
import { getUser, signIn, signOut, ensureToken, loadSettings, saveSettings, hasDrive, tokenValid } from './auth.js';
import { pickDriveMedia, downloadDriveFile } from './drive-pick.js';
import { pickPhotosItems, downloadPhotosItem } from './photos-pick.js';

const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v);
  }
  kids.forEach((c) => n.append(c));
  return n;
};
const state = { ffmpeg: null, clips: [], moments: [], busy: false, lastUrls: [], picked: [], style: 'general', format: 'horizontal', pendingVoice: '' };
const FORMATS = {
  horizontal: { ratio: '16:9', use: 'YouTube (widescreen)', w: 30, h: 18, dims: [1280, 720] },
  portrait: { ratio: '4:5', use: 'Instagram feed', w: 20, h: 25, dims: [720, 900] },
  shorts: { ratio: '9:16', use: 'Shorts, Reels, TikTok', w: 16, h: 28, dims: [720, 1280] },
};
const LIMITS = { clips: 20, totalBytes: 800e6, proxyBytes: 14e6 };

// ---------- referrals / links ----------
function refLink(r) {
  return el('a', { href: r.url, target: '_blank', rel: 'sponsored noopener noreferrer', text: r.name });
}
function refCard(r, text) {
  return el('div', { class: 'referral' }, refLink(r), el('span', { text: ' - ' + text }));
}
function enabled(placement) {
  return REFERRALS.filter((r) => r.enabled && r.url && r.placements.includes(placement));
}
function initLinks() {
  $('disclosure').textContent = DISCLOSURE;
  $('geminiLink').href = LINKS.geminiKey;
  $('musicLink').href = LINKS.pixabayMusic;
  $('owner').href = OWNER.url;
  $('owner').textContent = OWNER.name;
  const eleven = REFERRALS.find((r) => r.id === 'elevenlabs' && r.enabled);
  if (eleven) {
    $('elevenHelp').append('Get a key at ', refLink(eleven), ' (Profile > API keys).');
  }
  const setup = $('referral-setup');
  enabled('setup').forEach((r) => r.setup && setup.append(refCard(r, r.setup)));
  const tools = enabled('tools');
  if (tools.length) {
    $('tools').classList.remove('hidden');
    tools.forEach((r) => $('tools-list').append(refCard(r, r.tools || '')));
  }
  if (MORE_PROJECTS.length) {
    $('makers').classList.remove('hidden');
    $('moreCard').classList.remove('hidden');
    $('loginMakers').classList.remove('hidden');
    MORE_PROJECTS.forEach((p) => {
      $('more-grid').append(el('a', { class: 'more-tile', href: p.url, target: '_blank', rel: 'noopener noreferrer' }, el('b', { text: p.name }), el('span', { class: 'muted', text: p.blurb || '' }), el('span', { class: 'go', text: 'Visit \u2192' })));
    });
    const ll = $('login-makers-list');
    MORE_PROJECTS.forEach((p, i) => {
      if (i) ll.append(' \u00b7 ');
      ll.append(el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer', text: p.name }));
    });
    const list = $('makers-list');
    MORE_PROJECTS.forEach((p, i) => {
      if (i) list.append(' \u00b7 ');
      list.append(el('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer', text: p.name }));
    });
  }
}
function showQuotaReferral() {
  const box = $('referral-quota');
  box.replaceChildren();
  enabled('quota').forEach((r) => r.quota && box.append(refCard(r, r.quota)));
  if (box.children.length) box.classList.remove('hidden');
}

// ---------- keys (browser only) ----------
const KEYS = { geminiKey: 'vm_gemini', elevenKey: 'vm_eleven', geminiModel: 'vm_model', voice: 'vm_voice' };
// Each service has its own "remember on this device" box, so the two keys are stored independently.
const GROUPS = { gemini: { remember: 'rememberGemini', ids: ['geminiKey', 'geminiModel'] }, eleven: { remember: 'rememberEleven', ids: ['elevenKey', 'voice'] } };
function loadSaved() {
  try {
    for (const g of Object.values(GROUPS)) {
      const useLocal = !!localStorage.getItem(KEYS[g.ids[0]]);
      $(g.remember).checked = useLocal;
      const s = useLocal ? localStorage : sessionStorage;
      for (const id of g.ids) {
        const v = s.getItem(KEYS[id]);
        if (v && id !== 'voice') $(id).value = v;
      }
    }
  } catch { /* storage blocked: fine */ }
}
function saveKeys() {
  try {
    for (const g of Object.values(GROUPS)) {
      const s = $(g.remember).checked ? localStorage : sessionStorage;
      const other = s === localStorage ? sessionStorage : localStorage;
      for (const id of g.ids) {
        other.removeItem(KEYS[id]);
        const v = $(id).value.trim();
        if (id === 'voice' && !v) continue; // keep the remembered voice until voices load
        s.setItem(KEYS[id], v);
      }
    }
  } catch { /* ignore */ }
}

// ---------- helpers ----------
function setProgress(pct, title, sub, st = 'busy') {
  const box = $('progStatus'); if (!box) return;
  box.dataset.state = st;
  $('progTitle').textContent = title; $('progSub').textContent = sub || '';
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  $('progBar').style.width = p + '%'; $('progPct').textContent = p + '%';
  $('progTrack').setAttribute('aria-valuenow', String(p));
  $('progTrack').dataset.state = st;
}
function progressFrom(m) {
  let x;
  if ((x = /^Item (\d+)\/(\d+)/.exec(m))) { const i = +x[1], n = +x[2]; setProgress(5 + ((i - 1) / n) * 65, `Looking at item ${i} of ${n}`, 'Gemini is picking the best moments.', 'busy'); }
  else if (/^Loading video engine/.test(m)) setProgress(3, 'Loading video engine', 'About 30 MB, first time only.', 'busy');
  else if (/^Gemini is busy/.test(m)) $('progSub').textContent = m;
  else if (/^Writing your script/.test(m)) setProgress(80, 'Writing your script', 'Almost there.', 'busy');
  else if (/^Script ready/.test(m)) setProgress(100, 'Script ready', 'Review it below, then press Render.', 'ok');
  else if ((x = /^Segment (\d+)\/(\d+)/.exec(m))) { const i = +x[1], n = +x[2]; setProgress(5 + ((i - 1) / n) * 80, `Building segment ${i} of ${n}`, /narration/.test(m) ? 'Recording the voice.' : 'Building the scene.', 'busy'); }
  else if (/^Joining/.test(m)) setProgress(88, 'Joining segments', '', 'busy');
  else if (/^Mixing/.test(m)) setProgress(94, 'Mixing in your music', '', 'busy');
  else if (/^Done!/.test(m)) setProgress(100, 'Your video is ready', 'Download it below.', 'done');
  else if (/^Error:/.test(m)) { const b = $('progStatus'); if (b) { b.dataset.state = 'error'; $('progTitle').textContent = 'Something went wrong'; $('progSub').textContent = m.replace(/^Error:\s*/, ''); $('progTrack').dataset.state = 'error'; } }
  else if (/^(Downloading|Skipped|Added|No new)/.test(m)) $('progSub').textContent = m;
}
const log = (m) => { progressFrom(m); const l = $('log'); l.textContent += m + '\n'; l.scrollTop = l.scrollHeight; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PHOTO_EXT = /\.(jpe?g|png|webp)$/i, VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i, HEIC_EXT = /\.(heic|heif)$/i;
function kindOf(f) {
  if (/^image\/hei[cf]/.test(f.type) || HEIC_EXT.test(f.name)) return 'heic';
  if (/^image\/(jpeg|png|webp)$/.test(f.type) || PHOTO_EXT.test(f.name)) return 'photo';
  if (/^video\//.test(f.type) || VIDEO_EXT.test(f.name)) return 'video';
  return '';
}
// Decodes a photo (respecting phone rotation) and re-encodes it as a JPEG no larger than maxDim.
async function prepPhoto(file, maxDim) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`Could not read ${file.name}. Use a JPG, PNG or WebP photo.`); }
  const sc = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
  const w = Math.max(2, Math.round(bmp.width * sc)), h = Math.max(2, Math.round(bmp.height * sc));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88));
  if (!blob) throw new Error(`Could not read ${file.name}. Use a JPG, PNG or WebP photo.`);
  return new Uint8Array(await blob.arrayBuffer());
}
function extOf(name) { const m = /\.([a-z0-9]{2,4})$/i.exec(name); return m ? m[1].toLowerCase() : 'mp4'; }
function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function parseTime(t) {
  if (typeof t === 'number') return t;
  const p = String(t).trim().split(':').map(Number);
  if (p.some((x) => !Number.isFinite(x))) return NaN;
  return p.reduce((a, x) => a * 60 + x, 0);
}
function fmt(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }
function setBusy(b) { state.busy = b; ['analyze', 'render', 'geminiSave', 'elevenSave', 'srcDrive', 'srcPhotos', 'addMoreDevice', 'addMoreDrive', 'addMorePhotos'].forEach((id) => ($(id).disabled = b)); }

// ---------- ffmpeg.wasm ----------
async function getFFmpeg() {
  if (state.ffmpeg) return state.ffmpeg;
  if (!window.FFmpegWASM) throw new Error('Video engine failed to load. Refresh the page.');
  const ff = new window.FFmpegWASM.FFmpeg();
  log('Loading video engine (about 30 MB, first time only)...');
  await ff.load({ coreURL: '/vendor/core/ffmpeg-core.js', wasmURL: '/vendor/core/ffmpeg-core.wasm' });
  state.ffmpeg = ff;
  return ff;
}
async function makeProxy(clip, i) {
  const ff = await getFFmpeg();
  await ff.writeFile(clip.name, await window.FFmpegUtil.fetchFile(clip.file));
  const out = `p${i}.mp4`;
  const code = await ff.exec(['-i', clip.name, '-vf', 'scale=-2:360,fps=4', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '35', out]);
  if (code !== 0) throw new Error(`Could not read ${clip.file.name}. Try converting it to H.264 MP4 first.`);
  const data = await ff.readFile(out);
  await ff.deleteFile(out);
  return data;
}

// ---------- Gemini ----------
async function gemini(parts) {
  const key = $('geminiKey').value.trim();
  const model = $('geminiModel').value.trim() || 'gemini-2.5-flash';
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.7 } }),
    });
    if ((r.status === 429 || r.status === 503) && attempt < 2) { log('Gemini is busy, retrying...'); await sleep(4000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error(`Gemini error ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    const txt = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    return JSON.parse(txt.replace(/^```json\s*|```\s*$/g, '').trim());
  }
}
const PHOTO_PROMPT = 'This is one photo from a personal vlog. Return JSON: {"what": string}. "what" is one plain sentence describing what is visible.';
const ANALYZE_PROMPT = 'This is a low-resolution silent copy of one clip from a personal vlog. Return JSON: {"summary": string, "moments": [{"start": "MM:SS", "end": "MM:SS", "what": string}]}. Pick the 1 to 4 most interesting, non-overlapping moments, each 3 to 15 seconds long. Times must be inside the clip. "what" is one plain sentence describing what is visible.';

async function analyze() {
  const files = [...state.picked];
  if (!$('geminiKey').value.trim()) throw new Error('Add your Gemini key first (Your Keys > Save & verify).');
  if (!keyOk.gemini && !(await checkKey('gemini'))) throw new Error('Your Gemini key could not be verified. See the message under Your Keys.');
  if (!files.length) throw new Error('Choose at least one video or photo.');
  if (files.length > LIMITS.clips) throw new Error(`Please use ${LIMITS.clips} items or fewer.`);
  if (files.reduce((a, f) => a + f.size, 0) > LIMITS.totalBytes) throw new Error('Footage is over about 800 MB. Trim or pick fewer clips; browsers run out of memory beyond that.');
  saveKeys();
  $('log').textContent = '';
  state.clips = files.map((f, i) => ({ file: f, photo: kindOf(f) === 'photo', name: `in${i}.${extOf(f.name)}` }));
  const [fw, fh] = FORMATS[state.format].dims;
  state.moments = [];
  for (let i = 0; i < state.clips.length; i++) {
    const c = state.clips[i];
    log(`Item ${i + 1}/${files.length}: preparing ${c.file.name}`);
    if (c.photo) {
      c.bytes = await prepPhoto(c.file, Math.min(1920, Math.max(fw, fh)));
      log('Gemini is looking at it...');
      const res = await gemini([{ inline_data: { mime_type: 'image/jpeg', data: toB64(c.bytes) } }, { text: PHOTO_PROMPT }]);
      state.moments.push({ id: `c${i}m0`, clip: i, start: 0, end: 4, what: String(res.what || 'A photo.'), photo: true });
      continue;
    }
    const proxy = await makeProxy(c, i);
    if (proxy.length > LIMITS.proxyBytes) throw new Error(`${c.file.name} is too long to analyze. Trim it to a few minutes.`);
    log('Gemini is watching it...');
    const res = await gemini([{ inline_data: { mime_type: 'video/mp4', data: toB64(proxy) } }, { text: ANALYZE_PROMPT }]);
    (res.moments || []).forEach((m, j) => {
      const s = parseTime(m.start), e = parseTime(m.end);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) state.moments.push({ id: `c${i}m${j}`, clip: i, start: s, end: e, what: String(m.what || '') });
    });
  }
  if (!state.moments.length) throw new Error('Gemini did not find usable moments. Try different clips or photos.');
  log('Writing your script...');
  const catalog = state.moments.map((m) => `${m.id} | ${m.photo ? `photo "${state.clips[m.clip].file.name}"` : `clip "${state.clips[m.clip].file.name}" ${fmt(m.start)}-${fmt(m.end)}`} | ${m.what}`).join('\n');
  const words = Math.round(Number($('length').value || 60) * 2.5);
  const prompt = `You write narration for a personal vlog. Video style: ${STYLES[state.style].guide} Tone: ${$('tone').value}. Topic notes from the creator: ${$('topic').value.trim() || '(none)'}.\nAvailable moments:\n${catalog}\n\nReturn JSON: {"title": string, "description": string, "segments": [{"moment": string, "narration": string}]}.\nRules: first person, spoken style, about ${words} words of narration in total; use each moment at most once; the moments are listed in the order the creator arranged their clips and photos, so keep that order (moments from the same clip stay in time order) unless the story clearly cannot work that way; 1 to 3 sentences per segment; narration is only the words to be spoken (no emojis, no stage directions); only describe what the moment descriptions support.`;
  const plan = await gemini([{ text: prompt }]);
  const segs = (plan.segments || []).filter((s) => state.moments.some((m) => m.id === s.moment) && String(s.narration || '').trim());
  if (!segs.length) throw new Error('The script came back empty. Try again.');
  showPlan(plan.title, plan.description, segs);
  log('Script ready. Review it below, then render.');
}
function showPlan(title, desc, segs) {
  $('title').value = $('vName').value.trim() || title || '';
  $('desc').value = desc || '';
  const box = $('segments');
  box.replaceChildren();
  segs.forEach((s) => {
    const m = state.moments.find((x) => x.id === s.moment);
    const del = el('button', { type: 'button', text: 'Remove' });
    const ta = el('textarea', { rows: '3' });
    ta.value = String(s.narration).trim();
    const row = el('div', { class: 'seg', 'data-moment': m.id }, el('div', { class: 'meta' }, el('span', { text: m.photo ? `${state.clips[m.clip].file.name} (photo): ${m.what}` : `${state.clips[m.clip].file.name} ${fmt(m.start)}-${fmt(m.end)}: ${m.what}` }), del), ta);
    del.addEventListener('click', () => row.remove());
    box.append(row);
  });
  $('step-script').classList.remove('hidden');
  $('step-script').scrollIntoView({ behavior: 'smooth' });
}

// The voice choice follows the ElevenLabs card's own "remember" box.
const store = () => ($('rememberEleven').checked ? localStorage : sessionStorage);

// ---------- ElevenLabs ----------
// Turns an ElevenLabs error response into a plain-English message.
async function elevenError(r, text) {
  let status = '', detail = '', d0 = null;
  try {
    const j = JSON.parse(text ?? await r.clone().text());
    const d = j.detail;
    d0 = d;
    status = (d && d.status) || '';
    detail = (d && d.message) || (typeof d === 'string' ? d : '');
  } catch { /* not JSON */ }
  if (status === 'missing_permissions') return 'This ElevenLabs key is valid but restricted. In ElevenLabs, edit the key and set "Text to Speech" to Access and "Voices" to Read, or create a key with no restrictions.';
  if (r.status === 401 && /quota|credit|limit/i.test(status + detail)) return 'Your ElevenLabs plan is out of credits.';
  if (r.status === 401) return 'ElevenLabs did not accept this key. Copy it again from your ElevenLabs profile (API keys).';
  if (r.status === 429) return 'ElevenLabs says too many requests right now. Wait a minute and try again.';
  const more = detail || (Array.isArray(d0) ? d0.map((x) => x && x.msg).filter(Boolean).join('; ') : '');
  return `ElevenLabs error ${r.status}${more ? `: ${String(more).slice(0, 160)}` : '.'} Try Save & verify again, and if it keeps happening check the key under ElevenLabs > API keys.`;
}
async function verifyEleven() {
  const key = $('elevenKey').value.trim();
  if (!key) throw new Error('Paste your ElevenLabs key first.');
  const headers = { 'xi-api-key': key };
  // /v2/voices is the current endpoint (the old /v1/voices stops working on accounts with 500+ voices).
  const voices = [];
  let token = '', ok = false;
  for (let page = 0; page < 10; page++) {
    const u = new URL('https://api.elevenlabs.io/v2/voices');
    u.search = new URLSearchParams({ page_size: '100', include_total_count: 'false', ...(token ? { next_page_token: token } : {}) });
    const r = await fetch(u, { headers });
    if (!r.ok) {
      if (page === 0 && [404, 405].includes(r.status)) break; // fall back to the old endpoint below
      throw new Error(await elevenError(r));
    }
    ok = true;
    const j = await r.json();
    voices.push(...(j.voices || []));
    if (!j.has_more || !j.next_page_token) break;
    token = j.next_page_token;
  }
  if (!ok) {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers });
    if (!r.ok) throw new Error(await elevenError(r));
    voices.push(...((await r.json()).voices || []));
  }
  const sel = $('voice');
  sel.replaceChildren();
  voices.forEach((v) => sel.append(el('option', { value: v.voice_id, text: v.name })));
  if (!sel.options.length) sel.append(el('option', { value: '', text: 'No voices on this account' }));
  try { const saved = store().getItem(KEYS.voice); if (saved) sel.value = saved; } catch { /* ignore */ }
  if (state.pendingVoice && [...sel.options].some((o) => o.value === state.pendingVoice)) sel.value = state.pendingVoice;
  return '';
}

// Checks the Gemini key, and that the chosen model still exists. If Google has retired the model, it
// switches to the newest Gemini Flash model the key can use.
async function verifyGemini() {
  const key = $('geminiKey').value.trim();
  if (!key) throw new Error('Paste your Gemini key first.');
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
  if ([400, 401, 403].includes(r.status)) throw new Error('Google did not accept this Gemini key. Copy it again from Google AI Studio (aistudio.google.com/apikey).');
  if (!r.ok) throw new Error(`Could not check the key (Gemini error ${r.status}). Try again in a moment.`);
  const names = ((await r.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => String(m.name).replace(/^models\//, ''));
  const want = $('geminiModel').value.trim() || 'gemini-2.5-flash';
  if (!names.length || names.includes(want)) return '';
  const flash = names.filter((n) => /^gemini-\d+(\.\d+)?-flash$/.test(n)).sort((a, b) => parseFloat(b.slice(7)) - parseFloat(a.slice(7)));
  if (!flash.length) throw new Error(`Your key works, but the model "${want}" is not available to it. Enter a model name under Advanced.`);
  $('geminiModel').value = flash[0];
  $('geminiModel').dispatchEvent(new Event('change'));
  return `The model "${want}" is no longer available, so VlogMe switched to ${flash[0]}.`;
}

// ---------- key check UI ----------
const keyOk = { gemini: false, eleven: false };
function keyMsg(which, text, bad = false) {
  const m = $(which + 'Msg');
  m.textContent = text || '';
  m.classList.toggle('err', !!bad);
}
function showKeyState(which, ok, detail = '') {
  keyOk[which] = ok;
  $(which + 'Edit').classList.toggle('hidden', ok);
  $(which + 'Ok').classList.toggle('hidden', !ok);
  $(which + 'OkText').textContent = detail;
  if (which === 'eleven') $('voiceField').classList.toggle('hidden', !ok);
}
// quiet = automatic check on page load: do not complain if the network is down.
async function checkKey(which, quiet = false) {
  const btn = $(which + 'Save');
  const wasDisabled = btn.disabled;
  btn.disabled = true;
  keyMsg(which, 'Checking...');
  try {
    const note = await (which === 'gemini' ? verifyGemini() : verifyEleven());
    saveKeys();
    const k = $(which + 'Key').value.trim();
    showKeyState(which, true, k.length > 4 ? `Key ending in ${k.slice(-4)}` : '');
    keyMsg(which, note);
    return true;
  } catch (e) {
    showKeyState(which, false);
    const network = e instanceof TypeError;
    if (quiet && network) keyMsg(which, '');
    else keyMsg(which, network ? `Could not reach ${which === 'gemini' ? 'Google Gemini' : 'ElevenLabs'}. Check your connection or ad blocker and try again.` : (e.message || String(e)), true);
    // A restricted ElevenLabs key: open the "how do I get a key" note so the fix is right there.
    if (which === 'eleven' && !network && /restricted/.test(e.message || '')) $('elevenGuide').open = true;
    return false;
  } finally { btn.disabled = wasDisabled; }
}
let keysAutoChecked = false;
function autoCheckKeys() {
  if (keysAutoChecked) return;
  keysAutoChecked = true;
  if ($('geminiKey').value.trim()) checkKey('gemini', true);
  if ($('elevenKey').value.trim()) checkKey('eleven', true);
}
function initKeyUi() {
  ['gemini', 'eleven'].forEach((w) => {
    $(w + 'Save').addEventListener('click', () => checkKey(w));
    $(w + 'Key').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); checkKey(w); } });
    $(w + 'Change').addEventListener('click', () => { showKeyState(w, false); keyMsg(w, ''); $(w + 'Key').focus(); });
  });
  Object.values(GROUPS).forEach((g) => $(g.remember).addEventListener('change', () => { if ($('geminiKey').value.trim() || $('elevenKey').value.trim()) saveKeys(); }));
}
async function tts(text, prev, next) {
  const voice = $('voice').value;
  if (!voice) throw new Error('Load your voices and pick one first.');
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': $('elevenKey').value.trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2', previous_text: prev || undefined, next_text: next || undefined }),
  });
  if (!r.ok) {
    const body = await r.text();
    const e = new Error(`ElevenLabs error ${r.status}: ${body.slice(0, 200)}`);
    e.quota = [402, 429].includes(r.status) || /quota|limit|credit/i.test(body);
    if (r.status === 401 && !e.quota) e.message = await elevenError(r, body);
    throw e;
  }
  return new Uint8Array(await r.arrayBuffer());
}
async function audioDuration(u8) {
  const ctx = new AudioContext();
  try { return (await ctx.decodeAudioData(u8.slice().buffer)).duration; } finally { ctx.close(); }
}

// ---------- render ----------
function srtTime(t) {
  const ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(ms % 1000, 3)}`;
}
function buildSrt(items) {
  let n = 1, t = 0, out = '';
  for (const it of items) {
    const words = it.text.split(/\s+/).filter(Boolean);
    const chunks = [];
    for (let i = 0; i < words.length; i += 7) chunks.push(words.slice(i, i + 7).join(' '));
    const each = it.dur / Math.max(chunks.length, 1);
    chunks.forEach((c, i) => { out += `${n++}\n${srtTime(t + i * each)} --> ${srtTime(t + (i + 1) * each)}\n${c}\n\n`; });
    t += it.dur;
  }
  return out;
}
async function render() {
  const rows = [...$('segments').children].map((r) => ({ moment: state.moments.find((m) => m.id === r.dataset.moment), text: r.querySelector('textarea').value.trim() })).filter((r) => r.moment && r.text);
  if (!rows.length) throw new Error('No segments to render.');
  if (!$('elevenKey').value.trim()) throw new Error('Add your ElevenLabs key first (Your Keys > Save & verify).');
  if (!keyOk.eleven && !(await checkKey('eleven'))) throw new Error('Your ElevenLabs key could not be verified. See the message under Your Keys.');
  saveKeys();
  const ff = await getFFmpeg();
  const [W, H] = FORMATS[state.format].dims;
  const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=60`;
  const items = [];
  let list = '';
  for (let i = 0; i < rows.length; i++) {
    const { moment, text } = rows[i];
    log(`Segment ${i + 1}/${rows.length}: recording narration...`);
    let audio;
    try { audio = await tts(text, rows[i - 1]?.text, rows[i + 1]?.text); }
    catch (e) { if (e.quota) showQuotaReferral(); throw e; }
    const dur = await audioDuration(audio);
    await ff.writeFile(`a${i}.mp3`, audio);
    let code;
    if (moment.photo) {
      log(`Segment ${i + 1}/${rows.length}: building photo scene (${dur.toFixed(1)}s)...`);
      await ff.writeFile(`ph${i}.jpg`, state.clips[moment.clip].bytes);
      const n = Math.max(1, Math.round(dur * 30));
      // A slow zoom (Ken Burns) so a still photo feels alive. If that filter fails, fall back to a still.
      const pvf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,zoompan=z='1+0.08*on/${n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,format=yuv420p`;
      const still = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p`;
      for (const f of [pvf, still]) {
        code = await ff.exec(['-framerate', '30', '-loop', '1', '-i', `ph${i}.jpg`, '-i', `a${i}.mp3`, '-t', dur.toFixed(2), '-vf', f, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2', `s${i}.mp4`]);
        if (code === 0) break;
      }
      await ff.deleteFile(`ph${i}.jpg`);
    } else {
      log(`Segment ${i + 1}/${rows.length}: cutting video (${dur.toFixed(1)}s)...`);
      code = await ff.exec(['-ss', String(moment.start), '-i', state.clips[moment.clip].name, '-i', `a${i}.mp3`, '-t', dur.toFixed(2), '-vf', vf, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2', `s${i}.mp4`]);
    }
    if (code !== 0) throw new Error(`Rendering segment ${i + 1} failed.`);
    await ff.deleteFile(`a${i}.mp3`);
    list += `file 's${i}.mp4'\n`;
    items.push({ text, dur });
  }
  log('Joining segments...');
  await ff.writeFile('list.txt', list);
  if (await ff.exec(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'joined.mp4']) !== 0) throw new Error('Joining failed.');
  let finalName = 'joined.mp4';
  const music = $('music').files[0];
  if (music) {
    log('Mixing in your music...');
    const mname = `music.${extOf(music.name)}`;
    await ff.writeFile(mname, await window.FFmpegUtil.fetchFile(music));
    const code = await ff.exec(['-i', 'joined.mp4', '-stream_loop', '-1', '-i', mname, '-filter_complex', '[1:a]volume=0.12[m];[0:a][m]amix=inputs=2:duration=first,volume=1.6[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', 'final.mp4']);
    if (code === 0) finalName = 'final.mp4'; else log('Music mix failed; using narration only.');
  }
  const data = await ff.readFile(finalName);
  state.lastUrls.forEach((u) => URL.revokeObjectURL(u));
  const vUrl = URL.createObjectURL(new Blob([data], { type: 'video/mp4' }));
  const sUrl = URL.createObjectURL(new Blob([buildSrt(items)], { type: 'text/plain' }));
  state.lastUrls = [vUrl, sUrl];
  $('player').src = vUrl;
  $('dlVideo').href = vUrl;
  $('dlSrt').href = sUrl;
  $('step-result').classList.remove('hidden');
  $('step-result').scrollIntoView({ behavior: 'smooth' });
  log('Done! Download your video below.');
}

// ---------- page UI (design ported from VlogMe) ----------
function drawStyles() {
  $('styles').replaceChildren(...Object.entries(STYLES).map(([key, s]) => {
    const tile = el('button', { type: 'button', class: 'tile-btn', 'aria-pressed': String(state.style === key) });
    tile.style.background = `linear-gradient(160deg, hsl(${s.hue} 70% 45%), hsl(${(s.hue + 40) % 360} 65% 18%))`;
    const img = el('img', { class: 'photo', src: `/styles/${key}.jpg`, alt: '' });
    img.addEventListener('load', () => tile.classList.add('has-img'));
    img.addEventListener('error', () => img.remove());
    tile.append(img, el('span', { class: 'pic', 'aria-hidden': 'true', text: s.emoji }), el('span', { class: 'cap', text: s.label }));
    tile.addEventListener('click', () => { state.style = key; drawStyles(); queueSave(); });
    return tile;
  }));
  const label = STYLES[state.style].label;
  $('inspire').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(label + ' vlog');
  $('inspireText').textContent = `See what popular ${label} videos look like on YouTube.`;
}
function drawFormats() {
  $('formats').replaceChildren(...Object.entries(FORMATS).map(([key, f]) => {
    const shape = el('span', { class: 'shape' });
    shape.style.width = f.w + 'px';
    shape.style.height = f.h + 'px';
    const b = el('button', { type: 'button', class: 'format', 'aria-pressed': String(state.format === key) }, shape, el('div', {}, el('b', { text: f.ratio }), el('small', { text: f.use })));
    b.addEventListener('click', () => { state.format = key; drawFormats(); queueSave(); });
    return b;
  }));
}
// Small preview frame for each added clip, grabbed in the browser (nothing is uploaded).
const thumbCache = new WeakMap();
function makeThumb(file) {
  if (thumbCache.has(file)) return thumbCache.get(file);
  if (kindOf(file) === 'photo') {
    const p = (async () => {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const w = 160, h = Math.max(1, Math.round((w * bmp.height) / bmp.width));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(bmp, 0, 0, w, h);
        bmp.close?.();
        return c.toDataURL('image/jpeg', 0.7);
      } catch { return null; }
    })();
    thumbCache.set(file, p);
    return p;
  }
  const p = new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let done = false;
    const end = (val) => { if (done) return; done = true; clearTimeout(timer); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); resolve(val); };
    const timer = setTimeout(() => end(null), 10000);
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onerror = () => end(null);
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => {
      try {
        const w = 160, h = Math.max(1, Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16)));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(v, 0, 0, w, h);
        end(c.toDataURL('image/jpeg', 0.7));
      } catch { end(null); }
    };
    v.src = url;
  });
  thumbCache.set(file, p);
  return p;
}
function moveFile(from, to, focusSel) {
  if (to < 0 || to >= state.picked.length || from === to) return;
  const [f] = state.picked.splice(from, 1);
  state.picked.splice(to, 0, f);
  drawFiles();
  const row = $('files').children[to];
  const btn = row && row.querySelector(focusSel);
  (btn && !btn.disabled ? btn : row?.querySelector('.grip'))?.focus();
}
// Drag a row by its handle (mouse, pen or touch). The DOM is reordered live; the new order is committed on release.
function startDrag(e, li) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  const ul = $('files'), grip = e.currentTarget;
  const natTop = () => { const t = li.style.transform; li.style.transform = ''; const top = li.getBoundingClientRect().top; li.style.transform = t; return top; };
  const grab = e.clientY - natTop();
  let y = e.clientY, raf = 0, over = false;
  try { grip.setPointerCapture(e.pointerId); } catch { /* synthetic or already-ended pointer: dragging still works on the handle */ }
  li.classList.add('dragging');
  const place = () => { li.style.transform = `translateY(${y - grab - natTop()}px)`; };
  const frame = () => {
    const box = ul.getBoundingClientRect();
    if (y < box.top + 36) ul.scrollTop -= 14; else if (y > box.bottom - 36) ul.scrollTop += 14;
    place();
    const mid = y - grab + li.offsetHeight / 2;
    const prev = li.previousElementSibling, next = li.nextElementSibling;
    if (prev && mid < prev.getBoundingClientRect().top + prev.offsetHeight / 2) { ul.insertBefore(li, prev); place(); }
    else if (next && mid > next.getBoundingClientRect().top + next.offsetHeight / 2) { ul.insertBefore(li, next.nextSibling); place(); }
    if (!over) raf = requestAnimationFrame(frame);
  };
  // Listen on window: moving the row in the DOM drops pointer capture, so the handle itself can miss pointerup.
  const move = (ev) => { if (ev.pointerId === e.pointerId) y = ev.clientY; };
  const end = (ev) => {
    if (ev && ev.pointerId !== e.pointerId) return;
    over = true; cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    li.classList.remove('dragging'); li.style.transform = '';
    state.picked = [...ul.children].map((x) => x._file);
    drawFiles();
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  raf = requestAnimationFrame(frame);
}
function drawFiles() {
  const n = state.picked.length;
  $('files').replaceChildren(...state.picked.map((f, i) => {
    const rm = el('button', { type: 'button', class: 'x', 'aria-label': `Remove ${f.name}` });
    rm.append(icon('x'));
    rm.addEventListener('click', () => { state.picked.splice(i, 1); drawFiles(); });
    const th = el('span', { class: 'thumb', 'aria-hidden': 'true' });
    th.append(icon(kindOf(f) === 'photo' ? 'image' : 'video'));
    makeThumb(f).then((u) => { if (u && th.isConnected) { const im = el('img', { alt: '' }); im.src = u; th.replaceChildren(im); } });
    const grip = el('button', { type: 'button', class: 'grip', title: 'Drag to reorder', 'aria-label': `Reorder ${f.name}. Drag, or press the up and down arrow keys.`, text: '\u22EE\u22EE' });
    const up = el('button', { type: 'button', class: 'mv mv-up', 'aria-label': `Move ${f.name} up`, text: '\u25B2' });
    const down = el('button', { type: 'button', class: 'mv mv-down', 'aria-label': `Move ${f.name} down`, text: '\u25BC' });
    up.disabled = i === 0; down.disabled = i === n - 1;
    up.addEventListener('click', () => moveFile(i, i - 1, '.mv-up'));
    down.addEventListener('click', () => moveFile(i, i + 1, '.mv-down'));
    grip.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') { e.preventDefault(); moveFile(i, i - 1, '.grip'); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); moveFile(i, i + 1, '.grip'); }
    });
    const li = el('li', {}, el('span', { class: 'pos', text: String(i + 1) }), grip, th, el('b', { class: 'fname', text: f.name }), el('small', { class: 'muted', text: `${kindOf(f) === 'photo' ? 'Photo' : 'Video'} · ${(f.size / 1e6).toFixed(1)} MB` }), up, down, rm);
    li._file = f;
    grip.addEventListener('pointerdown', (e) => startDrag(e, li));
    return li;
  }));
  $('addMore').hidden = n === 0;
  $('orderHint').hidden = n < 2;
}
function addFiles(list) {
  for (const f of list) {
    const k = kindOf(f);
    if (k === 'heic') { log(`Skipped ${f.name}: HEIC photos are not supported yet. Export it as a JPG first.`); continue; }
    if (!k) continue;
    if (state.picked.length >= LIMITS.clips) { log(`Skipped ${f.name}: ${LIMITS.clips} items is the limit.`); continue; }
    if (!state.picked.some((p) => p.name === f.name && p.size === f.size)) state.picked.push(f);
  }
  drawFiles();
}
// Downloads items the user picked from Google (Drive or Photos) and adds them to the list.
// The progress bar fills across all of the picked items.
async function importRemote(items, download, source) {
  if (!items.length) return;
  let total = state.picked.reduce((a, f) => a + f.size, 0);
  let added = 0;
  const n = items.length;
  setProgress(0, `Adding from ${source}`, `${n} item${n === 1 ? '' : 's'} to download`, 'busy');
  for (let k = 0; k < n; k++) {
    const d = items[k];
    if (state.picked.length >= LIMITS.clips) { log(`Skipped ${d.name}: ${LIMITS.clips} items is the limit.`); continue; }
    if (d.size && total + d.size > LIMITS.totalBytes) { log(`Skipped ${d.name}: footage would go over about 800 MB.`); continue; }
    log(`Downloading ${d.name} from ${source}...`);
    let last = -1;
    const f = await download(d, (got, all) => {
      const within = all ? got / all : 0;
      const pct = Math.floor(((k + within) / n) * 100);
      if (pct !== last) { last = pct; setProgress(pct, `Adding from ${source}`, `${d.name} · item ${k + 1} of ${n}${all ? ` · ${Math.floor(within * 100)}%` : ''}`, 'busy'); }
    });
    setProgress(((k + 1) / n) * 100, `Adding from ${source}`, `${d.name} · item ${k + 1} of ${n}`, 'busy');
    const before = state.picked.length;
    addFiles([f]);
    if (state.picked.length > before) { total += f.size; added++; }
  }
  log(added ? `Added ${added} item${added === 1 ? '' : 's'} from ${source}.` : 'No new items were added.');
  setProgress(100, added ? `Added ${added} item${added === 1 ? '' : 's'}` : 'Nothing new to add', added ? 'Choose a style below, then press Analyze.' : 'Those items were already in your list or over the limits.', added ? 'ok' : 'idle');
}
async function addFromDrive() { await importRemote(await pickDriveMedia(), downloadDriveFile, 'Google Drive'); }
async function addFromPhotos() { await importRemote(await pickPhotosItems(), downloadPhotosItem, 'Google Photos'); }
function initUi() {
  document.querySelectorAll('[data-icon]').forEach((n) => {
    const svg = icon(n.dataset.icon);
    n.tagName === 'I' ? n.replaceWith(svg) : n.append(svg);
  });
  drawStyles();
  drawFormats();
  const drop = $('drop'), input = $('clips');
  drop.addEventListener('click', (e) => { if (e.target !== input) input.click(); });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); });
  input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });
  $('srcDevice').addEventListener('click', () => input.click());
  $('srcDrive').addEventListener('click', run(addFromDrive));
  $('srcPhotos').addEventListener('click', run(addFromPhotos));
  $('addMorePhotos').addEventListener('click', run(addFromPhotos));
  $('addMoreDevice').addEventListener('click', () => input.click());
  $('addMoreDrive').addEventListener('click', run(addFromDrive));
  initHelp();
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    document.getElementById(b.dataset.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.querySelectorAll('.side nav button').forEach((x) => x.classList.toggle('on', x === b));
  }));
}

// ---------- help & support pop-up ----------
function initHelp() {
  const modal = $('helpModal');
  const form = $('supportForm');
  const open = () => {
    const u = getUser();
    if (u && !$('supEmail').value) $('supEmail').value = u.email || '';
    modal.hidden = false; $('helpClose').focus();
  };
  const close = () => { modal.hidden = true; $('openHelp').focus(); };
  $('openHelp').addEventListener('click', open);
  $('helpClose').addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  if (!SUPPORT_EMAIL) { form.previousElementSibling.hidden = true; form.hidden = true; return; }
  const draft = () => {
    const who = $('supEmail').value.trim();
    const su = 'VlogMe Free support';
    const body = $('supMsg').value.trim() + '\n\n--\nFrom: ' + who + '\nBrowser: ' + navigator.userAgent;
    return { su, body };
  };
  const mailto = () => { const { su, body } = draft(); return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`; };
  $('supMailto').addEventListener('click', (e) => { e.preventDefault(); if (form.reportValidity()) location.href = mailto(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { su, body } = draft();
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
    $('supNote').textContent = 'Opened a draft in Gmail. Press Send there. No Gmail? Use "Open in email app".';
  });
}

// ---------- sign-in (Google) and saved settings ----------
let reconnectDismissed = false;
function showReconnect() {
  if (reconnectDismissed || !getUser()) return;
  $('reconnectMsg').textContent = '';
  if ($('reconnectModal').hidden) { $('reconnectModal').hidden = false; $('reconnectNow').focus(); }
}
function hideReconnect() { $('reconnectModal').hidden = true; }
function setSync(text, reconnect = false) {
  $('syncState').textContent = text;
  $('reconnect').hidden = !reconnect;
  if (reconnect) showReconnect(); else hideReconnect();
}
function collectSettings() {
  // Only these fields are saved. API keys are never synced.
  return { v: 1, style: state.style, format: state.format, tone: $('tone').value, length: $('length').value, geminiModel: $('geminiModel').value.trim(), voice: $('voice').value };
}
function applySettings(s) {
  if (!s || typeof s !== 'object') return;
  if (STYLES[s.style]) state.style = s.style;
  if (FORMATS[s.format]) state.format = s.format;
  if ([...$('tone').options].some((o) => o.value === s.tone)) $('tone').value = s.tone;
  if (Number(s.length) >= 15 && Number(s.length) <= 300) $('length').value = s.length;
  if (typeof s.geminiModel === 'string' && s.geminiModel) $('geminiModel').value = s.geminiModel;
  if (typeof s.voice === 'string' && s.voice) { state.pendingVoice = s.voice; if ([...$('voice').options].some((o) => o.value === s.voice)) $('voice').value = s.voice; }
  drawStyles();
  drawFormats();
}
const isAuthProblem = (e) => e?.message === 'token' || /^Drive (401|403)$/.test(e?.message || '');
let saveTimer;
function queueSave() {
  if (!getUser() || !hasDrive()) return;
  clearTimeout(saveTimer);
  setSync('Saving...');
  saveTimer = setTimeout(async () => {
    try {
      if (!(await ensureToken(false))) throw new Error('token');
      await saveSettings(collectSettings());
      setSync('Settings synced');
    } catch (e) {
      // Only a real authorization problem needs the reconnect pop-up; a network or Drive hiccup does not.
      if (isAuthProblem(e)) setSync('Reconnect Google to sync', true);
      else setSync('Could not save settings. Will retry on your next change.');
    }
  }, 1200);
}
async function syncDown() {
  if (!hasDrive()) { setSync('Sync off (Drive access not granted)'); return; }
  try { applySettings(await loadSettings()); setSync('Settings synced'); }
  catch (e) { if (isAuthProblem(e)) setSync('Reconnect Google to sync', true); else setSync('Sync unavailable'); }
}
function showApp(user) {
  $('login').hidden = true;
  $('app').hidden = false;
  $('userName').textContent = user.name || user.email || 'Signed in';
  const pic = $('userPic');
  if (user.picture) { pic.src = user.picture; pic.hidden = false; } else pic.hidden = true;
  $('userChip').hidden = false;
  autoCheckKeys();
}
function showLogin() { $('app').hidden = true; $('login').hidden = false; }
function clearKeys() {
  try { for (const k of Object.values(KEYS)) { localStorage.removeItem(k); sessionStorage.removeItem(k); } } catch { /* ignore */ }
  ['geminiKey', 'elevenKey'].forEach((id) => { $(id).value = ''; });
  Object.values(GROUPS).forEach((g) => { $(g.remember).checked = false; });
  ['gemini', 'eleven'].forEach((w) => { showKeyState(w, false); keyMsg(w, ''); });
  $('voice').replaceChildren(el('option', { value: '', text: 'Verify your ElevenLabs key first' }));
  keysAutoChecked = false;
  reconnectDismissed = false;
  hideReconnect();
}
function initLoginMedia() {
  const login = $('login');
  login.querySelectorAll('img').forEach((img) => {
    const fail = () => { if (img.closest('.screen') && img.src.includes('login/')) img.src = 'hero.jpg'; else img.remove(); };
    img.addEventListener('error', fail);
    if (img.complete && !img.naturalWidth) fail();
  });
  const own = login.querySelector('.own-pile');
  if (own) { const ok = () => own.parentElement.classList.add('own-clips'); if (own.complete && own.naturalWidth) ok(); else own.addEventListener('load', ok); }
  login.querySelectorAll('[data-pos]').forEach((n) => { n.style.objectPosition = n.dataset.pos; });
  login.querySelectorAll('[data-bg]').forEach((n) => { n.style.background = n.dataset.bg; });
  const bg = new Image();
  bg.onload = () => login.classList.add('own-bg');
  bg.src = 'login/background.jpg';
  const wave = $('wave');
  if (wave && !wave.children.length) {
    for (let i = 0; i < 48; i++) {
      const b = document.createElement('i');
      b.style.height = (18 + Math.abs(Math.sin(i * 0.7) * 60 + Math.sin(i * 0.23) * 20)).toFixed(0) + '%';
      wave.append(b);
    }
  }
}
function initAuthUi() {
  initLoginMedia();
  $('googleBtn').addEventListener('click', async () => {
    $('loginMsg').textContent = '';
    $('googleBtn').disabled = true;
    try { const u = await signIn(); showApp(u); syncDown(); }
    catch (e) { $('loginMsg').textContent = e.message || 'Sign-in failed.'; }
    finally { $('googleBtn').disabled = false; }
  });
  $('signOut').addEventListener('click', () => { signOut(); clearKeys(); $('userChip').hidden = true; showLogin(); });
  const reconnect = async () => {
    $('reconnectNow').disabled = true;
    $('reconnectMsg').textContent = '';
    try {
      if (await ensureToken(true)) { reconnectDismissed = false; setSync(''); syncDown(); }
      else $('reconnectMsg').textContent = 'Google did not reconnect. Allow popups for this site and try again.';
    } finally { $('reconnectNow').disabled = false; }
  };
  $('reconnect').addEventListener('click', reconnect);
  $('reconnectNow').addEventListener('click', reconnect);
  const later = () => { reconnectDismissed = true; hideReconnect(); };
  $('reconnectLater').addEventListener('click', later);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('reconnectModal').hidden) later(); });
  // If the Google connection lapses while the page is open (tokens last about an hour), say so right away.
  setInterval(() => { if (getUser() && hasDrive() && !tokenValid()) setSync('Reconnect Google to sync', true); }, 30000);
  ['settingsCard'].forEach((id) => $(id).addEventListener('change', queueSave));
  $('voice').addEventListener('change', queueSave);
  $('geminiModel').addEventListener('change', queueSave);
  const u = getUser();
  if (u) { showApp(u); ensureToken(false).then((ok) => (ok ? syncDown() : hasDrive() ? setSync('Reconnect Google to sync', true) : setSync('Sync off (Drive access not granted)'))); }
  else showLogin();
}

// ---------- wiring ----------
function run(fn) {
  return async () => {
    if (state.busy) return;
    setBusy(true);
    try { await fn(); } catch (e) { console.error(e); log('Error: ' + (e.message || e)); }
    finally { setBusy(false); }
  };
}
initLinks();
initUi();
loadSaved();
initKeyUi();
initAuthUi();
$('analyze').addEventListener('click', run(analyze));
$('render').addEventListener('click', run(render));
$('voice').addEventListener('change', () => { try { store().setItem(KEYS.voice, $('voice').value); } catch { /* ignore */ } });
