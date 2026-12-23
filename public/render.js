// Builds the finished video inside the browser: decodes the clips, draws every frame (fit, transitions, captions,
// pop-ups, cards, watermark), mixes the sound and encodes an MP4. Uses the browser's own video hardware through
// mediabunny; ffmpeg.wasm is only loaded for a clip the browser can't open. What plays when comes from timeline.js.
import * as MB from './vendor/mediabunny.js';
import * as T from './timeline.js';

export const RESOLUTIONS = { vertical: [1080, 1920], horizontal: [1920, 1080], portrait: [1080, 1350] };
const RATE = 48000;
const AMBIENT_VOLUME = 0.25, MUSIC_VOLUME = 0.15;
const POPUP_SHARE = { small: 0, half: 0.5, large: 0.75, full: 0.85 };
const TRANSITION_STYLES = {
  fade: ['fade'], dynamic: ['slideleft', 'smoothup', 'circleopen', 'slideright', 'smoothdown'], fadeblack: ['fadeblack'], flash: ['fadewhite'],
  zoom: ['zoomin'], wipe: ['wipeleft', 'wipeup', 'wiperight', 'wipedown'], blur: ['hblur'],
  mix: ['fade', 'slideleft', 'zoomin', 'fadeblack', 'wiperight', 'circleopen', 'hblur', 'smoothup'],
};
const canvasOf = (w, h) => { const c = new OffscreenCanvas(w, h); return c.getContext('2d'); };

// ---------- opening clips ----------

export function checkBrowser() {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof AudioEncoder === 'undefined') {
    throw new Error("This browser can't build videos. Open VlogMe in an up-to-date Chrome or Edge on a computer. Nothing has been spent.");
  }
}

// {name, file, photo, duration, vertical, video, audio}: a clip ready to be read. Photos last 6 seconds.
export async function openClip(name, file, note = () => {}) {
  if (/^image\//.test(file.type) || /\.(jpe?g|png)$/i.test(name)) {
    let full;
    try { full = await createImageBitmap(file); } catch { throw new Error(`Couldn't read the photo ${name}. Use a JPG or PNG.`); }
    const scale = Math.min(1, 1920 / Math.max(full.width, full.height));
    const photo = scale < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * scale), resizeHeight: Math.round(full.height * scale), resizeQuality: 'high' }) : full;
    if (photo !== full) full.close();
    return { name, file, photo, duration: 6, vertical: photo.height > photo.width };
  }
  const read = async (blob) => {
    const input = new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    const audio = await input.getPrimaryAudioTrack();
    return {
      name, file: blob, input, first: await track.getFirstTimestamp(), duration: await track.computeDuration(),
      vertical: (await track.getDisplayHeight()) > (await track.getDisplayWidth()),
      video: new MB.VideoSampleSink(track), audio: audio && (await audio.canDecode()) ? new MB.AudioBufferSink(audio) : null,
    };
  };
  const clip = await read(file).catch(() => null);
  if (clip) return clip;
  note(`This browser can't open ${name} directly, converting it first (this can take a while)...`);
  const converted = await read(await convertClip(name, file)).catch(() => null);
  if (!converted) throw new Error(`Couldn't open ${name}. Save it as an MP4 (H.264) and try again.`);
  return converted;
}

export function closeClip(clip) { clip.photo ? clip.photo.close() : clip.input.dispose(); }

let ffmpeg;
async function convertClip(name, file) {
  if (file.size > 1.5e9) throw new Error(`${name} is too big to convert in the browser. Save it as an MP4 (H.264) and try again.`);
  ffmpeg ??= (async () => {
    await new Promise((resolve, reject) => document.head.append(Object.assign(document.createElement('script'), { src: '/vendor/ffmpeg/ffmpeg.js', onload: resolve, onerror: reject })));
    const ff = new window.FFmpegWASM.FFmpeg();
    await ff.load({ coreURL: '/vendor/core/ffmpeg-core.js', wasmURL: '/vendor/core/ffmpeg-core.wasm' });
    return ff;
  })();
  const ff = await ffmpeg;
  const input = 'in' + (/\.\w{2,4}$/.exec(name)?.[0] || '.mp4');
  await ff.createDir('/src').catch(() => {});
  await ff.mount('WORKERFS', { files: [new File([file], input)] }, '/src'); // read in place, never copied into memory
  try {
    const code = await ff.exec(['-i', '/src/' + input, '-map_metadata', '-1', '-vf', "scale='min(1920,iw)':-2", '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'out.mp4']);
    if (code !== 0) throw new Error(`Couldn't convert ${name}. Save it as an MP4 (H.264) and try again.`);
    const data = await ff.readFile('out.mp4');
    await ff.deleteFile('out.mp4');
    return new Blob([data], { type: 'video/mp4' });
  } finally { await ff.unmount('/src').catch(() => {}); }
}

export async function audioDuration(blob) {
  const input = new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS });
  try { return await input.computeDuration(); } finally { input.dispose(); }
}

// Where a phone filmed a clip: [lat, lon] from the "+04.6097-074.0817" note in its header, or null.
export async function clipLocation(file) {
  for (let at = 0; at + 8 < file.size;) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    let size = head.getUint32(0);
    const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7));
    if (size === 1 && head.byteLength >= 16) size = Number(head.getBigUint64(8));
    if (size < 8) return null;
    if (type === 'moov') {
      const text = new TextDecoder('latin1').decode(await file.slice(at, at + Math.min(size, 50e6)).arrayBuffer());
      const spot = /([+-]\d{2}\.\d{3,8})([+-]\d{3}\.\d{3,8})/.exec(text);
      return spot && [Number(spot[1]), Number(spot[2])];
    }
    at += size;
  }
  return null;
}

// The small copy Google's AI watches: 360p, 5 pictures a second, quiet mono sound, no location or other phone details.
export async function smallCopy(clip, from, seconds) {
  const target = new MB.BufferTarget();
  const audio = (await MB.canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: RATE, bitrate: 48000 })) ? 'aac' : 'opus';
  const conversion = await MB.Conversion.init({
    input: clip.input, output: new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target }), tracks: 'primary',
    trim: { start: clip.first + from, end: clip.first + from + seconds }, copy: false, tags: {},
    video: { ...(clip.vertical ? { width: 360 } : { height: 360 }), frameRate: 5, codec: 'avc', bitrate: 200000 },
    audio: { codec: audio, numberOfChannels: 1, sampleRate: RATE, bitrate: 48000 },
  });
  if (!conversion.isValid) throw new Error(`Couldn't make a small copy of ${clip.name}.`);
  await conversion.execute();
  return new Blob([target.buffer], { type: 'video/mp4' });
}

export async function photoCopy(clip) {
  const scale = Math.min(1, 1024 / Math.max(clip.photo.width, clip.photo.height));
  const ctx = canvasOf(Math.round(clip.photo.width * scale), Math.round(clip.photo.height * scale));
  ctx.drawImage(clip.photo, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return ctx.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

// ---------- drawing ----------

const paint = (ctx, src, ...args) => (src.draw ? src.draw(ctx, ...args) : ctx.drawImage(src, ...args));
const sizeOf = (src) => (src.draw ? [src.displayWidth, src.displayHeight] : [src.width, src.height]);
function cover(ctx, src, x, y, w, h) {
  const [sw, sh] = sizeOf(src), s = Math.max(w / sw, h / sh);
  paint(ctx, src, (sw - w / s) / 2, (sh - h / s) / 2, w / s, h / s, x, y, w, h);
}
function contain(ctx, src, x, y, w, h) {
  const [sw, sh] = sizeOf(src), s = Math.min(w / sw, h / sh);
  paint(ctx, src, 0, 0, sw, sh, x + (w - sw * s) / 2, y + (h - sh * s) / 2, sw * s, sh * s);
}
// A soft blurred copy filling the box: shrunk, blurred while tiny, and stretched back up.
const tiny = canvasOf(160, 160), tinier = canvasOf(160, 160);
function blurred(ctx, src, x, y, w, h) {
  const tw = Math.max(8, Math.round(w / 16)), th = Math.max(8, Math.round(h / 16));
  cover(tiny, src, 0, 0, tw, th);
  if ('filter' in tinier) { // Safari has no canvas filter: there the shrinking alone does the blurring
    tinier.filter = 'blur(2px)';
    tinier.drawImage(tiny.canvas, 0, 0, tw, th, -2, -2, tw + 4, th + 4);
    ctx.drawImage(tinier.canvas, 0, 0, tw, th, x, y, w, h);
  } else ctx.drawImage(tiny.canvas, 0, 0, tw, th, x, y, w, h);
}

function drawShot(ctx, sources, shot, fill) {
  const { width: w, height: h } = ctx.canvas;
  if (sources.length === 2) {
    const wide = w > h, pw = wide ? w / 2 : w, ph = wide ? h : h / 2;
    sources.forEach((src, i) => { const x = wide ? i * pw : 0, y = wide ? 0 : i * ph; blurred(ctx, src, x, y, pw, ph); contain(ctx, src, x, y, pw, ph); });
  } else if (shot.card) {
    blurred(ctx, sources[0], 0, 0, w, h);
    ctx.fillStyle = 'rgb(0 0 0 / .45)';
    ctx.fillRect(0, 0, w, h);
  } else if (fill === 'crop') cover(ctx, sources[0], 0, 0, w, h);
  else {
    if (fill === 'black') { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); } else blurred(ctx, sources[0], 0, 0, w, h);
    contain(ctx, sources[0], 0, 0, w, h);
  }
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Blends picture b into picture a on ctx; p runs 0 to 1. `scratch` is a spare canvas of the same size.
function transition(ctx, a, b, kind, p, scratch) {
  const { width: w, height: h } = ctx.canvas;
  const whole = (img, alpha = 1, x = 0, y = 0) => { ctx.globalAlpha = alpha; ctx.drawImage(img, x, y); ctx.globalAlpha = 1; };
  const masked = (gradient) => { // b, seen only where the gradient is solid, over a
    scratch.globalCompositeOperation = 'copy'; scratch.drawImage(b, 0, 0);
    scratch.globalCompositeOperation = 'destination-in'; scratch.fillStyle = gradient; scratch.fillRect(0, 0, w, h);
    whole(a); whole(scratch.canvas);
  };
  const clipped = (x, y, cw, ch) => { whole(a); if (cw >= 1 && ch >= 1) ctx.drawImage(b, x, y, cw, ch, x, y, cw, ch); };
  if (kind === 'fadeblack' || kind === 'fadewhite') {
    ctx.fillStyle = kind === 'fadeblack' ? '#000' : '#fff';
    ctx.fillRect(0, 0, w, h);
    p < 0.5 ? whole(a, 1 - p * 2) : whole(b, p * 2 - 1);
  } else if (kind === 'slideleft' || kind === 'slideright') {
    const dir = kind === 'slideleft' ? -1 : 1, x = Math.round(dir * w * p);
    whole(a, 1, x); whole(b, 1, x - dir * w);
  } else if (kind === 'smoothup' || kind === 'smoothdown') {
    const up = kind === 'smoothup', edge = 2 * p, g = scratch.createLinearGradient(0, up ? h : 0, 0, up ? 0 : h);
    g.addColorStop(Math.min(1, Math.max(0, edge - 1)), '#000'); g.addColorStop(Math.min(1, edge), 'transparent');
    masked(g);
  } else if (kind === 'circleopen') {
    const r = Math.hypot(w, h) / 2, outer = Math.max(1, r * p * 1.3), g = scratch.createRadialGradient(w / 2, h / 2, outer * 0.75, w / 2, h / 2, outer);
    g.addColorStop(0, '#000'); g.addColorStop(1, 'transparent');
    masked(g);
  } else if (kind === 'zoomin') {
    const s = 1 / (1 - 0.8 * smooth(0, 0.5, p));
    ctx.drawImage(a, (w - w / s) / 2, (h - h / s) / 2, w / s, h / s, 0, 0, w, h);
    whole(b, smooth(0.5, 1, p));
  } else if (kind === 'wipeleft') clipped(Math.round(w * (1 - p)), 0, Math.round(w * p), h);
  else if (kind === 'wiperight') clipped(0, 0, Math.round(w * p), h);
  else if (kind === 'wipeup') clipped(0, Math.round(h * (1 - p)), w, Math.round(h * p));
  else if (kind === 'wipedown') clipped(0, 0, w, Math.round(h * p));
  else {
    whole(a); whole(b, p);
    if (kind === 'hblur') { // squeezed sideways and stretched back: blurry in the middle of the change
      const sw = Math.max(12, Math.round(w / (1 + 60 * (1 - Math.abs(2 * p - 1)))));
      scratch.globalCompositeOperation = 'copy';
      scratch.drawImage(ctx.canvas, 0, 0, w, h, 0, 0, sw, h);
      ctx.drawImage(scratch.canvas, 0, 0, sw, h, 0, 0, w, h);
    }
  }
  scratch.globalCompositeOperation = 'source-over';
}

// Words on screen, laid out the way the desktop engine's subtitles are: size is the line height, the outline sits
// outside the letters, and long text wraps into even lines. o: {size, colour, outline, shadow, at: [x, y], anchor: [0-1, 0-1],
// width, alpha, scale, lit (index of the highlighted word)}.
const FONT = 0.895; // letter size for a given line height, in this font
function drawText(ctx, text, o) {
  const px = o.size * FONT, font = `700 ${px}px Arimo, "Liberation Sans", Arial, sans-serif`;
  ctx.save();
  ctx.font = font; ctx.lineJoin = 'round'; ctx.textBaseline = 'alphabetic';
  const space = ctx.measureText(' ').width;
  let index = 0;
  const wrap = (all, width) => {
    const lines = [[]];
    let used = 0;
    for (const w of all) {
      if (lines.at(-1).length && used + space + w.width > width) { lines.push([]); used = 0; }
      used += (lines.at(-1).length ? space : 0) + w.width;
      lines.at(-1).push(w);
    }
    return lines;
  };
  const lines = text.split('\n').flatMap((row) => {
    const all = row.split(/\s+/).filter(Boolean).map((word) => ({ word, i: index++, width: ctx.measureText(word).width }));
    let best = wrap(all, o.width);
    for (let width = o.width * 0.95; width > o.width * 0.4; width *= 0.95) { // even lines: as narrow as it goes without another line
      const tighter = wrap(all, width);
      if (tighter.length > best.length) break;
      best = tighter;
    }
    return best;
  }).map((ws) => ({ ws, width: ws.reduce((a, w) => a + w.width, 0) + space * (ws.length - 1) }));
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.translate(...o.at);
  ctx.scale(o.scale ?? 1, o.scale ?? 1);
  const height = lines.length * o.size;
  const each = (fn, dx = 0) => lines.forEach(({ ws, width }, n) => {
    let x = -o.anchor[0] * width + dx;
    for (const w of ws) { fn(w, x, -o.anchor[1] * height + n * o.size + o.size * 0.81 + dx); x += w.width + space; }
  });
  ctx.strokeStyle = '#000'; ctx.fillStyle = '#000'; ctx.lineWidth = (o.outline || 0) * 2;
  if (o.shadow) each((w, x, y) => { ctx.strokeText(w.word, x, y); ctx.fillText(w.word, x, y); }, o.shadow);
  if (o.outline) each((w, x, y) => ctx.strokeText(w.word, x, y));
  each((w, x, y) => { ctx.fillStyle = w.i === o.lit ? '#ffff00' : o.colour; ctx.fillText(w.word, x, y); });
  ctx.restore();
}

const faded = (item, t, fadeIn, fadeOut) => Math.max(0, Math.min(1, (t - item.from) / fadeIn, (item.to - t) / fadeOut));
const colour = (value, fallback) => (/^#?[0-9a-f]{6}$/i.test(String(value || '').trim()) ? '#' + String(value).trim().replace('#', '') : fallback);
const CORNERS = { 'top-left': [0, 0], 'top-right': [1, 0], 'bottom-left': [0, 1], 'bottom-right': [1, 1] };

function drawWords(ctx, t, o) {
  const { width: w, height: h } = ctx.canvas, small = Math.min(w, h);
  const now = (list) => list.find((x) => t >= x.from && t < x.to);
  const caption = now(o.captions);
  if (caption) drawText(ctx, caption.line.join(' '), { size: 64, colour: '#fff', outline: 5, at: [w / 2, h - 80], anchor: [0.5, 1], width: w - 120, lit: caption.lit });
  if (o.watermark) {
    const [ax, ay] = CORNERS[o.watermarkPosition] || [0, 0];
    drawText(ctx, o.watermark, { size: 44, colour: '#fff', outline: 2, at: [ax ? w - 30 : 30, ay ? h - 30 : 30], anchor: [ax, ay], width: w - 60 });
  }
  const card = now(o.cards);
  if (card) drawText(ctx, card.text, { size: small / 10, colour: '#fff', outline: 5, shadow: 3, at: [w / 2, h / 2], anchor: [0.5, 0.5], width: w - 180, alpha: faded(card, t, 0.3, 0.3) });
  const place = now(o.places);
  if (place) {
    const under = o.watermark && (o.watermarkPosition || 'top-left') === 'top-left' ? 74 : 0;
    drawText(ctx, place.text, { size: small / 22, colour: '#fff', outline: 3, shadow: 1, at: [50, 40 + under], anchor: [0, 0], width: w - 100, alpha: faded(place, t, 0.3, 0.4) });
  }
  const pop = now(o.pops);
  if (pop) {
    const word = pop.text.toUpperCase(), share = POPUP_SHARE[o.popSize], ms = (t - pop.from) * 1000;
    const accent = colour(o.popColors?.accent, '#ff8a2b'), ink = colour(o.popColors?.ink, '#ffffff');
    const scale = ms < 140 ? 0.6 + 0.52 * (ms / 140) : ms < 240 ? 1.12 - 0.12 * ((ms - 140) / 100) : 1; // pops past full size, then settles
    if (o.popSize === 'full') { ctx.globalAlpha = faded(pop, t, 0.12, 0.25); ctx.fillStyle = accent; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }
    const size = share ? Math.min((share * w) / (0.7 * word.length), (share * h) / 2) : small / 7;
    drawText(ctx, word, {
      size, scale, alpha: faded(pop, t, 0.08, 0.3), width: w - 120, colour: o.popSize === 'full' ? ink : accent,
      ...(o.popSize === 'full' ? {} : { outline: share ? Math.max(4, size / 14) : 7, shadow: 4 }),
      ...(share ? { at: [w / 2, h / 2], anchor: [0.5, 0.5] } : { at: [w / 2, h / 6], anchor: [0.5, 0] }),
    });
  }
}

async function loadFont(text) { await document.fonts.load('700 64px Arimo', text || 'A').catch(() => {}); }

// ---------- sound ----------

// The sound of [from, to) as one AudioBuffer at its own rate, or null when there is none.
async function soundOf(sink, from, to) {
  let out = null, rate = 0;
  for await (const { buffer, timestamp } of sink.buffers(Math.max(0, from - 0.1), to)) {
    if (!out) { rate = buffer.sampleRate; out = new AudioBuffer({ length: Math.max(1, Math.ceil((to - from) * rate)), numberOfChannels: buffer.numberOfChannels, sampleRate: rate }); }
    if (buffer.sampleRate !== rate) continue;
    const at = Math.round((timestamp - from) * rate), skip = Math.max(0, -at);
    if (skip >= buffer.length || at >= out.length) continue;
    for (let c = 0; c < out.numberOfChannels; c++) {
      out.copyToChannel(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)).subarray(skip, skip + out.length - Math.max(0, at)), c, Math.max(0, at));
    }
  }
  return out;
}

const EDGE = 0.05; // a little more than needed either side, so two stretches of the same sound join without a click
async function play(ctx, sink, from, to, when, gain) { // [from, to) of a sound, heard from `when` in this stretch
  const early = Math.min(EDGE, from);
  const buffer = await soundOf(sink, from - early, to + EDGE);
  if (!buffer) return;
  const src = new AudioBufferSourceNode(ctx, { buffer });
  src.connect(new GainNode(ctx, { gain })).connect(ctx.destination);
  src.start(when, early, to - from);
}

// How loud the voiceover is (integrated loudness, LUFS, the way YouTube measures it).
async function loudness(sink, seconds) {
  const blocks = [];
  for (let from = 0; from < seconds; from += 30) {
    const length = Math.min(30, seconds - from);
    const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(length * RATE)), RATE);
    const buffer = await soundOf(sink, from, from + length);
    if (!buffer) continue;
    const src = new AudioBufferSourceNode(ctx, { buffer });
    src.connect(new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 1682, gain: 4 }))
      .connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 38, Q: -6 })).connect(ctx.destination);
    src.start();
    const data = (await ctx.startRendering()).getChannelData(0), n = 0.4 * RATE;
    for (let i = 0; i + n <= data.length; i += n / 4) { let s = 0; for (let j = i; j < i + n; j++) s += data[j] * data[j]; blocks.push(s / n); }
  }
  const lufs = (list) => -0.691 + 10 * Math.log10(list.reduce((a, b) => a + b, 0) / list.length);
  const loud = blocks.filter((b) => -0.691 + 10 * Math.log10(b) > -70);
  if (!loud.length) return null;
  const gate = lufs(loud) - 10;
  return lufs(loud.filter((b) => -0.691 + 10 * Math.log10(b) > gate));
}

// Holds peaks under 0.9 without a hard edge. Keeps its state from one stretch to the next.
function limiter() {
  const size = 240;
  let gain = 1;
  return (channels) => {
    const n = channels[0].length, want = [];
    for (let i = 0; i < n; i += size) {
      let peak = 0;
      for (const ch of channels) for (let j = i; j < Math.min(n, i + size); j++) peak = Math.max(peak, Math.abs(ch[j]));
      want.push(Math.min(1, 0.9 / (peak || 1)));
    }
    want.forEach((now, b) => {
      const to = Math.min(now, want[b + 1] ?? 1, gain + 0.02); // down before a peak arrives, back up gently after it
      for (let j = b * size; j < Math.min(n, (b + 1) * size); j++) {
        const g = gain + ((to - gain) * (j - b * size)) / size;
        for (const ch of channels) ch[j] = Math.max(-0.9, Math.min(0.9, ch[j] * g));
      }
      gain = to;
    });
  };
}

// ---------- putting it together ----------

let files = 0;
async function outputFile() { // on disk while it's written (a long video doesn't fit in memory), in memory where that isn't possible
  try {
    const dir = await navigator.storage.getDirectory();
    const handle = await dir.getFileHandle(`vlogme-${Date.now()}-${files++}.mp4`, { create: true });
    const writable = await handle.createWritable();
    return { target: new MB.StreamTarget(writable, { chunked: true }), file: () => handle.getFile(), drop: () => dir.removeEntry(handle.name).catch(() => {}) };
  } catch {
    const target = new MB.BufferTarget();
    return { target, file: () => new Blob([target.buffer], { type: 'video/mp4' }), drop: () => {} };
  }
}
// Leftovers of videos whose page was closed half way.
export async function clearOldFiles() {
  try {
    const dir = await navigator.storage.getDirectory();
    for await (const name of dir.keys()) if (/^vlogme-\d+/.test(name) && Date.now() - Number(name.split('-')[1]) > 6 * 3600 * 1000) await dir.removeEntry(name).catch(() => {});
  } catch { /* no disk storage here */ }
}

// Makes one video. segments: see timeline.js, after attachVoice(). voice: the voiceover Blob (or null). music: a Blob or null.
// look: {fill, captions, clipSound, transitions, popups, popupColors, places, watermark, watermarkPosition, intro, outro}.
// Returns {blob, seconds, drop()}.
export async function assemble(segments, voice, music, orientation, look, onProgress = () => {}) {
  const [W, H] = RESOLUTIONS[orientation];
  const { segs, durations, starts, end } = T.timeline(segments, Boolean(look.intro));
  const lead = look.intro ? T.INTRO_SECONDS : 0, total = end + (look.outro ? T.OUTRO_SECONDS : 0);
  const source = (seg, seconds) => ({ clip: seg.clip, start: Math.max(0, Math.min(seg.start, seg.clip.duration - seconds)) });

  const quiet = look.clipSound ? AMBIENT_VOLUME : 0;
  const shots = [];
  if (look.intro) shots.push({ sources: [source(segs[0], T.INTRO_SECONDS)], seconds: T.INTRO_SECONDS, card: true, volume: 0 });
  for (const { segs: group, seconds } of T.planShots(segs, durations, H > W, look.fill)) {
    const volume = group[0].own ? (group[0].fill && !look.clipSound ? 0 : 1) : quiet;
    shots.push({ sources: group.map((seg) => source(seg, seconds)), seconds, volume });
  }
  if (look.outro) shots.push({ sources: [source(segs.at(-1), T.OUTRO_SECONDS)], seconds: T.OUTRO_SECONDS, card: true, volume: 0 });

  // Everything below counts in whole frames. A transition uses a little extra picture in front of the shot it leads into.
  const kinds = TRANSITION_STYLES[look.transitions];
  let frame = 0;
  shots.forEach((shot, k) => {
    shot.from = frame;
    frame += Math.round(shot.seconds * T.FPS);
    shot.to = frame;
    shot.blend = kinds && k ? Math.max(1, Math.round(Math.min(T.TRANSITION_SECONDS, 0.45 * shots[k - 1].seconds, 0.45 * shot.seconds) * T.FPS)) : 0;
    shot.kind = kinds?.[(k - 1) % kinds.length];
  });
  const totalFrames = frame;

  const words = {
    captions: look.captions ? T.captionLines(T.captionWords(segs, starts), end - T.TAIL_SECONDS) : [],
    cards: [...(look.intro ? [{ from: 0, to: lead, text: look.intro }] : []), ...(look.outro ? [{ from: total - T.OUTRO_SECONDS, to: total + 1, text: look.outro }] : [])],
    pops: look.popups in POPUP_SHARE ? T.popTimes(segs, starts) : [], popSize: look.popups, popColors: look.popupColors,
    places: look.places ? T.placeTimes(segs, starts) : [], watermark: look.watermark, watermarkPosition: look.watermarkPosition,
  };
  await loadFont([look.watermark, ...words.cards.map((c) => c.text), ...words.places.map((c) => c.text), ...words.pops.map((c) => c.text.toUpperCase()), ...words.captions.map((c) => c.line[c.lit])].join(' '));

  // Sound: the voiceover brought to YouTube's loudness, the clips' own sound and the music under it.
  const voiceInput = voice && new MB.Input({ source: new MB.BlobSource(voice), formats: MB.ALL_FORMATS });
  const voiceSink = voiceInput && new MB.AudioBufferSink(await voiceInput.getPrimaryAudioTrack());
  const pieces = voiceSink ? T.voicePieces(segs, starts) : [];
  const level = pieces.length ? await loudness(voiceSink, await voiceInput.computeDuration()) : null;
  const voiceGain = level === null ? 1 : Math.min(8, 10 ** ((-17 - level) / 20)); // -17 in one channel is -14 heard from two
  const track = music && (await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await music.arrayBuffer()).catch(() => null));
  const limit = limiter();
  async function mix(from, to) {
    const ctx = new OfflineAudioContext(2, Math.round((to - from) * RATE), RATE);
    const heard = async (sink, at, start, stop, gain) => { // a sound that begins `at` in the video, from `start` to `stop` of itself
      const a = Math.max(from, at), b = Math.min(to, at + stop - start);
      if (b > a) await play(ctx, sink, start + a - at, start + b - at, a - from, gain);
    };
    for (const shot of shots) {
      const speaker = shot.volume && shot.sources.find((s) => s.clip.audio);
      if (speaker) await heard(speaker.clip.audio, shot.from / T.FPS, speaker.clip.first + speaker.start, speaker.clip.first + Math.min(speaker.clip.duration, speaker.start + shot.seconds), shot.volume);
    }
    for (const p of pieces) await heard(voiceSink, p.at, p.from, p.to, voiceGain);
    if (track) {
      const src = new AudioBufferSourceNode(ctx, { buffer: track, loop: true });
      src.connect(new GainNode(ctx, { gain: MUSIC_VOLUME })).connect(ctx.destination);
      src.start(0, from % track.duration);
    }
    const buffer = await ctx.startRendering();
    const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
    limit(channels);
    const fade = (total - T.FADE_OUT_SECONDS - from) * RATE;
    for (let i = Math.max(0, Math.floor(fade)); i < buffer.length; i++) { const g = Math.max(0, 1 - (i - fade) / (T.FADE_OUT_SECONDS * RATE)); for (const ch of channels) ch[i] *= g; }
    return buffer;
  }

  // Picture: each shot reads its clip once, in order, only while it is on screen.
  const main = canvasOf(W, H), scratch = canvasOf(W, H), layers = [canvasOf(W, H), canvasOf(W, H)];
  const open = new Map();
  const reader = (shot) => shot.sources.map(({ clip, start }) => {
    if (clip.photo) return null;
    const times = Array.from({ length: shot.to - shot.from + shot.blend }, (_, i) => clip.first + Math.max(0, start + (i - shot.blend) / T.FPS) + 1e-4);
    return clip.video.samplesAtTimestamps(times);
  });
  async function layer(k) { // shot k's next frame, drawn on its own canvas
    const shot = shots[k], ctx = layers[k % 2];
    if (!open.has(k)) open.set(k, reader(shot));
    const got = await Promise.all(open.get(k).map(async (it, i) => (it ? (await it.next()).value : shot.sources[i].clip.photo)));
    if (got.every(Boolean)) drawShot(ctx, got, shot, look.fill === 'side-by-side' ? 'blur' : look.fill); // no frame: the last one stays
    got.forEach((src, i) => open.get(k)[i] && src?.close());
    return ctx.canvas;
  }
  const close = async (k) => { for (const it of open.get(k) || []) await it?.return(); open.delete(k); };

  const out = await outputFile();
  const output = new MB.Output({ format: new MB.Mp4OutputFormat(), target: out.target });
  const picture = new MB.CanvasSource(main.canvas, { codec: 'avc', bitrate: 8e6, keyFrameInterval: 2 });
  const aac = await MB.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: 160000 });
  const sound = new MB.AudioBufferSource({ codec: aac ? 'aac' : 'opus', bitrate: 160000 });
  output.addVideoTrack(picture, { frameRate: T.FPS });
  output.addAudioTrack(sound);
  try {
    await output.start();
    let k = 0;
    for (let i = 0; i < totalFrames; i++) {
      if (i % 300 === 0) { await sound.add(await mix(i / T.FPS, Math.min(totalFrames, i + 300) / T.FPS)); onProgress(i / totalFrames); }
      while (i >= shots[k].to) await close(k++);
      const next = shots[k + 1], into = next ? i - (next.from - next.blend) : -1;
      const now = await layer(k);
      if (next?.blend && into >= 0) transition(main, now, await layer(k + 1), next.kind, (into + 1) / (next.blend + 1), scratch);
      else main.drawImage(now, 0, 0);
      const t = i / T.FPS;
      drawWords(main, t, words);
      const dark = (t - (total - T.FADE_OUT_SECONDS)) / T.FADE_OUT_SECONDS;
      if (dark > 0) { main.fillStyle = `rgb(0 0 0 / ${Math.min(1, dark)})`; main.fillRect(0, 0, W, H); }
      await picture.add(t, 1 / T.FPS);
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    out.drop();
    throw e;
  } finally {
    for (const key of [...open.keys()]) await close(key).catch(() => {});
    voiceInput?.dispose();
  }
  return { blob: await out.file(), seconds: total, drop: out.drop };
}

// A 1280x720 YouTube thumbnail: one frame of the clip with the words large in the corner ("" = no words).
export async function makeThumbnail(clip, time, text) {
  const ctx = canvasOf(1280, 720);
  const src = clip.photo || (await clip.video.getSample(clip.first + Math.max(0, Math.min(time, clip.duration - 0.1))));
  if (src) { cover(ctx, src, 0, 0, 1280, 720); if (!clip.photo) src.close(); }
  await loadFont(text.toUpperCase());
  if (text) drawText(ctx, text.toUpperCase(), { size: 118, colour: '#fff700', outline: 8, shadow: 4, at: [50, 680], anchor: [0, 1], width: 1180 });
  return ctx.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
}

// Joins MP3 recordings end to end without re-encoding them. Returns {blob, starts: when each begins}.
export async function joinRecordings(blobs) {
  const target = new MB.BufferTarget(), output = new MB.Output({ format: new MB.Mp3OutputFormat(), target });
  const source = new MB.EncodedAudioPacketSource('mp3');
  output.addAudioTrack(source);
  await output.start();
  const starts = [];
  let at = 0, meta;
  for (const blob of blobs) {
    const input = new MB.Input({ source: new MB.BlobSource(blob), formats: MB.ALL_FORMATS });
    const track = await input.getPrimaryAudioTrack();
    meta ??= { decoderConfig: await track.getDecoderConfig() };
    starts.push(at);
    for await (const packet of new MB.EncodedPacketSink(track).packets()) { await source.add(packet.clone({ timestamp: at }), meta); at += packet.duration; }
    input.dispose();
  }
  await output.finalize();
  return { blob: new Blob([target.buffer], { type: 'audio/mpeg' }), starts };
}
