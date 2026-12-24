// The VlogMe dashboard. This is the private VlogMe's own page code with its server swapped for this browser:
// Google sign-in (google.js), Google Drive (drive.js), the person's own keys (keys.js) and the engine that makes the
// videos in this tab (engine.js). Port every change made there. There is no database and no server of ours:
// everything shown here lives in the person's own Google Drive (VlogMe Free/ folder).
//
// The page's layout is in index.html; this file fills in the parts that change.

import * as G from './google.js';
import * as K from './keys.js';
import * as engine from './engine.js';
import { DRIVE, PHOTOS, FOLDER, g, list, postJson, ensureFolder, ensureRoot, readJson, writeJson, uploadFile, copyInto, photoFile, pickedItems, trash as trashOne } from './drive.js';
import { DISCLOSURE, LINKS, REFERRALS } from './referrals.js';

// Keep in sync with STYLES in src/config.py. [label, picture, tile colour]
const STYLES = {
  travel: ["Travel", "✈️", 205], cooking: ["Cooking", "🍳", 28], "day-in-the-life": ["Day in the Life", "🏙️", 255],
  lifestyle: ["Lifestyle", "☕", 330], tutorial: ["Tutorial", "💻", 170], motivational: ["Motivational", "🔥", 12],
  family: ["Family", "👨‍👩‍👧", 145], events: ["Events", "🎉", 290],
  fitness: ["Fitness", "🏋️", 0], outdoors: ["Outdoors & Adventure", "🏕️", 120], pets: ["Pets & Animals", "🐾", 40],
  "home-diy": ["Home & DIY", "🔨", 25], beauty: ["Beauty & Fashion", "💄", 315], "road-trip": ["Road Trip & Cars", "🚗", 195],
  "home-tour": ["Home Tours & Real Estate", "🏠", 210], "food-review": ["Food Reviews & Eating Out", "🍜", 18], unboxing: ["Unboxing & Reviews", "📦", 270],
  general: ["General", "🎬", 228],
};
// Keep in sync with RESOLUTIONS in src/assemble_video.py. [ratio, where it's used, icon width, icon height]
// Step 3: tick one or more. YouTube and Instagram are the full video; Shorts are 3 short cuts of it.
// Keep in step with read_formats() in src/create_vlog.py.
const FORMATS = {
  horizontal: ["16:9", "YouTube (widescreen)", 30, 18], portrait: ["4:5", "Instagram feed", 20, 25], shorts: ["9:16", "3 Shorts, Reels, TikTok", 16, 28],
};
const FULL = ["horizontal", "portrait"]; // at least one of these: Shorts are cut from the full video
// A video's formats from its settings; older settings have orientation + shorts instead.
const formatsOf = (o) => (Array.isArray(o.formats) && o.formats.some((f) => FULL.includes(f)) ? o.formats.filter((f) => f in FORMATS)
  : [o.orientation === "square" ? "portrait" : "horizontal", ...(Number(o.shorts) > 0 ? ["shorts"] : [])]);
// What the engine reads, kept with the formats (orientation and shorts too, for older engines).
const withFormats = (o, formats) => ({ ...o, formats, orientation: formats.includes("horizontal") ? "horizontal" : "portrait", shorts: formats.includes("shorts") ? 3 : 0 });
const formatNames = (formats) => formats.map((f) => ({ horizontal: "YouTube", portrait: "Instagram", shorts: "3 Shorts" })[f]).join(" + ");
// Keep in sync with the fill choices in src/assemble_video.py.
const FILLS = { blur: "Blurred edges", black: "Black bars", "side-by-side": "Two clips side by side" };
// How a saved voice can be tagged, so it's easy to find the right narrator.
const GENDERS = { female: "Female", male: "Male", neutral: "Neutral" };
// Keep in sync with MUSIC_MOODS in src/config.py.
// Keep in sync with TONES in src/config.py.
const TONES = { personal: "Personal story", informative: "Informative (\"Did you know…\")", mix: "Mix of both" };
const MOODS = { any: "Any mood", upbeat: "Upbeat", calm: "Calm", inspiring: "Inspiring", beats: "Hip-hop & Beats", happy: "Fun & Happy",
  cinematic: "Cinematic & Epic", lofi: "Lo-fi & Chill", acoustic: "Acoustic & Warm", romantic: "Romantic & Piano", energetic: "Energetic & Workout",
  jazz: "Jazz & Café", luxury: "Luxury & Elegant", tech: "Tech & Modern" };
// Keep in sync with the transitions in src/assemble_video.py.
const TRANSITIONS = { none: "None (straight cuts)", fade: "Smooth fades", dynamic: "Dynamic (slides and wipes)", fadeblack: "Fade through black",
  flash: "Flash (through white)", zoom: "Zoom in", wipe: "Wipes", blur: "Blur", mix: "Mix it up (a bit of everything)" };
// Keep in sync with POPUP_SIZES in src/config.py.
const POPUPS = { off: "Off", small: "Small (top of the screen)", half: "Medium (half the screen)", large: "Large (¾ of the screen)", full: "Full screen (a colour card)" };
// How much of each clip is used, and how many best moments are taken from each.
const CLIP_USE = { best: "Best moments", whole: "Whole clips" };
const MOMENTS = { 2: "2 per clip", 3: "3 per clip", 4: "4 per clip", 5: "5 per clip" };
// Video Length in minutes (0 = Auto: as long as the best moments run). Keep in step with moment_plan() in create_vlog.py.
const LENGTHS = { 0: "Auto (fits your footage)", 1: "About 1 minute", 3: "About 3 minutes", 5: "About 5 minutes", 10: "About 10 minutes",
  15: "About 15 minutes", 20: "About 20 minutes", 30: "About 30 minutes" };
const CORNERS = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" };
const DEFAULTS = {
  voices: [], voice: "", style: "travel", formats: ["horizontal"], fill: "blur",
  captions: false, music: true, music_mood: "any", clip_sound: true, keep_voice: true, transitions: "fade", popups: "off", tone: "personal", clip_use: "best", moments: 3, length: 0,
  intro: true, outro: true, places: true, youtube: false, publish_at: "", presets: {}, watermark: "", watermark_position: "top-left", review: true,
  avatar: "", // profile photo as a small data: image, so it travels with the settings
};

// Icon shapes (Lucide, ISC licence). Fixed strings, never user data.
// Shown at the top of the dashboard. Bump it with every change, with the one in makers.js and package.json.
const VERSION = "1.1.13";
// The owner's ElevenLabs affiliate link (PartnerStack). Every link from the dashboard to ElevenLabs
// goes through it, so sign-ups and upgrades made from VlogMe count as the owner's referrals.
const ELEVENLABS_LINK = REFERRALS.find((x) => x.id === "elevenlabs").url;

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  pluscircle: '<circle cx="12" cy="12" r="10"/><path d="M8 12h8M12 8v8"/>',
  video: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 9 5 3-5 3z"/>',
  settings: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  upload: '<path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M12 12v9M16 16l-4-4-4 4"/>',
  check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  spinner: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  play: '<path d="M6 3l14 9-14 9V3z"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  back: '<path d="M12 19l-7-7 7-7M19 12H5"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  grip: '<circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  tick: '<path d="m6 12.5 4 4 8-9"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
  wand: '<path d="m4 20 11-11M14 5l1-2 1 2 2 1-2 1-1 2-1-2-2-1zM19 13l.6-1.2.6 1.2 1.2.6-1.2.6-.6 1.2-.6-1.2-1.2-.6z"/>',
  bulb: '<path d="M9.5 19h5M10.5 22h3M12 6.5a5 5 0 0 0-3 9c.6.5.9 1.1 1 1.8h4c.1-.7.4-1.3 1-1.8a5 5 0 0 0-3-9z"/><path d="M12 1.5v2M4.6 4.6 6 6M19.4 4.6 18 6M1.8 11.5h2M20.2 11.5h2"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 8.8-8.8M16 7l3 3M13.5 9.5l2 2"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  voice: '<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>',
  cc: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  drop: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>',
  eleven: '<path d="M9 5v14M15 5v14"/>',
  sparkle: '<path d="M12 3l1.9 5.6 5.6 1.9-5.6 1.9L12 18l-1.9-5.6-5.6-1.9 5.6-1.9z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  pencil: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
  sound: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  yt: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
};

const $ = (id) => document.getElementById(id);
$("version").textContent = `Version ${VERSION}`;

// h("div", {className: "card"}, child, "text") -> element. Text always goes in as text, never HTML.
function h(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.flat().filter((k) => k != null && k !== false && k !== ""));
  return el;
}

function icon(name, extra = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon " + extra);
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name];
  return svg;
}

// A picture for a video or clip: Drive's own thumbnail when there is one,
// otherwise a coloured tile (the colour is picked from the name, so it stays the same).
function thumb(src, seed, size = "") {
  const hue = [...seed].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 360;
  const box = h("div", { className: "thumb " + size });
  box.style.background = `linear-gradient(135deg, hsl(${hue} 65% 52%), hsl(${(hue + 50) % 360} 70% 32%))`;
  box.append(icon("play"));
  if (src) box.append(h("img", { src, alt: "", loading: "lazy", referrerPolicy: "no-referrer", onerror() { this.remove(); } }));
  return box;
}

const megabytes = (bytes) => (bytes ? `${(bytes / 1048576).toFixed(1)} MB` : "");
const isMedia = (f) => /^(video|image)\//.test(f.mimeType || f.type || "");
const optionsFor = (choices, chosen) => Object.entries(choices).map(([value, label]) => h("option", { value, selected: value === chosen }, label));

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

let signedIn = false;
let F = {};                    // Drive folder ids: root, Inbox, Finished, Processed, Music
let myTracks = [];             // My Music: the creator's own tracks in VlogMe/Music ({id, name, appProperties: {mood}})
let settings = { ...DEFAULTS }; // the Video Settings card; saved to Drive, used by every new video
let settingsId = null;
let projects = [];
let runs = [];
let runsError = "";
let shorts = [];               // every Short of every finished video, newest first
let feeds = [];                // every Instagram (4:5) video of every finished video, newest first
let finishedBytes = 0;         // space used by VlogMe/Finished (finished videos, Shorts, thumbnails)
let leftovers = [];            // clip folders whose finished video was deleted in Google Drive
// New video: everything chosen so far, in the order shown. Each is
// {name, size, kind: "video" | "photo", thumb (a picture address, once known)} plus
// {file} from this device, or {id, from: "Drive"} or {id, from: "Photos", session, baseUrl} from Google.
const chosen = [];

// ---------- helpers ----------

let toastTimer;
function toast(msg, kind = "info") {
  const box = $("toast");
  box.className = kind;
  box.replaceChildren(
    icon(kind === "ok" ? "check" : kind === "error" ? "alert" : "spinner", kind === "info" ? "spin" : ""),
    h("span", {}, msg),
    h("button", { className: "x", ariaLabel: "Dismiss", onclick: () => (box.hidden = true) }, icon("x")));
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), Math.max(7000, msg.length * 70));
}

// Runs fn with the button disabled; any error becomes a toast instead of a silent failure.
async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { console.error(e); toast(e.message, "error"); } finally { btn.disabled = false; }
}

// A question in the dashboard's own style, instead of the browser's plain pop-up.
// Resolves to true/false, or with `input` to the text typed (null if cancelled).
function ask(title, message, { confirmLabel = "OK", cancelLabel = "Cancel", danger = false, input = null } = {}) {
  return new Promise((resolve) => {
    const dlg = $("askDialog");
    const field = input != null && h("input", { type: "text", value: input, maxLength: 80 });
    const finish = (answer) => { dlg.onclose = null; dlg.close(); resolve(answer); };
    dlg.replaceChildren(...[
      h("h2", {}, title),
      message && h("p", { className: "ask-text" }, message),
      field,
      h("div", { className: "actions" },
        h("button", { className: "btn " + (danger ? "danger" : "primary"), onclick: () => finish(field ? field.value : true) }, danger && icon("trash"), confirmLabel),
        h("button", { className: "btn", onclick: () => finish(field ? null : false) }, cancelLabel)),
    ].filter(Boolean));
    dlg.onclose = () => resolve(field ? null : undefined); // Esc: falsy like Cancel, but told apart when it matters
    if (field) field.onkeydown = (e) => { if (e.key === "Enter") finish(field.value); };
    dlg.showModal();
    (field || dlg.querySelector(".actions .btn:last-child")).focus(); // never land on the destructive button
    if (field) field.select();
  });
}

const banner = (text) => h("div", { className: "banner" }, icon("alert"), h("span", {}, text));

const api = async (path, body) => (window.demo ? (await fetch("/api/" + path, body && { method: "POST", body: JSON.stringify(body) })).json() : engine.api(path, body));

// ---------- data ----------

async function loadProjects() {
  const folders = (parent) => list(`'${parent}' in parents and mimeType='${FOLDER}' and trashed=false`, "id,name,createdTime", "createdTime desc");
  const [inbox, done, r, kept] = await Promise.all([
    folders(F.Inbox), folders(F.Processed),
    api("runs").then((x) => ((runsError = ""), x), (e) => ((runsError = e.message), [])),
    list(`'${F.Finished}' in parents and trashed=false`, "id,createdTime,videoMediaMetadata,thumbnailLink,size"), // the finished videos still in Drive
  ]);
  runs = r;
  finishedBytes = kept.reduce((sum, f) => sum + Number(f.size || 0), 0);
  const stillThere = new Set(kept.map((f) => f.id));
  const fileById = new Map(kept.map((f) => [f.id, f]));
  // After an upload, Google Drive spends a few minutes preparing a video before it will play
  // ("still being processed"). Drive fills in the video's length once that is done, so a file
  // without one isn't watchable yet. Anything older than half an hour is treated as ready
  // regardless, in case Drive never fills it in.
  const preparing = new Set(kept
    .filter((f) => !f.videoMediaMetadata?.durationMillis && Date.now() - new Date(f.createdTime) < 30 * 60 * 1000)
    .map((f) => f.id));
  const all = [...inbox.map((f) => ({ ...f, done: false })), ...done.slice(0, 30).map((f) => ({ ...f, done: true }))]
    .sort((a, b) => (b.createdTime || "").localeCompare(a.createdTime || "")); // newest first
  projects = await Promise.all(all.map(async (p) => {
    const inside = await list(`'${p.id}' in parents and trashed=false`, "id,name,mimeType,thumbnailLink,size");
    const id = (name) => inside.find((f) => f.name === name)?.id;
    const clipFiles = inside.filter(isMedia);
    const resultId = id("result.json");
    // A finished video's length comes from its result file. That file never changes, so it is read once.
    if (resultId && !finished.has(resultId)) {
      const r = await readJson(resultId).catch(() => ({}));
      finished.set(resultId, {
        seconds: r.seconds ?? (r.minutes ? r.minutes * 60 : null), youtube: r.youtube_link || "",
        fileId: driveId(r.drive_link), shortsMade: r.shorts || [], instaId: driveId(r.instagram?.drive_link),
        // Its Instagram versions: one file, or several parts when it was longer than Instagram allows.
        instaParts: (r.instagram?.parts || (r.instagram?.drive_link ? [r.instagram] : [])).map((x, i) => ({ id: driveId(x.drive_link), seconds: x.seconds || 0, title: x.title || "", i })).filter((x) => x.id), thumbId: driveId(r.thumbnail_link || ""),
      });
    }
    const errorId = id("error.json");
    if (errorId && !failures.has(errorId)) failures.set(errorId, await readJson(errorId).catch(() => null));
    const made = finished.get(resultId);
    const file = fileById.get(made?.fileId);
    const shape = file?.videoMediaMetadata;
    return {
      ...p, clipFiles, resultId,
      // The clips and voiceover kept for Re-edit: what Clean Up Storage's "Working files" frees.
      workBytes: inside.filter((f) => isMedia(f) || /^audio\//.test(f.mimeType)).reduce((sum, f) => sum + Number(f.size || 0), 0),
      // A finished video shows its own picture; before that, its first clip's.
      thumb: file?.thumbnailLink || clipFiles.find((f) => f.thumbnailLink)?.thumbnailLink,
      // Long form or short form, for the corner tag: a tall video of a minute or less counts as a Short.
      form: !made?.fileId ? "" : shape && shape.height > shape.width && (made.seconds || 0) <= 60 ? "short" : "long",
      scriptId: id("script.json"), settingsId: id("settings.json"), progressId: id("progress.json"), voiced: Boolean(id("voice.json")), voiceId: id("voice.json"), errorId, ...made,
      // It failed after the voiceover was paid for. Owner's rule: no retry, so nothing is ever charged twice.
      blocked: Boolean(failures.get(errorId)?.voice_spent),
      // The finished video was deleted in Google Drive itself: only this video's clip folder is left.
      gone: Boolean(made?.fileId) && !stillThere.has(made.fileId),
      preparing: preparing.has(made?.fileId),
    };
  }));
  // How far along each video being made is (progress.json, written by the engine as it goes).
  await Promise.all(projects.filter((p) => p.progressId && isWorking(statusOf(p).key))
    .map(async (p) => { p.progress = await readJson(p.progressId).catch(() => null); }));
  // Those drop out of the list straight away. Their clip folders are kept until the owner says otherwise.
  leftovers = projects.filter((p) => p.gone);
  projects = projects.filter((p) => !p.gone);
  // The Shorts cut from each finished video (listed in its result file), minus any deleted in Drive.
  shorts = projects.flatMap((p) => (p.shortsMade || []).map((made, i) => {
    const id = driveId(made.drive_link);
    const file = fileById.get(id);
    return file && {
      id, parent: p.name, resultId: p.resultId, n: i + 1, link: made.youtube_link || made.drive_link, youtube: made.youtube_link || "",
      // Its own title when the engine gave it one; older Shorts get the video's name with their number.
      title: made.title || `${p.name} · Short ${i + 1}`,
      seconds: made.seconds, thumb: file.thumbnailLink, preparing: preparing.has(id), createdTime: file.createdTime,
    };
  })).filter(Boolean).sort((a, b) => (b.createdTime || "").localeCompare(a.createdTime || ""));
  // The Instagram (4:5) videos, newest video first: each part of the copy made beside a YouTube video, or a
  // video made in Instagram's shape alone. Minus any deleted in Drive.
  feeds = projects.flatMap((p) => {
    const main = fileById.get(p.fileId);
    const shape = main?.videoMediaMetadata;
    const make = (file, seconds, label, isMain, custom = "", i = 0) => ({
      id: file.id, parent: p.name, resultId: p.resultId, isMain, seconds, custom, i, part: label,
      title: custom || (label ? `${p.name} (${label})` : p.name),
      thumb: file.thumbnailLink, preparing: preparing.has(file.id), createdTime: file.createdTime,
    });
    const parts = p.instaParts || [];
    if (parts.length) {
      return parts.map((x, i) => fileById.has(x.id) && make(fileById.get(x.id), x.seconds, parts.length > 1 ? `Part ${i + 1} of ${parts.length}` : "", false, x.title, x.i)).filter(Boolean);
    }
    return shape && Math.abs(shape.height / shape.width - 1.25) < 0.05 ? [make(main, p.seconds, "", true)] : [];
  });
}

// Clip folders of videos that were deleted in Drive: move them to Drive's trash too, when asked.
async function clearLeftovers() {
  const n = leftovers.length;
  if (!await ask(`Delete the clips of ${n} deleted video${n === 1 ? "" : "s"}?`,
    "Their finished videos are already gone from Google Drive. This moves their original clips to Drive's trash as well, where you can get them back for about 30 days.",
    { confirmLabel: "Delete clips", danger: true })) return;
  for (const p of leftovers) await postJson(`${DRIVE}/${p.id}`, { trashed: true }, "PATCH");
  toast("Clips moved to Drive's trash.", "ok");
  await refreshVideos();
}

const driveId = (link) => /\/file\/d\/([^/]+)/.exec(link || "")?.[1]; // the file id inside a Drive link
const failures = new Map();    // error.json id -> the note the engine left: {doing, reason, voice_spent}
const finished = new Map();    // result.json id -> {seconds: the video's length, youtube: its link if it was uploaded}
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

const STATUS = {
  new: ["Not started", "circle"], starting: ["Starting…", "spinner"], writing: ["Writing script…", "spinner"],
  building: ["Building video…", "spinner"], script: ["Script ready", "check"], done: ["Completed", "check"], failed: ["Failed", "alert"],
  blocked: ["Can't be completed", "alert"],
  preparing: ["Preparing playback…", "spinner"],
};
const isWorking = (key) => ["starting", "writing", "building", "preparing"].includes(key);

function statusOf(p) {
  // Run titles are "<folder> · script|video" (run-name in make_vlog.yml). Newest first.
  const run = runs.find((r) => r.title.startsWith(p.name + " · "));
  if (run && run.status !== "completed") return { key: run.title.endsWith("script") ? "writing" : "building", run };
  // Made and saved, but Drive can't play it yet: not "Done" until it can actually be watched.
  if (p.done) return { key: p.preparing ? "preparing" : "done" };
  if (p.blocked) return { key: "blocked", run };
  if (run?.conclusion === "failure") return { key: "failed", run };
  if (p.scriptId) return { key: "script" };
  return { key: "new" };
}

function badge(key) {
  const [label, shape] = STATUS[key];
  // Completed, Failed and Can't be completed are rubber stamps: words only (see .badge.done).
  const stamp = ["done", "failed", "blocked"].includes(key);
  return h("span", { className: "badge " + key }, !stamp && icon(shape, shape === "spinner" ? "spin" : ""), label);
}

// The corner tag saying what kind of video this is.
const formTag = (form) => form && h("span", { className: "vtype" }, icon(form === "short" ? "phone" : "video"), form === "short" ? "Short" : "Long");

async function startRun(name, scriptOnly) {
  await getReady();
  // Never two builds of one video at once (a second would race the first, and could pay twice).
  const fresh = await api("runs").catch(() => runs);
  if (fresh.some((r) => r.title.startsWith(name + " · ") && r.status !== "completed")) {
    throw new Error(`"${name}" is already being made. Wait for it to finish (watch it in Progress), then try again.`);
  }
  await api("run", { folder: name, script_only: scriptOnly });
  toast(scriptOnly ? "Writing your script. Keep this tab open: you'll get a notification when it's ready." : "Building your video. Keep this tab open: you'll get a notification when it's done.");
}

// Before anything is made: the keys must be in, the Google sign-in fresh enough to last, and notifications offered.
// Called straight from a click, because browsers only open Google's window then.
async function getReady() {
  if (!K.ready()) { showKeys(); throw new Error("Connect your keys first, then try again."); }
  if (window.demo) return;
  if (window.Notification?.permission === "default") Notification.requestPermission().catch(() => {});
  if (G.minutesLeft() < 25) await G.signIn().then(drawAccounts, () => {}); // if it doesn't work now, a pop-up asks when it's needed
}
function notify(title, body) {
  if (window.Notification?.permission !== "granted" || document.hasFocus()) return;
  try { new Notification(title, { body }).onclick = () => window.focus(); } catch { /* phones don't allow it from a page */ }
}

// ---------- Video Settings (right column) ----------

let saveTimer;
// Changes one setting, redraws whatever shows it, and saves a moment later (so typing doesn't save per letter).
function set(key, value) {
  settings[key] = value;
  drawStyles(); drawFormats(); drawChips(); drawPresets();
  $("saved").textContent = "Saving…";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      settingsId = await writeJson("settings.json", settings, F.root, settingsId);
      $("saved").textContent = "Saved";
    } catch (e) {
      $("saved").textContent = "Not saved";
      toast(e.message, "error");
    }
  }, 700);
}

// The voices in the person's ElevenLabs account, and which one is the default. They join the ones added in My Voices.
let myVoices = { voices: [], voice: "" };
const allVoices = () => [...settings.voices, ...myVoices.voices.filter((v) => !settings.voices.some((s) => s.id === v.id))];
const defaultName = () => { const v = allVoices().find((x) => x.id === myVoices.voice); return v ? `${v.name} (default)` : "Default voice"; };
function gotVoices(now) {
  myVoices = now;
  if (settings.voice && !allVoices().some((v) => v.id === settings.voice)) settings.voice = ""; // from an account no longer connected
  drawSettings(); drawChips();
}

function drawSettings() {
  drawPresets();
  const toggle = (key) => h("input", { type: "checkbox", className: "switch", checked: settings[key], ariaLabel: key, onchange: (e) => set(key, e.target.checked) });
  const row = (shape, title, sub, control, wide) => h("div", { className: "set" + (wide ? " wide" : "") },
    h("div", { className: "ico" }, icon(shape)),
    h("div", {}, h("b", {}, title), h("small", {}, sub), wide && control),
    !wide && control);

  const group = (title) => h("div", { className: "set-group" }, title);
  // The order follows how a video comes together: what is said, what is heard, what is seen,
  // then what is made and where it goes. Every row has a matching button, in the same order,
  // in drawChips() (step 4). Keep the two in step.
  $("settingsRows").replaceChildren(
    group("Script and voice"),
    row("voice", "Voice (ElevenLabs)", "", h("select", { ariaLabel: "Voice", onchange: (e) => {
      // The last option opens My Voices instead of being a choice: put the voice back first.
      if (e.target.value === "+voices") { e.target.value = settings.voice; return showVoices(); }
      set("voice", e.target.value);
    } },
      h("option", { value: "" }, defaultName()),
      // One group per tag: "Female voices", "Male voices", "Neutral voices". Untagged voices count as neutral.
      Object.entries(GENDERS).map(([key, label]) => {
        const tagged = allVoices().filter((v) => (GENDERS[v.gender] ? v.gender : "neutral") === key);
        return tagged.length && h("optgroup", { label: label + " voices" },
          tagged.map((v) => h("option", { value: v.id, selected: v.id === settings.voice }, v.name)));
      }),
      h("option", { value: "+voices" }, "+ Add or change voices…")), true),
    row("chat", "Narration", "Your own story, facts about what's on screen, or both", h("select", { ariaLabel: "Narration", onchange: (e) => set("tone", e.target.value) }, optionsFor(TONES, settings.tone)), true),
    row("mic", "Keep My Voice", "When you talk on camera, the narrator waits and you're heard", toggle("keep_voice")),
    row("eye", "Review Script First", "Nothing is spent on voice until you approve", toggle("review")),

    group("Length and clips"),
    row("clock", "Video Length", lengthHint(), h("select", { ariaLabel: "Video length", onchange: (e) => { set("length", Number(e.target.value)); drawSettings(); } }, optionsFor(LENGTHS, String(settings.length))), true),
    row("video", "Clips", "Best moments: the AI keeps the best parts of each clip. Whole clips: every clip plays start to finish.", h("select", { ariaLabel: "Clips", onchange: (e) => set("clip_use", e.target.value) }, optionsFor(CLIP_USE, settings.clip_use)), true),
    row("sparkle", "Moments per Clip", settings.length && settings.clip_use !== "whole" ? "Set by Video Length" : "How many best parts the AI takes from each clip (in Whole clips, how many get narrated)",
      h("select", { ariaLabel: "Moments per clip", disabled: Boolean(settings.length) && settings.clip_use !== "whole", onchange: (e) => set("moments", Number(e.target.value)) }, optionsFor(MOMENTS, String(settings.moments))), true),

    group("Sound"),
    row("music", "Background Music", myTracks.length ? "A quiet track under the voice" : "A quiet track under the voice. Add your first track in My Music.", toggle("music")),
    row("music", "Music Mood", "", h("select", { ariaLabel: "Music mood", onchange: (e) => {
      if (e.target.value === "+music") { e.target.value = settings.music_mood; return showMusic(); }
      set("music_mood", e.target.value);
    } }, musicOptions(settings.music_mood)), true),
    row("sound", "Clip Sound", "Your clips' own sound, quietly under the voice. Off mutes it.", toggle("clip_sound")),

    group("Words on screen"),
    row("cc", "Captions", "Words on screen as they're spoken", toggle("captions")),
    row("sparkle", "Pop-up Words", "A key word pops up as it's said, like a place name. Colours are picked to suit each video.", h("select", { ariaLabel: "Pop-up words", onchange: (e) => set("popups", e.target.value) }, optionsFor(POPUPS, settings.popups)), true),
    row("pin", "Place Names", "Shows where you are (\"Bogotá, Colombia\") from your phone's location in the clip", toggle("places")),
    row("drop", "Watermark", "", [
      h("input", { type: "text", placeholder: "@YourChannel (empty = none)", value: settings.watermark, maxLength: 40, ariaLabel: "Watermark text", oninput: (e) => set("watermark", e.target.value.trim()) }),
      h("select", { ariaLabel: "Watermark corner", onchange: (e) => set("watermark_position", e.target.value) }, optionsFor(CORNERS, settings.watermark_position)),
    ], true),

    group("Look"),
    row("layout", "Clips That Don't Fit", "Like a tall phone clip in a wide video", h("select", { ariaLabel: "Clips that don't fit", onchange: (e) => set("fill", e.target.value) }, optionsFor(FILLS, settings.fill)), true),
    row("arrow", "Transitions", "How one clip changes to the next", h("select", { ariaLabel: "Transitions", onchange: (e) => set("transitions", e.target.value) }, optionsFor(TRANSITIONS, settings.transitions)), true),
    row("sparkle", "Intro Card", "Opens with the video's title", toggle("intro")),
    row("sparkle", "Outro Card", "Ends with a thanks and a subscribe reminder", toggle("outro")),

    group("Extras and publishing"),
    row("yt", "Upload to YouTube", "Private, unless you pick a publish time below", toggle("youtube")),
    row("cal", "Publish On", "YouTube makes it public then. Empty = stays private.", h("input", {
      type: "datetime-local", ariaLabel: "Publish on", value: localTime(settings.publish_at),
      onchange: (e) => set("publish_at", e.target.value ? new Date(e.target.value).toISOString() : ""),
    }), true));
}

// "2026-10-20T15:00:00.000Z" -> "2026-10-20T11:00" in this computer's time, for a datetime-local box.
const localTime = (iso) => (iso ? new Date(new Date(iso) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

// Presets: named copies of the settings below (not voices, account or one-off choices like YouTube).
const PRESET_KEYS = ["style", "formats", "voice", "tone", "keep_voice", "review", "music", "music_mood", "clip_sound", "clip_use", "moments", "length",
  "captions", "popups", "fill", "transitions", "intro", "outro", "places", "watermark", "watermark_position"];
const currentPreset = () => Object.entries(settings.presets || {})
  .find(([, saved]) => PRESET_KEYS.every((k) => !(k in saved) || JSON.stringify(saved[k]) === JSON.stringify(settings[k])))?.[0] || "";

// The Presets box at the top of the right column: pick one to switch every setting to it,
// or press Save as Preset to keep the current settings under a name.
async function savePreset() {
  const name = (await ask("Save as a preset", "Give your current settings a name, like \"Travel, long + 2 Shorts\".", { confirmLabel: "Save", input: currentPreset() }))?.trim();
  if (!name) return;
  set("presets", { ...settings.presets, [name]: Object.fromEntries(PRESET_KEYS.map((k) => [k, settings[k]])) });
  toast(`Saved as "${name}".`, "ok");
}

function drawPresets() {
  const now = currentPreset();
  const names = Object.keys(settings.presets || {});
  $("presetBox").replaceChildren(h("select", {
    ariaLabel: "Presets",
    onchange: async (e) => {
      const pick = e.target.value;
      e.target.value = now;
      if (pick === "+delete") {
        if (!await ask(`Delete the preset "${now}"?`, "Your current settings stay as they are.", { confirmLabel: "Delete", danger: true })) return;
        const { [now]: _, ...rest } = settings.presets;
        set("presets", rest);
      } else if (pick) {
        Object.assign(settings, settings.presets[pick]);
        set("presets", settings.presets); // saves everything
        toast(`Switched to "${pick}".`, "ok");
      }
      drawSettings();
    },
  },
  !now && h("option", { value: "", selected: true }, names.length ? "Custom (no preset)" : "No presets yet"),
  names.map((n) => h("option", { value: n, selected: n === now }, n)),
  now && h("option", { value: "+delete" }, `− Delete "${now}"`)));
}

// ---------- Help & Support ----------
// How to use VlogMe, one entry per feature. Every new feature or setting gets an entry here
// (a standing rule, see CLAUDE.md), under the same name it has on the page.
const HELP = [
  ["Getting started", [
    ["How it works", "Add your own clips and photos, pick a style and a format, and press Create My Video. VlogMe watches your footage, writes a script, records a voiceover, edits everything together with music and effects, and saves the finished video to your Google Drive (and YouTube, if you want). Your videos are made right here in your browser, so keep this tab open and your computer awake until it says Completed. If the tab closes, nothing is lost: press Try again and it carries on with what was already done."],
    ["Changing the order", "In step 1's list, your video uses the items in the order shown. Hold the three dots at the left of an item and drag it where you want it, or move it one place at a time with the up and down arrows. Each item shows where it came from (your device, Google Drive or Google Photos), each in its own colour. Google Photos doesn't keep the order you picked things in, so check the list after adding from there."],
    ["Use whole clip / Always use", "The star button on each item in step 1's list. On a video, Use whole clip plays that clip start to finish, even when the rest of the video uses Best moments: its best moments are still narrated, and the rest of it plays with its own sound. On a photo, Always use makes sure the photo is in the video. Press it again to turn it off. Marked clips make the video longer than the Video Length you picked."],
    ["1. Upload Your Media", "Name the video, then add clips and photos: drag them in, pick them from Google Drive or Google Photos, or choose them from your computer or phone. They play in the order shown in the list, always: drag an item by its three dots, or use the arrows, to change it."],
    ["2. Choose Your Style", "What the video is about: travel, cooking, fitness, pets, home tours, food reviews, unboxing and so on (18 in all). It sets the voice and the kind of things the script talks about."],
    ["3. Choose Your Format", "Tick the versions you want, as many as you like: 16:9 YouTube (widescreen, ticked to start with), 4:5 Instagram feed (the tallest shape Instagram's feed shows), and 9:16 Shorts (3 short cuts of the best parts, for YouTube Shorts, Reels and TikTok). They all come from the same script and voiceover, so the extra ones cost no voice credits, but each full-length one adds to the build time. YouTube or Instagram must be ticked: Shorts are cut from the full video. With Upload to YouTube on, the 16:9 video and the Shorts go to YouTube; the Instagram version is saved to your Google Drive for you to post yourself. Instagram takes a video up to 15 minutes from a phone or scheduling tool, so a longer Instagram version is made in even parts (Part 1 of 2, and so on), each one a card in My Feeds. You can add or remove versions later in Re-edit, for free. The Instagram version always fills its frame (no blurred borders): wide clips have their sides trimmed, keeping the middle."],
    ["4. Customize Your Video", "A button for every Video Setting, so you can check them before you start. Press one to jump to that setting. Add notes for the script: where you were, who's in it, what happened. That's what makes it sound like you."],
    ["Keys", "VlogMe uses two keys of your own: Google Gemini (free; it watches your clips and writes the script) and ElevenLabs (the voiceover). Press Keys in the menu to add or change them; the steps for getting each one are there. Quick Access shows whether each one is connected. They stay in this browser and only go to Google and ElevenLabs; signing out removes them, and so does Disconnect."],
    ["Set up ElevenLabs", "1. Sign up for ElevenLabs with the link below. 2. In ElevenLabs, open Developers, then API Keys, and press Create Key. 3. Turn Restrict Key off and create the key. It works for your whole ElevenLabs account, so don't share it. 4. Copy the key straight away: it starts with sk_ and is only shown once. Don't copy the key's ID (a long string that doesn't start with sk_), it won't work. 5. Press Keys in VlogMe's menu, paste it there and press Save and check. If it says what's wrong (key ID used, missing permission), fix that in ElevenLabs.", ["Sign up for ElevenLabs", ELEVENLABS_LINK]],
    ["What costs money", "Only the voiceover (ElevenLabs), and only once per script. Writing scripts, rewriting parts, Shorts and re-edits don't record the voice again. With Review Script First on, nothing is spent until you approve the script."],
  ]],
  ["Video Settings", [
    ["Presets", "The Presets box at the top right. Press Save as Preset to keep your current settings under a name (\"Travel, long + 2 Shorts\"), then pick it from the list to switch every setting to it in one go. Change any setting and it shows Custom again until you save or pick a preset. Pick Delete from the list to remove the one you're on."],
    ["Voice (ElevenLabs)", "The narrator's voice. Pick \"+ Add or change voices…\" at the bottom of the list to add your own ElevenLabs voices (including a clone of your own voice)."],
    ["Narration", "How the story is told. Personal story: first person, like talking to a friend. Informative: facts about what's on screen (\"Did you know…\"). Mix of both: mostly personal, with a fact now and then."],
    ["Keep My Voice", "When you talk on camera, the narrator stops and you're heard instead."],
    ["Review Script First", "You get a notification when the script is written. You read it, change it if you like, and approve it before anything is spent on the voice."],
    ["Video Length", "About how long the finished video should be: 1, 3, 5, 10, 15, 20 or 30 minutes, or Auto (as long as the best moments run). The AI looks for enough good moments in your clips to fill that time and writes the narration to match, so it lands close, not to the second. Your clips need to add up to at least that long (a 10-minute video needs more than 10 minutes of footage). Longer videos use more voice credits: about 800 characters a minute, so 10 minutes is about 8,000; the setting warns you when that's more than you have left. In Whole clips your footage sets the length, so this is ignored. No video runs longer than 30 minutes, whatever the settings: longer ones can't be built in time. When a length is picked, Moments per Clip is set for you."],
    ["Clips", "Best moments: the AI watches every minute of each clip and keeps its best parts, so the video moves along. Whole clips: every clip plays start to finish, like a full walkthrough; the AI narrates its best moments and the rest plays with its own sound. If your clips add up to more than 30 minutes, the stretches between the narrated moments are shortened so the video ends at 30 minutes. You can switch an already-made video between the two with Re-edit, for free."],
    ["Moments per Clip", "How many best parts (2 to 5) the AI takes from each clip. In Whole clips it's how many moments of each clip get narrated. When a Video Length is picked, it's worked out for you."],
    ["Background Music", "A quiet track under the voice. Music Mood picks the kind of music: upbeat, calm, inspiring, hip-hop & beats, fun & happy, cinematic & epic, lo-fi & chill, acoustic & warm, romantic & piano, energetic & workout, jazz & café, luxury & elegant, or tech & modern. The music comes from your own tracks: add some in My Music and give each a mood. If none has the mood you picked, any of your tracks is used; with no tracks, the video has no music."],
    ["My Music", "Your own background tracks, in the sidebar. Press Add tracks and pick MP3s from your computer (a song you downloaded from Pixabay Music, your own music, anything you're allowed to use). They're kept in VlogMe Free › Music in your Google Drive. Give each a mood (Upbeat, Calm…) and it's used for that mood and for Any mood; leave it on Only when picked and it's used when you choose it, or when nothing else fits. Under Music Mood you can pick Any of my tracks, or one track for a video. Rename a track by typing a new name, play it with ▶, remove it with the bin (it goes to Drive's trash). YouTube sometimes flags popular free tracks with a copyright claim; disputing it with the track's licence usually clears it."],
    ["Clip Sound", "Your clips' own sound (wind, crowds, waves) quietly under the voice. Off mutes it."],
    ["Captions", "The words appear on screen as they're spoken, highlighted word by word."],
    ["Pop-up Words", "A key word, like a place or a dish, pops up as it's said. Pick the size, from small at the top to a full-screen colour card. The colours are chosen to suit each video."],
    ["Place Names", "Shows where you are (\"Bogotá, Colombia\") whenever the place changes, read from the location your phone saves in the clip. Clips without a location (most photos, some Google Photos copies) are skipped."],
    ["Watermark", "Your channel name in a corner of your choice, all the way through."],
    ["Clips That Don't Fit", "What to do when a clip has a different shape from the video, like a tall phone clip in a wide video: blurred background, black bars, two clips side by side, or crop to fill."],
    ["Transitions", "How one clip changes to the next: straight cuts, smooth fades, dynamic slides, fade through black, a white flash, zoom in, wipes, blur, or a mix of them all. All free."],
    ["Intro Card", "Opens the video with its title."],
    ["Outro Card", "Ends with a thanks and a reminder to subscribe."],
    ["Shorts", "Tick 9:16 Shorts in step 3 and you get three tall Shorts cut from the best parts of the video, each with its own title. They reuse the voiceover, so they cost nothing extra. (If the video has fewer good stretches, you may get fewer.)"],
    ["Upload to YouTube", "Uploads the finished video (and its Shorts) to your channel as private, with title, description, chapters, tags and thumbnail. It switches back off after each video. If YouTube refuses an upload (it limits how many a day), the video is still saved in your Google Drive and How it went says why."],
    ["Publish On", "Pick a date and time and YouTube makes the video public then by itself. Leave it empty and it stays private until you publish it."],
  ]],
  ["Your videos", [
    ["Your Recent Videos, Shorts and Feeds", "Your newest videos, Shorts and Instagram feed videos, one row each. View all shows everything; the search box above finds a video by name. Press Play on a feed video to watch it and copy a ready-made Instagram caption (title, description and up to 5 hashtags)."],
    ["What the labels mean", "Not started, Writing script, Script ready (waiting for you), Building video, Preparing playback (Google Drive is getting it ready to play, a few minutes), Completed. Failed means it stopped and can be tried again. Can't be completed means it stopped after the voice was paid for, so it isn't run again: press See why."],
    ["Review script", "Read and edit the script before it's built: the title, description, thumbnail words, each part's text and pop-up word, and which clip each part plays over. Rewrite redoes a single part, optionally the way you ask (\"funnier\"). Approve and build when it reads right."],
    ["Play", "Watch the finished video, copy its title, description and hashtags, and see its Shorts and Instagram versions."],
    ["Redo", "At the bottom of Re-edit: makes the video again from scratch with the same clips. The AI watches them again, writes a new script and records a new voiceover, so it costs voice credits (it tells you about how many first, and asks). You can change the Style, Voice, Narration, Video Length, Moments per Clip, Keep My Voice, Review Script First and the Notes for the script for it, as well as everything in Re-edit. The old script and voiceover go to Drive's trash and the new video replaces the old one. With Review Script First on, you approve the new script before anything is charged. A video that can't be completed can be redone the same way from its What went wrong window. Not possible once Clean Up Storage has removed the video's clips."],
    ["Re-edit", "Change how a finished video looks and sounds (format, captions, pop-ups, music, transitions, watermark, Shorts and more) and build it again from the same script and voiceover, with no new voice charge. The new version replaces the old one in Google Drive. Copies already on YouTube stay there."],
    ["Chapters", "When the video is long enough, its description gets chapters (\"0:00 Arriving in Bogotá\") so viewers can jump around on YouTube."],
    ["How it went", "Open a finished video to see how long it took to make, anything it ran into along the way and got past on its own (Google being busy, a clip retried or skipped), and a Show the full log button for every step it took. Only shown for videos made recently (the newest 40 runs)."],
    ["Playlist idea", "A finished video comes with a name for a YouTube playlist it fits in, worded the way people search (like \"Thailand Travel Vlogs 2026\"). Copy it when you make the playlist in YouTube Studio. Write a new description and thumbnail ideas writes a new one too."],
    ["Thumbnail ideas", "A finished video comes with three Thumbnail ideas: complete prompts to paste into ChatGPT (or another AI image tool) to make a YouTube thumbnail for it, each with a catchy text on it. Attach a photo of yourself in ChatGPT and it uses your face. Each has its own Copy button. Under them, Write a new description and thumbnail ideas has Google's AI write a fresh YouTube description and three new ideas from the video's script (free, no voice credits); they replace the old ones here. Videos made before version 1.11.0 can get them this way. YouTube isn't changed: paste the new description there yourself."],
    ["Voice credits used", "The credits a video used show at the top, next to its length; open a finished video and scroll down to see how many voice characters it used, about how many minutes of narration that is, what share of your month it took, and about how many more videos like it you could make with what's left. Re-editing a video doesn't use any more."],
    ["How many more videos", "Under Voice Credits: about how many more videos your credits left will cover, worked out from what your own recent videos used (their voiceovers), and how many that is per week until your credits reset. With a Video Length picked it also shows how many fit at that length. Before your first video it assumes a typical 4-minute one. Videos where you talk a lot on camera use less, so you'll often get more than it says."],
    ["Voice Credits", "How much of this month's ElevenLabs voice allowance you've used, how much is left (and about how many minutes of narration that is), and when it resets. It turns orange when you're running low. Checking it is free. The voiceover is the only part of VlogMe that costs money."],
    ["Progress", "A bar for each video being made right now, at the top right, so you can watch it without scrolling: what it's doing (looking at your clips, writing the script, recording the voiceover, putting it together, saving it) and how far along it is. Start as many as you like: they're made one after another. When one finishes it shows Completed for 10 minutes (press ✕ to clear it sooner), then it's gone; it's in Your Recent Videos as usual. If one didn't finish (in the last 3 days), it stays here with a Why? button: press it to see what went wrong and Try again from there. Press ✕ to clear it from Progress (it stays in Your Recent Videos)."],
    ["Clean Up Storage", "Everything VlogMe makes is kept in the VlogMe Free folder in your Google Drive. Working files are the original clips and voiceovers of finished videos, kept so you can Re-edit them: clean them up and the finished videos stay, but can't be Re-edited any more. Finished videos cleans up every finished video, Short and thumbnail (copies on YouTube stay). Videos you haven't made yet are never touched. Open folder shows the files in Google Drive. Cleaned-up files go to Drive's trash for about 30 days and still use space there until you empty it. Refresh reloads the dashboard."],
    ["Rename and delete", "The pencil renames a video or a Short; the bin moves it to Google Drive's trash, where you can get it back for about 30 days. A Short already on YouTube keeps its old title there: change it in YouTube Studio."],
  ]],
  ["Your account", [
    ["My Voices", "Add ElevenLabs voices by their voice ID and tag them female, male or neutral so they're easy to find in the Voice list."],
    ["Quick Access", "What VlogMe is connected to: Google Drive (where everything is saved), Google Photos, YouTube, Google Gemini and ElevenLabs. The first three connect by themselves when you sign in and disconnect when you sign out; the last two connect when you add your keys. If one says Disconnected, press Connect next to it (for YouTube, leave its box ticked on Google's page)."],
    ["Your profile", "Press your name at the top right to change your photo or sign out."],
  ]],
];

function showHelp() {
  openSheet("Help & Support",
    h("div", { className: "help" },
      h("p", { className: "muted" }, "How VlogMe works and what each feature does. Press a topic to open it."),
      h("div", { className: "copy" }, h("div", {}, h("h3", {}, "New to ElevenLabs?"),
        h("p", {}, "VlogMe's voiceovers are made by ElevenLabs, on your own account. Sign up, then press Keys in the menu and follow the steps there.")),
        h("a", { className: "btn small primary", href: ELEVENLABS_LINK, target: "_blank", rel: "noopener" }, "Sign up for ElevenLabs")),
      HELP.flatMap(([section, topics]) => [
        h("h3", {}, section),
        ...topics.map(([title, text, link]) => h("details", {}, h("summary", {}, title), h("p", {}, text),
          link && h("a", { className: "btn small primary", href: link[1], target: "_blank", rel: "noopener", style: "margin-top:.6rem" }, link[0]))),
      ])));
}

// ---------- Create a video (steps 1 to 4) ----------

const noPhoto = new Set(); // styles found to have no picture, so each is only asked for once
function drawStyles() {
  $("styles").replaceChildren(...Object.entries(STYLES).map(([key, [label, picture, hue]]) => {
    const tile = h("button", { className: "tile-btn", ariaPressed: String(settings.style === key), onclick: () => set("style", key) },
      // web/styles/<style>.jpg, if someone has put a picture there; otherwise the emoji on a colour.
      !noPhoto.has(key) && h("img", { className: "photo", src: `styles/${key}.jpg`, alt: "", onload() { tile.classList.add("has-img"); }, onerror() { noPhoto.add(key); this.remove(); } }),
      h("span", { className: "pic", ariaHidden: "true" }, picture), h("span", { className: "cap" }, label));
    tile.style.background = `linear-gradient(160deg, hsl(${hue} 70% 45%), hsl(${(hue + 40) % 360} 65% 18%))`;
    return tile;
  }));
  const label = STYLES[settings.style]?.[0] || "Vlog";
  $("inspire").href = "https://www.youtube.com/results?search_query=" + encodeURIComponent(label + " vlog");
  $("inspireText").textContent = `See what popular ${label} videos look like on YouTube.`;
}

function drawFormats() {
  $("formats").replaceChildren(...Object.entries(FORMATS).map(([key, [ratio, use, w, ht]]) => {
    const shape = h("span", { className: "shape" });
    shape.style.cssText = `width:${w}px;height:${ht}px`;
    const on = settings.formats.includes(key);
    return h("button", { className: "format", ariaPressed: String(on), onclick: () => {
      const next = on ? settings.formats.filter((f) => f !== key) : [...settings.formats, key];
      if (!next.some((f) => FULL.includes(f))) return toast("Keep YouTube or Instagram ticked: Shorts are cut from the full video.");
      set("formats", Object.keys(FORMATS).filter((f) => next.includes(f))); // always in card order
    } }, shape, h("div", {}, h("b", {}, ratio), h("small", {}, use)));
  }));
}

// Step 4 shows the current Video Settings at a glance. Pressing one jumps to that setting.
function drawChips() {
  const picked = allVoices().find((v) => v.id === settings.voice);
  const voice = picked ? `${picked.name} (${GENDERS[picked.gender] || GENDERS.neutral})` : defaultName();
  const chip = (shape, colour, title, value, card = "settingsCard") => {
    const tile = h("div", { className: "ico" }, icon(shape));
    tile.style.background = colour;
    return h("button", { className: "chip-btn", onclick: () => $(card).scrollIntoView({ block: "center" }) },
      tile, h("div", {}, h("b", {}, title), h("small", {}, value)));
  };
  const onOff = (key) => (settings[key] ? "On" : "Off");
  // One button per row of Video Settings, in the same order (script and voice, length and clips,
  // sound, words on screen, look, extras and publishing). Add a row there, add its button here.
  $("chips").replaceChildren(
    chip("bolt", "#64748b", "Preset", currentPreset() || "Custom", "presetCard"),
    chip("voice", "#8b5cf6", "Voice", voice),
    chip("chat", "#eab308", "Narration", (TONES[settings.tone] || TONES.personal).split(" (")[0]),
    chip("mic", "#f97316", "Keep My Voice", onOff("keep_voice")),
    chip("eye", "#84cc16", "Review Script First", onOff("review")),
    chip("clock", "#6366f1", "Video Length", (LENGTHS[settings.length] || LENGTHS[0]).replace("About ", "~").split(" (")[0]),
    chip("video", "#0d9488", "Clips", CLIP_USE[settings.clip_use] || CLIP_USE.best),
    chip("sparkle", "#d946ef", "Moments per Clip", settings.length && settings.clip_use !== "whole" ? "Set by length" : MOMENTS[settings.moments] || MOMENTS[3]),
    chip("music", "#f59e0b", "Background Music", settings.music ? `On  •  ${musicChoices()[settings.music_mood] || MOODS.any}` : "Off"),
    chip("sound", "#22c55e", "Clip Sound", settings.clip_sound ? "On" : "Muted"),
    chip("cc", "#14b8a6", "Captions", onOff("captions")),
    chip("sparkle", "#f43f5e", "Pop-up Words", POPUPS[settings.popups].split(" (")[0]),
    chip("pin", "#10b981", "Place Names", onOff("places")),
    chip("drop", "#ec4899", "Watermark", settings.watermark ? `${settings.watermark}  •  ${CORNERS[settings.watermark_position] || CORNERS["top-left"]}` : "None"),
    chip("layout", "#3b82f6", "Clips That Don't Fit", FILLS[settings.fill]),
    chip("arrow", "#0ea5e9", "Transitions", (TRANSITIONS[settings.transitions] || TRANSITIONS.none).split(" (")[0]),
    chip("sparkle", "#a855f7", "Intro Card", onOff("intro")),
    chip("sparkle", "#6366f1", "Outro Card", onOff("outro")),
    chip("yt", "#ef4444", "YouTube", settings.youtube ? "Uploading" : "Not uploading"),
    chip("cal", "#f43f5e", "Publish On", settings.publish_at ? new Date(settings.publish_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Stays private"));
  $("createNote").textContent = settings.review
    ? "We write the script first and let you know. You approve it here, then we build the video. Keep this tab open while it works."
    : "We write the script, record the voice and build the video in one go. Keep this tab open while it works.";
}

// The small picture beside a chosen file. Videos are green with a play mark, photos purple
// with a picture mark; the real picture goes on top once the browser can show it.
function fileThumb(f) {
  const box = h("div", { className: "fthumb " + f.kind }, icon(f.kind === "photo" ? "image" : "play"));
  const gone = function () { this.remove(); };
  if (f.file && f.kind === "video") {
    // The browser shows the frame half a second in. Phone formats it can't play just keep the green tile.
    box.append(h("video", { src: f.thumb + "#t=0.5", muted: true, preload: "metadata", playsInline: true, onerror: gone }));
  } else if (f.thumb) {
    box.append(h("img", { src: f.thumb, alt: "", referrerPolicy: "no-referrer", onerror: gone }));
  }
  box.append(h("span", { className: "kind" }, icon(f.kind === "photo" ? "image" : "play")));
  return box;
}

let dragging = false; // a row is being held: the list is redrawn when it's let go
function drawFiles() {
  if (dragging) return;
  const move = (f, by) => () => {
    const i = chosen.indexOf(f);
    chosen.splice(i + by, 0, ...chosen.splice(i, 1));
    drawFiles();
  };
  // Hold the three dots to drag the whole row. Its neighbours step aside in the page; the order itself changes on letting go.
  const drag = (f) => (down) => {
    if (down.button || dragging) return;
    down.preventDefault(); // no text gets selected on the way
    const grip = down.currentTarget, row = grip.closest("li"), ul = $("files");
    const rows = () => [...ul.children].filter((li) => li.matches(".clip-row"));
    const held = down.clientY - row.getBoundingClientRect().top;
    let y = down.clientY;
    dragging = true;
    row.classList.add("dragging");
    grip.setPointerCapture(down.pointerId);
    const follow = () => {
      if (!dragging) return;
      place();
      // Near the edge of the list, scroll it on; near the edge of the window, the page, while there is more list that way.
      const box = ul.getBoundingClientRect(), near = (top, bottom) => (y < top + 36 ? -7 : y > bottom - 36 ? 7 : 0);
      ul.scrollTop += near(Math.max(box.top, 0), Math.min(box.bottom, innerHeight));
      const by = near(0, innerHeight);
      if (by < 0 ? box.top < 0 : by && box.bottom > innerHeight) scrollBy({ top: by, behavior: "instant" });
      requestAnimationFrame(follow);
    };
    const place = () => {
      row.style.transform = "";
      const middle = (li) => { const r = li.getBoundingClientRect(); return r.top + r.height / 2; };
      const centre = y - held + row.offsetHeight / 2;
      // The neighbour moves, never the held row: taking that out of the page would end the drag.
      for (let li; (li = row.previousElementSibling) && centre < middle(li);) row.after(li);
      for (let li; (li = row.nextElementSibling)?.matches(".clip-row") && centre > middle(li);) row.before(li);
      row.style.transform = `translateY(${y - held - row.getBoundingClientRect().top}px)`;
      rows().forEach((li, i) => { li.querySelector(".pos").textContent = String(i + 1); });
    };
    const end = (e) => {
      if (e.pointerId !== down.pointerId) return;
      if (e.type === "pointerup") { y = e.clientY; place(); }
      const to = rows().indexOf(row), at = chosen.indexOf(f);
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      dragging = false;
      if (e.type === "pointerup" && at >= 0) chosen.splice(to, 0, ...chosen.splice(at, 1));
      drawFiles();
    };
    grip.onpointermove = (e) => { if (e.pointerId === down.pointerId) y = e.clientY; };
    grip.onpointerup = grip.onpointercancel = end;
    follow();
  };
  // Where each item came from, each in its own colour.
  const from = (f) => ({ Photos: ["src-photos", "from Google Photos"], Drive: ["src-drive", "from Google Drive"] })[f.from] || ["src-device", "from your device"];
  $("files").replaceChildren(
    ...chosen.map((f, i) => h("li", { className: "clip-row" },
      chosen.length > 1 && h("span", { className: "grip", title: "Hold and drag to move", onpointerdown: drag(f) }, icon("grip")),
      h("span", { className: "pos", ariaLabel: `Place ${i + 1}` }, String(i + 1)),
      fileThumb(f),
      h("span", { className: "name" }, f.name, h("small", {}, f.kind === "photo" ? "Photo" : "Video", megabytes(Number(f.size)) && "  •  " + megabytes(Number(f.size))),
        // Under the name: where it came from, and Must use (a video plays start to finish even with Best moments, a photo is always put in).
        h("span", { className: "tags" }, h("span", { className: "chip " + from(f)[0] }, from(f)[1]),
          h("button", { className: "keep", ariaPressed: String(Boolean(f.keep)), title: f.kind === "photo" ? "Always put this photo in the video" : "Play this whole clip, start to finish",
            onclick: () => { f.keep = !f.keep; drawFiles(); } }, icon("star"), f.kind === "photo" ? "Always use" : "Use whole clip"))),
      h("span", { className: "moves" }, h("button", { className: "x", ariaLabel: `Move ${f.name} up`, disabled: i === 0, onclick: move(f, -1) }, icon("up")),
      h("button", { className: "x", ariaLabel: `Move ${f.name} down`, disabled: i === chosen.length - 1, onclick: move(f, 1) }, icon("down")),
      h("button", { className: "x", ariaLabel: "Remove " + f.name, onclick: () => { chosen.splice(chosen.indexOf(f), 1); drawFiles(); } }, icon("x"))))),
    chosen.length > 1 ? h("li", { className: "muted" }, "Your video uses the clips in this order. Hold the three dots to drag one, or use the arrows.") : "");
}

const isPhoto = (type) => /^image\//.test(type || "");
function addFiles(list) {
  const ok = [...list].filter((f) => isMedia(f) || /\.(mov|mp4|m4v|mkv|avi|webm|jpe?g|png)$/i.test(f.name));
  // ponytail: these picture addresses are never released; fine for a page that reloads, revoke them if the list gets huge.
  chosen.push(...ok.map((file) => ({
    file, name: file.name, size: file.size,
    kind: isPhoto(file.type) || /\.(jpe?g|png)$/i.test(file.name) ? "photo" : "video",
    thumb: URL.createObjectURL(file),
  })));
  drawFiles();
}
// Resolves once every picture is in; tell(ready, all) is called as they arrive.
async function addPicked(list, tell = () => {}) {
  const fresh = list.filter((c) => !chosen.some((x) => x.id === c.id));
  chosen.push(...fresh);
  drawFiles();
  // Google Photos only hands out pictures to a signed-in request, so fetch each thumbnail and show it when it arrives.
  const waiting = fresh.filter((c) => c.baseUrl);
  let ready = 0;
  tell(0, waiting.length);
  await Promise.all(waiting.map(async (f) => {
    try { f.thumb = URL.createObjectURL(await photoFile(f.baseUrl + "=w160-h160-c")); drawFiles(); } catch { /* it keeps its plain tile */ }
    tell(++ready, waiting.length);
  }));
}

async function createVideo() {
  const title = $("vName").value.trim();
  if (!title) { $("vName").focus(); throw new Error("Give the video a name."); }
  if (title.includes(" · ")) throw new Error("The name can't contain \" · \".");
  if (projects.some((p) => p.name === title)) throw new Error("You already have a video with that name.");
  if (!chosen.length) throw new Error("Add at least one clip.");
  await getReady();
  // Two clips can share a name (phones reuse them), but the video's folder needs each to be its own.
  const names = new Set();
  for (const f of chosen) {
    const [, stem, ext] = /^(.*?)(\.[^.]*)?$/.exec(f.name);
    for (let n = 2; names.has(f.name.replace(/[^A-Za-z0-9._ -]/g, "_")); n++) f.name = `${stem} (${n})${ext || ""}`;
    names.add(f.name.replace(/[^A-Za-z0-9._ -]/g, "_"));
  }
  // Not everyone knows one video can come in every shape: offer the missing ones, for this video only.
  let formats = settings.formats;
  const missing = Object.keys(FORMATS).filter((f) => !formats.includes(f));
  if (missing.length) {
    const names = missing.map((f) => ({ horizontal: "a YouTube (16:9) version", portrait: "an Instagram (4:5) version", shorts: "3 Shorts" })[f]);
    const answer = await ask(`Also make ${names.join(" and ")}?`,
      "They come from the same script and voiceover, so they cost no extra voice credits. They do add some build time. Instagram versions are saved to your Google Drive for you to post.",
      { confirmLabel: "Yes, make them too", cancelLabel: `No, just ${formatNames(formats)}` });
    if (answer === undefined) return; // closed with Esc: nothing made
    if (answer) formats = Object.keys(FORMATS);
  }

  const step = (text, fraction) => { $("progressText").textContent = text; $("progressBar").hidden = false; $("progressBar").value = fraction; };
  window.onbeforeunload = () => "Clips are still uploading.";
  try {
    const files = chosen.filter((f) => f.file);
    const fromDrive = chosen.filter((f) => f.from === "Drive");
    const fromPhotos = chosen.filter((f) => f.from === "Photos");
    const total = files.length + fromDrive.length || 1;
    step("Creating the folder…", 0);
    const folder = (await (await postJson(DRIVE, { name: title, mimeType: FOLDER, parents: [F.Inbox] })).json()).id;
    await writeJson("settings.json", withFormats({
      style: settings.style, voice_id: settings.voice, fill: settings.fill,
      captions: settings.captions, music: settings.music, music_mood: settings.music_mood, clip_sound: settings.clip_sound,
      keep_voice: settings.keep_voice, transitions: settings.transitions, popups: settings.popups, tone: settings.tone, clip_use: settings.clip_use, moments: settings.moments, length: settings.length, intro: settings.intro, outro: settings.outro,
      youtube: settings.youtube, publish_at: settings.youtube ? settings.publish_at : "", places: settings.places,
      watermark: settings.watermark, watermark_position: settings.watermark_position, notes: $("vNotes").value.trim(),
      // The list's order is the video's order, always (never re-sorted by filming time).
      order: chosen.map((f) => f.name),
      keep: chosen.filter((f) => f.keep).map((f) => f.name), // "Use whole clip" / "Always use"
      // The engine copies these into the folder when it starts.
      ...(fromPhotos.length && { photos: {
        sessions: [...new Set(fromPhotos.map((f) => f.session))],
        items: fromPhotos.map((f) => ({ id: f.id, name: f.name })),
      } }),
    }, formats), folder);
    for (const [i, f] of fromDrive.entries()) {
      step(`Copying from Drive, ${i + 1} of ${fromDrive.length}: ${f.name}`, i / total);
      await copyInto(f, f.name, folder);
    }
    for (const [i, f] of files.entries()) {
      engine.remember(folder, f.name, f.file); // so it needn't be downloaded again
      await uploadFile(f.file, folder, (done) => step(`Uploading ${i + 1} of ${files.length}: ${f.name} (${Math.round(done * 100)}%)`, (fromDrive.length + i + done) / total), f.name);
    }
    step("Starting…", 1);
    await startRun(title, settings.review);
  } finally {
    window.onbeforeunload = null;
  }
  chosen.length = 0;
  // Uploading to YouTube is chosen per video: it goes back to off so the next one can't upload by surprise.
  // Uploading and its publish time are one-off choices: back to off for the next video.
  if (settings.youtube || settings.publish_at) { settings.publish_at = ""; set("youtube", false); drawSettings(); }
  $("vName").value = $("vNotes").value = $("progressText").textContent = "";
  $("progressBar").hidden = true;
  drawFiles();
  await refreshVideos();
  $("videos").scrollIntoView();
}

// A small Google Drive browser: walk folders, tick videos/photos, hand them back.
function browseDrive(onDone) {
  const dlg = $("driveDialog");
  const path = [{ id: "root", name: "My Drive" }];
  const ticked = new Map();
  const listing = h("div", { className: "browser" });
  const crumb = h("div", { className: "crumb" });
  const count = h("span", { className: "count" });
  const addBtn = h("button", { className: "btn primary", onclick: () => { dlg.close(); onDone([...ticked.values()]); } }, "Add");
  const tally = () => { count.textContent = ticked.size ? `${ticked.size} selected` : ""; addBtn.textContent = ticked.size ? `Add ${ticked.size}` : "Add"; };

  async function open() {
    const here = path.at(-1);
    crumb.replaceChildren(
      h("span", {}, path.map((p) => p.name).join("  /  ")),
      path.length > 1 ? h("button", { className: "link", onclick: () => { path.pop(); open(); } }, icon("back"), "Back") : "");
    listing.replaceChildren(h("div", { className: "muted" }, "Loading…"));
    try {
      const items = await list(
        `'${here.id}' in parents and trashed=false and (mimeType='${FOLDER}' or mimeType contains 'video/' or mimeType='image/jpeg' or mimeType='image/png')`,
        "id,name,mimeType,size,thumbnailLink", "folder,name");
      listing.replaceChildren(...[
        ...items.map((f) => f.mimeType === FOLDER
          ? h("button", { onclick: () => { path.push(f); open(); } }, icon("folder"), f.name)
          : h("label", {},
              h("input", { type: "checkbox", checked: ticked.has(f.id), onchange: (e) => { e.target.checked ? ticked.set(f.id, { id: f.id, name: f.name, size: f.size, from: "Drive", kind: isPhoto(f.mimeType) ? "photo" : "video", thumb: f.thumbnailLink }) : ticked.delete(f.id); tally(); } }),
              f.name, h("span", { className: "size" }, megabytes(Number(f.size))))),
        !items.length && h("div", { className: "muted" }, "No folders, videos or photos here."),
      ].filter(Boolean));
    } catch (e) {
      listing.replaceChildren(h("div", {}, e.message));
    }
  }

  dlg.replaceChildren(
    h("div", { className: "dlg-head" }, h("h2", {}, "Choose from Google Drive"),
      h("button", { className: "x", ariaLabel: "Close", onclick: () => dlg.close() }, icon("x"))),
    crumb, listing,
    h("div", { className: "dlg-foot" }, count, addBtn, h("button", { className: "btn", onclick: () => dlg.close() }, "Cancel")));
  dlg.showModal();
  open();
}

// A small window in the middle of this one, so picking from Google Photos feels like the Google Drive list.
// Google doesn't allow its picker inside a page. Phones open it as a tab. Gives null when the browser blocks it.
function photosWindow(address = "") {
  const w = Math.min(1000, screen.availWidth), hi = Math.min(760, screen.availHeight);
  return window.open(address, "vlogmePhotos", `popup,width=${w},height=${hi},left=${Math.max(0, Math.round(screenX + (outerWidth - w) / 2))},top=${Math.max(0, Math.round(screenY + (outerHeight - hi) / 2))}`);
}

// Google Photos: Google shows its own picker in that window; we wait until the
// person is done there, then read what they picked. Only those items are visible to us.
async function pickFromPhotos(onDone) {
  // The hour's sign-in ran out: reconnect first, or the new tab would sit blank in front of the Reconnect message.
  if (!window.demo && !G.signedIn()) {
    await G.token();
    return toast("Google is connected again. Press Google Photos once more.", "ok");
  }
  // Open the window right away: one opened after waiting on the network gets blocked as a pop-up.
  let win = window.demo ? null : photosWindow();
  let session;
  try {
    session = await (await postJson(`${PHOTOS}/sessions`, {})).json();
  } catch (e) {
    win?.close();
    throw new Error("Google Photos couldn't be opened. Try again, or sign out and back in. (" + e.message + ")");
  }
  const address = session.pickerUri + "/autoclose";
  if (win) win.location = address;
  // Pressed by hand it opens the small window too, or a plain tab if the browser refuses that.
  const openIt = (e) => { const opened = photosWindow(address); if (opened) { win = opened; e.preventDefault(); } };
  // Always offer a plain link too: a browser can block the window, and then nothing would seem to happen.
  const dlg = $("askDialog");
  let stopped = false;
  const title = h("h2", {}, "Choose from Google Photos");
  const note = h("p", { className: "ask-text", role: "status" }, (win || window.demo ? "Pick your clips in the Google Photos window, then press Done there. If no window opened, press Open Google Photos."
      : "Your browser blocked the Google Photos window. Press Open Google Photos, pick your clips there, then press Done.") + " They show up here by themselves.");
  dlg.replaceChildren(title, note,
    h("div", { className: "actions" },
      h("a", { className: "btn primary", href: address, target: "_blank", rel: "noopener", onclick: openIt }, "Open Google Photos"),
      h("button", { className: "btn", onclick: () => dlg.close() }, "Cancel")));
  // Back from the Google Photos window: look for the clips at once. Loading only shows once Google says something was picked.
  const bar = h("i"), said = h("p", { className: "ask-text", role: "status" });
  let wake = () => {}, loading = false;
  const showLoading = (text, ready, all) => {
    said.textContent = text;
    bar.parentElement?.classList.toggle("busy", !all);
    bar.style.width = all ? `${Math.round((ready / all) * 100)}%` : "";
    if (loading) return;
    loading = true;
    dlg.replaceChildren(h("h2", {}, "Loading your clips"), said, h("div", { className: "pbar" + (all ? "" : " busy"), role: "progressbar", ariaLabel: "Loading your clips" }, bar),
      h("div", { className: "actions gap-top" }, h("button", { className: "btn", onclick: () => dlg.close() }, "Close")));
  };
  let none;
  const back = () => {
    if (document.hidden) return;
    title.textContent = "Checking Google Photos…";
    wake();
    clearTimeout(none);
    // Google says nothing at all when nothing was picked. Keep looking, in case the window is still open.
    none = setTimeout(() => {
      title.textContent = "No clips picked yet";
      note.textContent = "Nothing was added. Press Open Google Photos to pick your clips, or Cancel.";
    }, 5000);
  };
  window.addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
  const closed = new Promise((r) => { dlg.onclose = () => { stopped = true; wake(); r(); }; });
  dlg.showModal();
  try {
    await waitForPhotos(session, (items) => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
      showLoading("");
      // A picture that never arrives must not hold things up: the clips are already in the list.
      return Promise.race([onDone(items, (ready, all) => showLoading(`${ready} of ${all} ready`, ready, all)), closed, new Promise((r) => setTimeout(r, 30000))]);
    }, () => stopped, (seconds) => new Promise((r) => { wake = r; setTimeout(r, seconds * 1000); }));
  } finally {
    window.removeEventListener("focus", back);
    document.removeEventListener("visibilitychange", back);
    dlg.onclose = null;
    win?.close(); // Cancel closes it too
    if (!stopped) dlg.close();
  }
}

async function waitForPhotos(session, onDone, stopped, pause) {
  for (const end = Date.now() + 15 * 60 * 1000; Date.now() < end;) {
    await pause(window.demo ? 0.3 : 2);
    if (stopped()) return;
    const state = await (await g(`${PHOTOS}/sessions/${session.id}`)).json();
    if (stopped()) return;
    if (!state.mediaItemsSet) continue;
    const items = await pickedItems(session.id);
    if (!items.length) return toast("No clips were picked in Google Photos, so nothing was added.", "ok");
    await onDone(items.map((m) => ({
      id: m.id, name: m.mediaFile?.filename || m.id, from: "Photos", session: session.id,
      kind: m.type === "PHOTO" ? "photo" : "video", baseUrl: m.mediaFile?.baseUrl,
    })));
    // Google's picker doesn't keep the order things were picked in: say so the moment they arrive.
    toast(`${items.length} added from Google Photos. Google Photos doesn't keep the order you picked them in, so check the order in the list before you make your video.`, "ok");
    return;
  }
  throw new Error("Stopped waiting for Google Photos. Press the button to try again.");
}

// ---------- Your Videos ----------

// What the video cards currently show, boiled down to text. The page is only redrawn when this
// changes; redrawing every refresh made every thumbnail reload and the cards blink.
const videosLook = () => JSON.stringify(projects.map((p) => [p.id, p.name, statusOf(p).key, p.scriptId, p.resultId, p.clipFiles.length, p.seconds, p.youtube, p.blocked, p.preparing, p.form]))
  + leftovers.length + JSON.stringify(shorts.map((x) => [x.id, x.preparing])) + JSON.stringify(feeds.map((x) => [x.id, x.preparing]));
let drawnLook = "";
let listOpen = false;          // which list the side panel is showing: "videos", "shorts", "feeds" or false

// Your Recent Videos and Your Recent Shorts are one row each: what doesn't fit on the first row
// waits behind View all. (A search shows every match.)
function oneRow() {
  for (const grid of [$("vgrid"), $("sgrid"), $("fgrid")]) {
    const columns = getComputedStyle(grid).gridTemplateColumns;
    if (columns === "none") continue; // not on screen yet
    const cols = columns.split(" ").length;
    [...grid.children].forEach((card, i) => (card.style.display = i >= cols && !grid.classList.contains("searching") ? "none" : ""));
  }
}
new ResizeObserver(oneRow).observe($("videos"));

function drawVideos() {
  drawnLook = videosLook();
  drawClean();
  drawProgress();
  const words = $("search").value.trim().toLowerCase();
  const shown = projects.filter((p) => p.name.toLowerCase().includes(words));
  // The three newest, unless a search is on: then everything that matches.
  const recent = words ? shown : shown.slice(0, 3);
  $("vgrid").classList.toggle("searching", Boolean(words));
  $("vgrid").replaceChildren(...(recent.length ? recent.map(videoCard) : [
    h("div", { className: "empty" }, projects.length ? "No videos match that search." : "No videos yet. Add your clips above and press Create My Video."),
  ]));
  $("viewAll").textContent = `View all (${projects.length})`;
  $("viewAll").hidden = projects.length <= 3;
  // Shorts get their own row under the videos: the five newest.
  $("shortsBlock").hidden = !shorts.length;
  $("sgrid").replaceChildren(...shorts.slice(0, 5).map(shortCard));
  oneRow();
  $("viewShorts").textContent = `View all (${shorts.length})`;
  // Feeds (Instagram videos) get a row under the Shorts: the five newest.
  $("feedsBlock").hidden = !feeds.length;
  $("fgrid").replaceChildren(...feeds.slice(0, 5).map(feedCard));
  $("viewFeeds").textContent = `View all (${feeds.length})`;
  if (listOpen === "videos") showAllVideos();
  if (listOpen === "shorts") showAllShorts();
  if (listOpen === "feeds") showAllFeeds();
  $("notices").replaceChildren(...[
    window.demo && banner("These are sample videos, so you can see how it looks. Nothing here is saved, except your keys and default voice if you add them. Sign in with Google to make your own."),
    runsError && banner("Can't see what's being made right now. " + runsError),
    leftovers.length && h("div", { className: "banner" }, icon("alert"),
      h("span", { style: "flex:1" }, `${leftovers.length} video${leftovers.length === 1 ? " was" : "s were"} deleted in Google Drive, so ${leftovers.length === 1 ? "it is" : "they are"} no longer listed. The original clips are still in your Drive.`),
      h("button", { className: "btn small", onclick: (e) => busy(e.currentTarget, clearLeftovers) }, "Delete the clips too")),
  ].filter(Boolean));
}

// One video: its picture, with the name and length over a shade along the bottom, the status
// in the top corner, and its buttons in the middle. The buttons show on hover or keyboard focus
// (always on a touch screen). A finished video, or one with a script waiting, opens on a click anywhere.
function videoCard(p) {
  const st = statusOf(p);
  const actions = h("div", { className: "vact" });
  const run = (scriptOnly) => (e) => busy(e.currentTarget, async () => { await startRun(p.name, scriptOnly); drawVideos(); });
  const log = (label) => (st.run?.url ? h("a", { className: "btn small", href: st.run.url, target: "_blank", rel: "noopener" }, label) : "");
  let open = null;

  if (st.key === "preparing") {
    actions.append(h("span", { className: "vnote" }, "Google Drive is getting it ready to play. Usually a few minutes."));
  } else if (isWorking(st.key)) {
    actions.append(log("Progress log"));
  } else if (p.done) {
    open = () => showResult(p);
    // Re-edit, Open, then rename and delete: Open sits in the middle. Re-edit needs the clips, so
    // it's gone once Clean Up Storage has cleared this video's working files.
    actions.append(p.clipFiles.length > 0 && h("button", { className: "btn small reedit", onclick: () => showReedit(p) }, icon("wand"), "Re-edit"),
      h("button", { className: "btn small open", onclick: open }, icon("play"), "Play"));
  } else if (st.key === "blocked") {
    // No "Try again" here, on purpose.
    actions.append(h("button", { className: "btn small", onclick: () => showFailure(p, st) }, "See why"));
  } else {
    if (p.scriptId) {
      open = () => showScript(p);
      actions.append(h("button", { className: "btn small primary", onclick: open }, "Review script"));
    } else if (st.key === "failed") {
      actions.append(h("button", { className: "btn small primary", onclick: run(failedAsScript(st)) }, "Try again"));
    } else {
      actions.append(h("button", { className: "btn small primary", onclick: run(true) }, "Write script"));
    }
    if (st.key === "failed") actions.append(h("button", { className: "btn small", onclick: () => showFailure(p, st) }, "What went wrong"));
    else if (!p.scriptId) actions.append(h("button", { className: "btn small", onclick: run(false) }, "Build now"));
  }
  if (!isWorking(st.key)) {
    actions.append(
      h("button", { className: "btn small tool", title: "Rename", ariaLabel: `Rename ${p.name}`, onclick: (e) => busy(e.currentTarget, () => renameVideo(p)) }, icon("pencil")),
      h("button", { className: "btn small tool danger", title: "Delete", ariaLabel: `Delete ${p.name}`, onclick: (e) => busy(e.currentTarget, () => deleteVideo(p)) }, icon("trash")));
  }

  const made = p.createdTime && new Date(p.createdTime).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const count = `${p.clipFiles.length} clip${p.clipFiles.length === 1 ? "" : "s"}`;
  return h("div", {
      className: "vcard" + (open ? " opens" : ""),
      // A click on a button or link inside does its own thing; anywhere else opens the video.
      onclick: (e) => { if (open && !e.target.closest("button, a")) open(); },
    },
    thumb(p.thumb, p.name),
    h("div", { className: "vtop" }, badge(st.key)),
    h("div", { className: "vcorner" },
      formTag(p.form),
      // Uploaded to YouTube: a small flag that opens it there.
      p.youtube && h("a", { className: "ytflag", href: p.youtube, target: "_blank", rel: "noopener", title: "On YouTube (opens it there)" }, icon("yt"), "YouTube")),
    actions,
    h("div", { className: "vbar" },
      h("span", { className: "vicon" }, icon("play")),
      h("div", { className: "vname" }, h("b", {}, p.name), h("small", {}, made ? `${count}  •  ${made}` : count)),
      p.seconds ? h("span", { className: "vtime" }, clock(p.seconds)) : ""));
}

// Trying again repeats what failed: a script-only run stays script-only, a full build stays a full build.
const failedAsScript = (st) => Boolean(st.run?.title.endsWith("script"));

// Why a video failed, in plain words, from the note the engine leaves in the video's folder.
async function showFailure(p, st) {
  openSheet("What went wrong", h("p", { className: "muted" }, "Loading…"));
  const note = failures.get(p.errorId) || null;
  // A video that failed after its voiceover was paid for gets no "Try again": see `blocked`.
  const again = !p.blocked && h("button", { className: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
    await startRun(p.name, failedAsScript(st));
    $("sheet").close();
    drawVideos();
  }) }, "Try again");
  openSheet(p.blocked ? "This video can't be completed" : "What went wrong",
    h("p", { className: "muted", style: "margin-bottom:1rem" }, p.name),
    note
      ? [h("div", { className: "copy" }, h("div", {}, h("h3", {}, `It stopped while ${note.doing}`), h("p", {}, note.reason))),
         h("div", { className: "copy" }, h("div", {}, h("h3", {}, note.voice_spent ? "Why there is no Try again" : "Will trying again cost anything?"), h("p", {}, note.voice_saved || p.voiced
           ? "No. The voiceover is already recorded and saved in your Google Drive, so trying again uses it: no new voice charge."
           : note.voice_spent
           ? "The voiceover had already been recorded and paid for when it stopped. So that it is never charged twice, this video is closed. To try once more, delete it and make a new video with the same clips."
           : "No. It stopped before any voiceover was recorded, so nothing was spent. Trying again only costs what any video costs: one voiceover, when it succeeds.")))]
      : banner("No details were saved for this one (it failed before this feature existed, or before the engine could write them)."),
    p.blocked && h("div", { className: "actions", style: "margin-top:1rem" }, h("button", { className: "btn danger", onclick: (e) => busy(e.currentTarget, async () => {
      await redo(p, { ...DEFAULTS, ...(p.settingsId ? await readJson(p.settingsId) : {}), youtube: false, publish_at: "" });
    }) }, icon("wand"), "Redo from scratch (new charge)")),
    h("div", { className: "actions", style: "margin-top:1.25rem" }, again,
      st.run?.id && h("button", { className: "btn", onclick: (e) => busy(e.currentTarget, async () => {
        // What the engine wrote down while it worked.
        const { lines } = await api("log?run=" + st.run.id);
        e.target.closest("button").replaceWith(h("pre", { className: "log" }, lines.length ? lines.join("\n") : "The log is empty."));
      }) }, "Technical details")));
}

async function renameVideo(p) {
  const name = ((await ask("Rename video", "", { confirmLabel: "Rename", input: p.name })) || "").trim();
  if (!name || name === p.name) return;
  if (name.includes(" · ")) throw new Error("The name can't contain \" · \".");
  if (projects.some((other) => other.name === name)) throw new Error("You already have a video with that name.");
  await postJson(`${DRIVE}/${p.id}`, { name }, "PATCH");
  await refreshVideos();
}

// Deleting moves things to Google Drive's trash (kept there about 30 days), never destroys them:
// the video's folder with its clips and script and, for a finished one, the video file and its Shorts.
// ponytail: the finished video's thumbnail image stays in VlogMe/Finished, and nothing is removed from YouTube.
async function deleteVideo(p) {
  if (!await ask(`Delete "${p.name}"?`,
    `Its clips${p.done ? ", finished video, Shorts and Instagram versions" : ""} go to Google Drive's trash, where you can get them back for about 30 days. Nothing is removed from YouTube.`,
    { confirmLabel: "Delete video", danger: true })) return;
  const trash = (id) => postJson(`${DRIVE}/${id}`, { trashed: true }, "PATCH");
  if (p.resultId) {
    const r = await readJson(p.resultId).catch(() => ({}));
    const insta = r.instagram?.parts || (r.instagram?.drive_link ? [r.instagram] : []);
    for (const id of [r.drive_link, ...(r.shorts || []).map((short) => short.drive_link), ...insta.map((x) => x.drive_link)].map(driveId).filter(Boolean)) {
      await trash(id).catch(() => {}); // already gone is fine
    }
  }
  await trash(p.id);
  toast(`"${p.name}" moved to Drive's trash.`, "ok");
  await refreshVideos();
}

// ---------- Voice Credits ----------
// This month's ElevenLabs allowance. Roughly
// 800 characters make a minute of narration (WORDS_PER_SECOND 2.4 in src/config.py, ~5.5
// characters a word). Low means under about 3 minutes, or under a tenth, left.
const CHARS_PER_MINUTE = 800;
let creditsLeft = null; // characters, once Voice Credits has loaded: Video Length warns when a length won't fit
let creditsLimit = null; // the month's allowance, for "what this video cost" in a finished video
// "How many more videos": what's left divided by what a video of yours usually uses (the average
// of your recent finished videos' voiceovers), and per week until the credits reset. With a Video
// Length picked, also at that length. Before any video is made: a typical 4-minute one (3,000).
const voiceChars = new Map(); // voice.json id -> characters, read once
async function videosLeft(left, resets) {
  const recent = projects.filter((p) => p.done && p.voiceId).slice(0, 8);
  const sizes = (await Promise.all(recent.map(async (p) => {
    if (!voiceChars.has(p.voiceId)) voiceChars.set(p.voiceId, await voiceUsed(p).catch(() => null));
    return voiceChars.get(p.voiceId);
  }))).filter((x) => x > 0);
  const usual = sizes.length ? Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length) : 3000;
  const b = (x) => h("b", { className: "num" }, typeof x === "number" ? x.toLocaleString() : x);
  const count = Math.floor(left / usual);
  const weeks = resets ? (resets * 1000 - Date.now()) / (7 * 86400000) : 0;
  const lines = [h("div", {}, "Enough for about ", b(count), ` more video${count === 1 ? "" : "s"} `,
    sizes.length ? `like your usual ones (about ${usual.toLocaleString()} characters each, from your last ${sizes.length === 1 ? "video" : sizes.length + " videos"}).` : "of about 4 minutes (3,000 characters each).")];
  if (weeks >= 1) lines.push(h("div", {}, "That's about ", b(Math.floor(count / weeks)), ` a week until it resets, ${Math.round(weeks * 10) / 10} weeks from now.`));
  else if (resets) lines.push(h("div", {}, `It resets in ${Math.max(1, Math.round(weeks * 7))} day${Math.round(weeks * 7) === 1 ? "" : "s"}, so these are for this week.`));
  if (settings.length && settings.clip_use !== "whole") {
    const at = Math.floor(left / (settings.length * CHARS_PER_MINUTE));
    lines.push(h("div", {}, `At your Video Length (about ${settings.length} min): `, b(at), ` video${at === 1 ? "" : "s"}.`));
  }
  return h("div", { className: "videos-left" }, ...lines);
}

async function drawCredits() {
  const box = $("credits");
  let c;
  try { c = await api("credits"); } catch (e) {
    box.replaceChildren(h("div", {}, e.message), h("div", { className: "actions", style: "margin-top:.6rem" },
      h("a", { className: "btn small primary", href: ELEVENLABS_LINK, target: "_blank", rel: "noopener" }, "Get ElevenLabs"),
      h("button", { className: "btn small", onclick: () => showKeys() }, "Open Keys")));
    return;
  }
  creditsLeft = Math.max(0, c.limit - c.used);
  creditsLimit = c.limit;
  if ($("settingsRows").childElementCount) drawSettings(); // Video Length's hint uses it
  const left = Math.max(0, c.limit - c.used);
  const minutes = Math.floor(left / CHARS_PER_MINUTE);
  const low = left < 3 * CHARS_PER_MINUTE || left < c.limit / 10;
  const n = (x) => x.toLocaleString();
  $("creditCard").classList.toggle("low", low);
  box.replaceChildren(...[
    h("div", { className: "big" }, `${n(c.used)} of ${n(c.limit)} used`),
    h("progress", { max: String(c.limit || 1), value: String(Math.min(c.used, c.limit)), ariaLabel: "Voice credits used" }),
    h("div", {}, `${n(left)} characters left: about ${minutes} more minute${minutes === 1 ? "" : "s"} of narration.`),
    c.resets && h("div", {}, `Resets ${new Date(c.resets * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" })}${c.plan ? ` (${c.plan} plan)` : ""}.`),
    await videosLeft(left, c.resets),
    low && h("div", { className: "warn" }, left ? "Running low: a long video might not fit. Keep it short, or " : "All used up: new voiceovers will fail until it resets, or you ",
      h("a", { href: ELEVENLABS_LINK, target: "_blank", rel: "noopener" }, "top up on ElevenLabs"), ".")]
    .filter(Boolean));
}

// ---------- Progress ----------
// A bar for every video being made, at the top of the right column. A video that finishes while
// the page is open stays for 10 minutes as Completed (or Script ready), or until its ✕ is pressed.
// A video that didn't finish (in the last 3 days) stays with a "Why?" button, which opens What
// went wrong with its Try again, until it's tried again or its ✕ is pressed (remembered in this
// browser).
const tracked = new Map();       // name -> { ended: time it stopped being made, or 0 }
const LINGER = 10 * 60 * 1000;
const FAILED_FOR = 3 * 24 * 3600 * 1000;
const PHASE = { starting: "Starting…", writing: "Writing the script", building: "Making the video", preparing: "Google Drive is getting it ready to play" };
const clearedFailures = () => { try { return new Set(JSON.parse(localStorage.getItem("vlogme.clearedFailures") || "[]")); } catch { return new Set(); } };

function drawProgress() {
  const now = Date.now();
  const cleared = clearedFailures();
  const rows = projects.flatMap((p) => {
    const st = statusOf(p), name = p.name;
    const working = isWorking(st.key);
    if (working) tracked.set(name, { ended: 0 });
    else if (tracked.get(name)?.ended === 0) tracked.set(name, { ended: now });
    const t = tracked.get(name);
    let cls = "", pct = null, text = PHASE[st.key] || "", end = null;
    const clear = (fn) => h("button", { className: "x", ariaLabel: `Clear ${name}`, onclick: () => { fn(); drawProgress(); } }, icon("x"));
    if (working) {
      // progress.json from an earlier run of this video doesn't count.
      const fresh = p.progress && (!st.run || new Date(p.progress.at) >= new Date(st.run.created_at)) ? p.progress : null;
      if (st.key === "preparing") pct = 99;
      else if (fresh) [pct, text] = [Math.round(fresh.fraction * 100), fresh.doing[0].toUpperCase() + fresh.doing.slice(1)];
      else if (st.key === "starting") pct = 2;
    } else if (["failed", "blocked"].includes(st.key)) {
      const key = p.errorId || st.run?.url || name;
      if (cleared.has(key) || (st.run && now - new Date(st.run.created_at) > FAILED_FOR)) return [];
      [cls, pct, text] = ["failed", 100, st.key === "blocked" ? "Can't be completed" : "Didn't finish"];
      end = [h("button", { className: "btn small why", onclick: () => showFailure(p, st) }, "Why?"),
        clear(() => { try { localStorage.setItem("vlogme.clearedFailures", JSON.stringify([...cleared, key].slice(-200))); } catch {} })];
    } else if (t?.ended && now - t.ended < LINGER && (p.done || st.key === "script")) {
      [cls, pct, text] = ["done", 100, p.done ? "Completed" : "Script ready: review it in Your Recent Videos"];
      end = clear(() => tracked.set(name, { ended: 1 })); // 1: ended long ago, so it's gone
    } else {
      return [];
    }
    const bar = h("div", { className: "pbar" + (pct === null ? " busy" : ""), role: "progressbar", ariaLabel: name, ...(pct !== null && { ariaValueNow: String(pct) }) }, h("i"));
    if (pct !== null) bar.firstChild.style.width = pct + "%";
    return [h("div", { className: "prow " + cls },
      h("div", { className: "prow-top" }, h("b", { title: name }, name), cls === "failed" ? "" : h("span", { className: "pct" }, pct === null ? "" : pct + "%"), end),
      h("small", {}, text), bar)];
  });
  $("progressRows").replaceChildren(...(rows.length ? rows : [h("div", { className: "muted" }, "Nothing is being made right now. Videos you start show up here.")]));
}
setInterval(() => signedIn && drawProgress(), 30000); // lets finished ones go after their 10 minutes

// What Video Length will roughly cost in voice, and whether that fits what's left this month.
function lengthHint() {
  if (settings.clip_use === "whole") return "Whole clips play in full, so your footage sets the length (up to 30 minutes).";
  if (!settings.length) return "As long as your best moments run.";
  const chars = settings.length * CHARS_PER_MINUTE;
  const over = creditsLeft !== null && chars > creditsLeft;
  return `Needs at least ${settings.length} minutes of clips. Uses about ${chars.toLocaleString()} voice characters` +
    (over ? `: more than the ${creditsLeft.toLocaleString()} you have left this month.` : ".");
}

// ---------- Clean Up Storage ----------
// Two clean-ups, both to Google Drive's trash (recoverable about 30 days), then the dashboard
// reloads so no card points at a file that's gone:
// - Working files: the original clips and voiceovers of finished videos (VlogMe/Processed),
//   plus the clip folders of videos deleted in Drive. The finished videos and Shorts stay; they
//   just can't be Re-edited any more.
// - Finished videos: every finished video, Short and thumbnail (VlogMe/Finished) and their
//   folders. Videos not made yet (VlogMe/Inbox) are never touched, and YouTube is never touched.
// ponytail: the sizes shown count the 30 newest finished videos (what the dashboard loads); the clean-ups cover all of them.
const gb = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
const trashFile = (id) => trashOne(id).catch(() => {}); // already gone is fine
const folderLink = (id) => `https://drive.google.com/drive/folders/${id}`;

function drawClean() {
  const done = projects.filter((p) => p.done);
  const work = done.reduce((sum, p) => sum + p.workBytes, 0);
  const row = (title, text, bytes, folder, clean) => h("div", { className: "clean-row" },
    h("div", {}, h("b", {}, title), h("div", { className: "muted" }, text)),
    h("span", { className: "size" }, bytes ? gb(bytes) : ""),
    h("a", { className: "btn small", href: folderLink(folder), target: "_blank", rel: "noopener" }, icon("folder"), "Open folder"),
    h("button", { className: "btn small danger", onclick: (e) => busy(e.currentTarget, clean) }, icon("trash"), "Clean up"));
  $("cleanRows").replaceChildren(
    row("Working files", "The original clips and voiceovers of your finished videos, kept so you can Re-edit them. Your finished videos stay.", work, F.Processed, cleanWorking),
    row("Finished videos", "Your finished videos, Shorts, Instagram feed videos and thumbnails. Copies on YouTube stay.", finishedBytes, F.Finished, cleanFinished));
}

async function cleanWorking() {
  const folders = await list(`'${F.Processed}' in parents and mimeType='${FOLDER}' and trashed=false`);
  if (!folders.length && !leftovers.length) return toast("There are no working files to clean up.", "ok");
  if (!await ask(`Delete the working files of ${folders.length} finished video${folders.length === 1 ? "" : "s"}?`,
    "Their original clips and voiceovers go to Google Drive's trash. Your finished videos, Shorts and Instagram versions stay, but they can't be Re-edited any more. Videos you haven't made yet are kept.",
    { confirmLabel: "Delete working files", danger: true })) return;
  for (const folder of folders) {
    const files = await list(`'${folder.id}' in parents and trashed=false and (mimeType contains 'video/' or mimeType contains 'image/' or mimeType contains 'audio/')`);
    await Promise.all(files.map((f) => trashFile(f.id)));
  }
  await Promise.all(leftovers.map((p) => trashFile(p.id))); // clips of videos already deleted in Drive
  toast("Working files moved to Drive's trash.", "ok");
  await refreshVideos();
}

async function cleanFinished() {
  const [files, folders] = await Promise.all([
    list(`'${F.Finished}' in parents and trashed=false`),
    list(`'${F.Processed}' in parents and mimeType='${FOLDER}' and trashed=false`)]);
  if (!files.length && !folders.length) return toast("There are no finished videos to clean up.", "ok");
  if (!await ask(`Delete all ${folders.length} finished video${folders.length === 1 ? "" : "s"} and their Shorts and Instagram versions?`,
    "Every finished video, Short, Instagram version and thumbnail, with its clips and script, goes to Google Drive's trash, where you can get it back for about 30 days. Copies on YouTube stay. Videos you haven't made yet are kept.",
    { confirmLabel: "Delete finished videos", danger: true })) return;
  await Promise.all([...files, ...folders].map((f) => trashFile(f.id)));
  toast("Finished videos moved to Drive's trash.", "ok");
  await refreshVideos();
}

async function refreshVideos() {
  try { await loadProjects(); } catch (e) { drawCredits(); $("vgrid").replaceChildren(banner(e.message)); return; }
  drawCredits(); // after the videos: a finished voiceover uses credits, and "how many more videos" learns from them
  drawVideos();
}

// A Short: a tall card. Clicking it opens the Short (on YouTube if it was uploaded there, otherwise in Drive).
function shortCard(short) {
  // Plays in the pop-up, like a finished video, instead of sending you off to another tab.
  const open = h("button", { className: "btn small open", onclick: () => playShort(short) }, icon("play"), "Play");
  return h("div", {
      className: "vcard short" + (short.preparing ? "" : " opens"),
      onclick: (e) => { if (!short.preparing && !e.target.closest("button, a")) open.click(); },
    },
    thumb(short.thumb, short.parent + short.n),
    h("div", { className: "vtop" }, badge(short.preparing ? "preparing" : "done")),
    h("div", { className: "vcorner" }, formTag("short"),
      short.youtube && h("a", { className: "ytflag", href: short.youtube, target: "_blank", rel: "noopener", title: "On YouTube (opens it there)" }, icon("yt"))),
    h("div", { className: "vact" }, short.preparing
      ? h("span", { className: "vnote" }, "Google Drive is getting it ready to play.")
      : [open, h("div", { className: "vtools" },
        h("button", { className: "btn small tool", title: "Rename", ariaLabel: `Rename ${short.title}`, onclick: (e) => busy(e.currentTarget, () => renameShort(short)) }, icon("pencil")),
        h("button", { className: "btn small tool danger", title: "Delete", ariaLabel: `Delete Short ${short.n} of ${short.parent}`, onclick: (e) => busy(e.currentTarget, () => deleteShort(short)) }, icon("trash")))]),
    h("div", { className: "vbar" },
      h("div", { className: "vname" }, h("b", { title: short.title }, short.title), h("small", { title: short.parent }, `Short ${short.n} of ${short.parent}`)),
      short.seconds ? h("span", { className: "vtime" }, clock(short.seconds)) : ""));
}

// A feed video: the Instagram (4:5) version of a finished video. Same card as a Short, a little wider.
function feedCard(feed) {
  const open = h("button", { className: "btn small open", onclick: () => playFeed(feed) }, icon("play"), "Play");
  return h("div", {
      className: "vcard feed" + (feed.preparing ? "" : " opens"),
      onclick: (e) => { if (!feed.preparing && !e.target.closest("button, a")) open.click(); },
    },
    thumb(feed.thumb, feed.parent + " Instagram"),
    h("div", { className: "vtop" }, badge(feed.preparing ? "preparing" : "done")),
    h("div", { className: "vcorner" }, h("span", { className: "vtype" }, icon("image"), "Feed")),
    h("div", { className: "vact" }, feed.preparing
      ? h("span", { className: "vnote" }, "Google Drive is getting it ready to play.")
      : [open, feed.isMain ? "" : h("div", { className: "vtools" },
        h("button", { className: "btn small tool", title: "Rename", ariaLabel: `Rename ${feed.title}`, onclick: (e) => busy(e.currentTarget, () => renameFeed(feed)) }, icon("pencil")),
        h("button", { className: "btn small tool danger", title: "Delete", ariaLabel: `Delete the Instagram version of ${feed.parent}`, onclick: (e) => busy(e.currentTarget, () => deleteFeed(feed)) }, icon("trash")))]),
    h("div", { className: "vbar" },
      h("div", { className: "vname" }, h("b", { title: feed.title }, feed.title), h("small", {}, "Instagram feed")),
      feed.seconds ? h("span", { className: "vtime" }, clock(feed.seconds)) : ""));
}

async function deleteFeed(feed) {
  if (!await ask(`Delete the Instagram version of "${feed.parent}"?`,
    "It goes to Google Drive's trash, where you can get it back for about 30 days. The main video is kept.",
    { confirmLabel: "Delete feed video", danger: true })) return;
  await postJson(`${DRIVE}/${feed.id}`, { trashed: true }, "PATCH");
  toast("Moved to Drive's trash.", "ok");
  await refreshVideos();
}

// A label, its text and a Copy button: how a finished video shows its title, description and hashtags.
function copyBlock(label, text) {
  return text && h("div", { className: "copy" },
    h("div", {}, h("h3", {}, label), h("p", {}, text)),
    h("button", { className: "btn small", onclick: () => navigator.clipboard.writeText(text).then(() => toast(label + " copied.", "ok")) }, "Copy"));
}

// The pop-up for a Short or an Instagram video, laid out like a finished video's: "ready", the green Open button with its
// length and voice credits at the top, then Drive's own player, then what's needed to post it (in `more`). It plays if
// this browser is signed in to the Google account that owns the file. The frame is as wide as the pop-up and tall,
// so Drive centres the picture in it.
function playClip(clip, kind, ...more) {
  const id = encodeURIComponent(clip.id);
  openSheet(clip.title,
    h("div", { className: "ready" }, icon("check"), h("h2", { style: "font-size:1.4rem" }, `Your ${kind} is ready!`)),
    h("div", { className: "actions", style: "margin-bottom:1rem" },
      h("a", { className: "btn success", href: `https://drive.google.com/file/d/${id}/view`, target: "_blank", rel: "noopener" }, icon("folder"), "Open in Google Drive"),
      clip.youtube && h("a", { className: "btn", href: clip.youtube, target: "_blank", rel: "noopener" }, icon("yt"), "Open on YouTube (private)"),
      clip.seconds ? h("span", { className: "muted" }, clock(clip.seconds)) : "",
      h("span", { className: "muted", title: "It reuses the video's voiceover." }, "(", h("b", { className: "num" }, "0"), " voice credits)")),
    h("iframe", { className: "player upright", src: `https://drive.google.com/file/d/${id}/preview`, allow: "autoplay; fullscreen", title: clip.title }),
    ...more);
}

// What's needed to post a Short yourself: its title, a description and hashtags. The description is the video's own
// without its chapter list (those times don't fit a Short), ending with a link to the full video when it's on YouTube.
function shortPost(short, r) {
  const lines = String(r.description || "").split("\n");
  const cut = lines.findIndex((line) => /^\s*chapters?:?\s*$/i.test(line));
  const body = (cut >= 0 ? lines.slice(0, cut) : lines).filter((line) => !/^\s*(#\S+\s*)+$/.test(line)) // hashtags have their own box
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const description = [body, r.youtube_link ? `Watch the full video: ${r.youtube_link}` : ""].filter(Boolean).join("\n\n");
  const tags = ["#Shorts", ...(r.hashtags || []).map((t) => "#" + String(t).replace(/^#/, "").replace(/\s+/g, ""))]
    .filter((t, i, all) => t.length > 1 && all.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i).slice(0, 12).join(" ");
  return [copyBlock("Title", short.title), copyBlock("Description", description), copyBlock("Hashtags", tags)];
}

async function playShort(short) {
  const box = h("div");
  playClip(short, "Short", box);
  let r;
  try { r = await readJson(short.resultId); } catch (e) { return; } // nothing to post with: the Short still plays
  box.replaceChildren(...shortPost(short, r).filter(Boolean));
}

// A caption to paste into Instagram, from the video's own title, description and hashtags. Instagram takes 2,200
// characters and, since December 2025, 5 hashtags. What only works on YouTube is left out: the chapter list, links
// and the hashtag lines (the hashtags are added once, at the end).
function instagramCaption(r, part, custom) {
  const title = custom || String(r.title || "").trim() + (part ? ` (${part})` : "");
  const lines = String(r.description || "").split("\n");
  const chapters = lines.findIndex((line) => /^\s*chapters?:?\s*$/i.test(line));
  const body = (chapters >= 0 ? lines.slice(0, chapters) : lines)
    .filter((line) => !/https?:\/\//i.test(line) && !/^\s*(#\S+\s*)+$/.test(line))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const tags = (r.hashtags || []).map((t) => "#" + String(t).replace(/^#/, "").replace(/\s+/g, "")).filter((t) => t.length > 1).slice(0, 5).join(" ");
  const room = 2200 - title.length - tags.length - 4; // 4: the blank lines between the three
  const text = body.length > room ? body.slice(0, Math.max(0, room - 1)).replace(/\s+\S*$/, "") + "…" : body;
  return [title, text, tags].filter(Boolean).join("\n\n");
}

async function playFeed(feed) {
  const box = h("div");
  playClip(feed, "Instagram video", box);
  let r;
  try { r = await readJson(feed.resultId); } catch (e) { return; } // no caption to offer: the video still plays
  const caption = instagramCaption(r, feed.part, feed.custom);
  if (caption) box.replaceChildren(copyBlock("Caption for Instagram", caption));
}

// An Instagram video's own title (the card and the caption's first line) lives in its video's result file, like a
// Short's, and names its file in Drive.
async function renameFeed(feed) {
  const title = ((await ask("Rename Instagram video", "", { confirmLabel: "Rename", input: feed.title })) || "").trim();
  if (!title || title === feed.title) return;
  const r = await readJson(feed.resultId);
  const one = r.instagram?.parts ? r.instagram.parts[feed.i] : r.instagram;
  if (!one) throw new Error("This Instagram video isn't in its video's result file any more.");
  one.title = title;
  await writeJson("result.json", r, null, feed.resultId);
  const cached = finished.get(feed.resultId)?.instaParts?.find((x) => x.i === feed.i);
  if (cached) cached.title = title; // the cached copy, read once per result file
  await postJson(`${DRIVE}/${feed.id}`, { name: `${title}.mp4` }, "PATCH");
  toast("Instagram video renamed.", "ok");
  await refreshVideos();
}

// A Short's title lives in its video's result file (and names its file in Drive). The copy on
// YouTube keeps its old title: the YouTube permission VlogMe has can upload, not edit.
async function renameShort(short) {
  const title = ((await ask("Rename Short", "", { confirmLabel: "Rename", input: short.title })) || "").trim();
  if (!title || title === short.title) return;
  const r = await readJson(short.resultId);
  r.shorts[short.n - 1].title = title;
  await writeJson("result.json", r, null, short.resultId);
  finished.get(short.resultId).shortsMade = r.shorts; // the cached copy, read once per result file
  await postJson(`${DRIVE}/${short.id}`, { name: `${title}.mp4` }, "PATCH");
  toast(short.youtube ? "Renamed. The copy on YouTube keeps its old title: change it in YouTube Studio." : "Short renamed.", "ok");
  await refreshVideos();
}

async function deleteShort(short) {
  if (!await ask(`Delete the Short "${short.title}"?`,
    "It goes to Google Drive's trash, where you can get it back for about 30 days. The main video is kept. Nothing is removed from YouTube.",
    { confirmLabel: "Delete Short", danger: true })) return;
  await postJson(`${DRIVE}/${short.id}`, { trashed: true }, "PATCH");
  toast("Short moved to Drive's trash.", "ok");
  await refreshVideos();
}

// ---------- slide-in panel ----------

// My Videos / My Shorts: everything, in the side panel.
function showAllVideos() {
  openSheet(`My Videos (${projects.length})`,
    h("div", { className: "vgrid" }, projects.length ? projects.map(videoCard) : h("div", { className: "empty" }, "No videos yet.")));
  listOpen = "videos";
}
function showAllShorts() {
  openSheet(`My Shorts (${shorts.length})`,
    h("div", { className: "sgrid" }, shorts.length ? shorts.map(shortCard)
      : h("div", { className: "empty" }, "No Shorts yet. Choose 1, 2 or 3 under Shorts in Video Settings and they're cut from your next video.")));
  listOpen = "shorts";
}

function showAllFeeds() {
  openSheet(`My Feeds (${feeds.length})`,
    h("div", { className: "sgrid" }, feeds.length ? feeds.map(feedCard)
      : h("div", { className: "empty" }, "No feed videos yet. Keep Instagram ticked under Formats in Video Settings and a 4:5 copy is made with your next video.")));
  listOpen = "feeds";
}

function openSheet(title, ...content) {
  listOpen = false;
  const sheet = $("sheet");
  sheet.replaceChildren(
    h("div", { className: "sheet-head" }, h("h2", {}, title), h("button", { className: "x", ariaLabel: "Close", onclick: () => sheet.close() }, icon("x"))),
    h("div", { className: "sheet-body" }, ...content.flat().filter(Boolean)));
  if (!sheet.open) sheet.showModal();
}

async function showScript(p) {
  openSheet("Review script", h("p", { className: "muted" }, "Loading the script…"));
  let script;
  try { script = await readJson(p.scriptId); } catch (e) { openSheet("Review script", banner(e.message)); return; }

  const clipNames = [...new Set([...p.clipFiles.map((f) => f.name), ...script.segments.map((s) => s.clip)])];
  const clipThumb = (name) => thumb(p.clipFiles.find((f) => f.name === name)?.thumbnailLink, name, "mid");
  const title = h("input", { type: "text", value: script.title || "" });
  const description = h("textarea", { value: script.description || "" });
  const partsBox = h("div");
  const parts = [];

  const ideas = script.thumbnail_text_ideas || [];
  const thumbText = h("input", { type: "text", value: script.thumbnail_text ?? ideas[0] ?? "", maxLength: 40, placeholder: "Leave empty for no words" });
  thumbText.setAttribute("list", "thumbIdeas");

  function addPart(seg) {
    if (seg.own) {
      // You talking on camera: the clip plays with its own sound and the narrator waits. Nothing to edit, only keep or remove.
      const part = { seg, own: true };
      const row = h("div", { className: "seg" },
        clipThumb(seg.clip),
        h("div", {}, h("div", { className: "over" }, icon("mic"), `Your own voice  •  ${Math.round(seg.duration)}s  •  ${seg.clip}`),
          h("p", { className: "said" }, seg.said ? `“${seg.said}”` : "(plays with its own sound)")),
        h("button", { className: "x", ariaLabel: "Remove this part", onclick: () => { parts.splice(parts.indexOf(part), 1); row.remove(); } }, icon("x")));
      parts.push(part);
      partsBox.append(row);
      return;
    }
    const text = h("textarea", { value: seg.narration, placeholder: "What should be said over this clip?" });
    const clip = h("select", { ariaLabel: "Clip this part plays over", onchange: () => row.firstChild.replaceWith(clipThumb(clip.value)) },
      clipNames.map((n) => h("option", { value: n, selected: n === seg.clip }, n)));
    // The word that pops up big as it's said (empty = none). It should be a word from the line above.
    const popup = h("input", { type: "text", className: "popup-in", value: seg.popup || "", maxLength: 30,
      placeholder: "Pop-up word (optional)", ariaLabel: "Pop-up word for this part" });
    const part = { seg, clip, text, popup };
    // Rewrite just this part with Google's AI (free), optionally saying what to change.
    const rewrite = h("button", { className: "btn small", title: "Rewrite this part", onclick: async (e) => {
      const button = e.currentTarget;
      const wish = await ask("Rewrite this part", "Say what to change (\"funnier\", \"mention the coffee\"), or leave it empty for a fresh take.", { confirmLabel: "Rewrite", input: "" });
      if (wish === null) return;
      const at = parts.indexOf(part);
      const near = (i) => (parts[i] && !parts[i].own ? parts[i].text.value : "");
      await busy(button, async () => {
        text.value = (await api("rewrite", { text: text.value, before: near(at - 1), after: near(at + 1), wish: wish.trim(), tone: settings.tone })).narration;
      });
    } }, icon("wand"), "Rewrite");
    const row = h("div", { className: "seg" },
      clipThumb(seg.clip),
      h("div", {}, h("div", { className: "over" }, "Over:", clip), text, h("label", { className: "popup-row" }, icon("sparkle"), popup, rewrite)),
      h("button", { className: "x", ariaLabel: "Remove this part", onclick: () => { parts.splice(parts.indexOf(part), 1); row.remove(); } }, icon("x")));
    parts.push(part);
    partsBox.append(row);
    return text;
  }
  script.segments.forEach(addPart);

  const save = async () => {
    const segments = parts
      // Moving a part to a different clip starts that clip from its beginning.
      .map(({ seg, own, clip, text, popup }) => (own ? seg : {
        ...seg, clip: clip.value, start: clip.value === seg.clip ? seg.start : 0, narration: text.value.trim(), popup: popup.value.trim(),
      }))
      .filter((s) => s.own || s.narration);
    if (!segments.length) throw new Error("The script needs at least one part.");
    await writeJson("script.json", {
      ...script, title: title.value.trim() || script.title, description: description.value,
      thumbnail_text: thumbText.value.trim(), segments,
    }, p.id, p.scriptId);
  };
  const done = () => { $("sheet").close(); drawVideos(); };

  openSheet("Review script",
    h("p", { className: "muted", style: "margin-bottom:1rem" }, p.name),
    h("label", { className: "field" }, "YouTube title", title),
    h("label", { className: "field" }, "YouTube description", description),
    h("label", { className: "field" }, "Words on the thumbnail",
      h("span", { className: "hint" }, ideas.length ? "Ideas: " + ideas.join("  •  ") : "Two to four punchy words work best."), thumbText),
    h("datalist", { id: "thumbIdeas" }, ideas.map((t) => h("option", { value: t }))),
    h("div", { className: "label" }, "Voiceover",
      h("span", { className: "hint" }, "Each part plays over the clip named above it. Longer text keeps that clip on screen longer.")),
    partsBox,
    h("button", { className: "link", style: "margin:.5rem 0 1.25rem", onclick: () => addPart({ clip: parts.at(-1)?.clip.value || clipNames[0], start: 0, narration: "" }).focus() },
      icon("plus"), "Add another part"),
    h("div", { className: "actions" },
      h("button", { className: "btn success", onclick: (e) => busy(e.currentTarget, async () => { await save(); await startRun(p.name, false); done(); }) }, icon("check"), "Approve and build"),
      h("button", { className: "btn warn", onclick: (e) => busy(e.currentTarget, async () => {
        if (!await ask("Rewrite the script?", "This script is thrown away and a new one is written from your clips.", { confirmLabel: "Rewrite script" })) return;
        await postJson(`${DRIVE}/${p.scriptId}`, { trashed: true }, "PATCH"); // to Drive's trash, recoverable
        p.scriptId = null;
        await startRun(p.name, true);
        done();
      }) }, icon("sparkle"), "Rewrite script"),
      h("button", { className: "btn info", onclick: (e) => busy(e.currentTarget, async () => { await save(); toast("Script saved.", "ok"); }) }, "Save")));
}

// Re-edit a finished video: change how it looks and sounds and build it again from the same
// script and the voiceover already recorded, so ElevenLabs isn't paid again. The new version
// replaces the old one (the engine bins the old files once the new ones are saved).
async function showReedit(p) {
  openSheet("Re-edit", h("p", { className: "muted" }, "Loading…"));
  let look;
  try { look = { ...DEFAULTS, ...(p.settingsId ? await readJson(p.settingsId) : {}) }; } catch (e) { openSheet("Re-edit", banner(e.message)); return; }
  look.youtube = false;
  look.publish_at = "";
  look.review = settings.review; // a video's own settings don't keep this: Redo starts from the dashboard's
  look.formats = formatsOf(look);
  const pick = (key, choices) => h("select", { ariaLabel: key, onchange: (e) => (look[key] = key === "shorts" ? Number(e.target.value) : e.target.value) }, optionsFor(choices, String(look[key])));
  const onOff = (key) => h("input", { type: "checkbox", className: "switch", checked: Boolean(look[key]), ariaLabel: key, onchange: (e) => (look[key] = e.target.checked) });
  const line = (title, control) => h("label", { className: "field reedit" }, title, control);
  const rebuild = async () => {
    if (!p.voiced && !await ask("Record the voice again?",
      "This video was made before voiceovers were kept, so rebuilding it records the voice again: a new ElevenLabs charge. Videos made from now on can be re-edited for free.",
      { confirmLabel: "Rebuild anyway" })) return;
    const replaces = [p.fileId, p.thumbId, ...(p.instaParts || []).map((x) => x.id), ...(p.shortsMade || []).map((s) => driveId(s.drive_link))].filter(Boolean);
    const { photos, ...kept } = look; // Photos picks are already copied into the folder
    await writeJson("settings.json", { ...withFormats(kept, look.formats), replaces }, p.id, p.settingsId);
    if (p.resultId) await postJson(`${DRIVE}/${p.resultId}`, { trashed: true }, "PATCH");
    await postJson(`${DRIVE}/${p.id}?addParents=${F.Inbox}&removeParents=${F.Processed}`, {}, "PATCH");
    await startRun(p.name, false);
    $("sheet").close();
    await refreshVideos();
  };
  openSheet("Re-edit",
    h("p", { className: "muted", style: "margin-bottom:1rem" },
      `${p.name}. Same script and voiceover${p.voiced ? ", so no new voice charge" : ""}. The new version replaces this one in Google Drive.`),
    ...Object.entries(FORMATS).map(([key, [ratio, use]]) => line(`${ratio} ${use}`, h("input", { type: "checkbox", className: "switch", checked: look.formats.includes(key), ariaLabel: "Format " + use,
      onchange: (e) => {
        const next = e.target.checked ? [...look.formats, key] : look.formats.filter((f) => f !== key);
        if (!next.some((f) => FULL.includes(f))) { e.target.checked = true; return toast("Keep YouTube or Instagram on: Shorts are cut from the full video."); }
        look.formats = Object.keys(FORMATS).filter((f) => next.includes(f));
      } }))),
    line("Clips", pick("clip_use", CLIP_USE)),
    line("Background Music", onOff("music")),
    line("Music Mood", pick("music_mood", musicChoices(look.music_mood))),
    line("Clip Sound", onOff("clip_sound")),
    line("Captions", onOff("captions")),
    line("Pop-up Words", pick("popups", POPUPS)),
    line("Place Names", onOff("places")),
    line("Watermark", h("input", { type: "text", value: look.watermark, maxLength: 40, placeholder: "@YourChannel (empty = none)", oninput: (e) => (look.watermark = e.target.value.trim()) })),
    line("Watermark Corner", pick("watermark_position", CORNERS)),
    line("Clips That Don't Fit", pick("fill", FILLS)),
    line("Transitions", pick("transitions", TRANSITIONS)),
    line("Intro Card", onOff("intro")),
    line("Outro Card", onOff("outro")),
    line("Upload to YouTube (as a new upload)", onOff("youtube")),
    line("Publish On", h("input", { type: "datetime-local", onchange: (e) => (look.publish_at = e.target.value ? new Date(e.target.value).toISOString() : "") })),
    h("div", { className: "actions" },
      h("button", { className: "btn success", onclick: (e) => busy(e.currentTarget, rebuild) }, icon("wand"), "Rebuild video"),
      h("button", { className: "btn", onclick: () => $("sheet").close() }, "Cancel")),
    redoBox(p, look));
}

// ---------- Redo ----------
// Redo makes a video again from scratch with the same clips: the AI watches them again, writes a
// new script and records a new voiceover, so unlike Re-edit it costs voice credits. It uses the
// Re-edit choices above plus the four here. The old script, voiceover and result go to Drive's
// trash (so does a failure note, which is what lets a "can't be completed" video be redone: the
// owner is choosing to pay again). With Review Script First on, it stops at the script, as usual.
function redoBox(p, look) {
  const styles = Object.fromEntries(Object.entries(STYLES).map(([k, [label]]) => [k, label]));
  const voices = { "": defaultName(), ...Object.fromEntries(allVoices().map((v) => [v.id, v.name])) };
  const pick = (key, choices, num) => h("select", { ariaLabel: "Redo " + key, onchange: (e) => (look[key] = num ? Number(e.target.value) : e.target.value) },
    optionsFor(choices, String(look[key] ?? "")));
  const line = (title, control) => h("label", { className: "field reedit" }, title, control);
  return h("div", { className: "redo" },
    h("h3", {}, icon("alert"), "Redo from scratch"),
    h("p", { className: "muted" }, "Not happy with the script or the voice? Redo makes this video again with the same clips: the AI watches them again, writes a new script and records a new voiceover. ",
      h("b", {}, "That's a new voice charge.")),
    line("Style", pick("style", styles)),
    line("Voice", pick("voice_id", voices)),
    line("Narration", pick("tone", TONES)),
    line("Video Length", pick("length", LENGTHS, true)),
    line("Moments per Clip", pick("moments", MOMENTS, true)),
    line("Keep My Voice", h("input", { type: "checkbox", className: "switch", checked: look.keep_voice !== false, ariaLabel: "Redo keep my voice", onchange: (e) => (look.keep_voice = e.target.checked) })),
    line("Review Script First", h("input", { type: "checkbox", className: "switch", checked: Boolean(look.review), ariaLabel: "Redo review script first", onchange: (e) => (look.review = e.target.checked) })),
    h("label", { className: "field" }, "Notes for the script",
      h("textarea", { value: look.notes || "", maxLength: 2000, placeholder: "Where were you, who's in it, what happened, anything you want mentioned.", oninput: (e) => (look.notes = e.target.value.trim()) })),
    h("div", { className: "actions" }, h("button", { className: "btn danger", onclick: (e) => busy(e.currentTarget, () => redo(p, look)) }, icon("wand"), "Redo video (new charge)")));
}

async function redo(p, look) {
  if (!p.clipFiles.length) throw new Error("This video's clips were cleaned up (Clean Up Storage), so it can't be made again. Make a new video with the clips instead.");
  const before = await voiceUsed(p);
  const guess = look.length && look.clip_use !== "whole" ? look.length * CHARS_PER_MINUTE : before;
  const left = creditsLeft === null ? "" : ` You have ${creditsLeft.toLocaleString()} left this month.`;
  if (!await ask(`Redo "${p.name}" and pay for a new voiceover?`,
    `This is charged: the voiceover is recorded again, about ${guess ? guess.toLocaleString() : "the same number of"} voice credits${before && guess === before ? ", like last time" : ""}.${left} ` +
    "The AI watches your clips again and writes a new script. The old script and voiceover go to Google Drive's trash, and the new video replaces this one." +
    (look.review ? " Review Script First is on, so you'll approve the new script before anything is charged." : ""),
    { confirmLabel: "Redo and pay", danger: true })) return;
  const inside = await list(`'${p.id}' in parents and trashed=false`);
  const old = ["script.json", "voice.json", "voiceover.mp3", "result.json", "error.json", "progress.json"];
  await Promise.all(inside.filter((f) => old.includes(f.name)).map((f) => postJson(`${DRIVE}/${f.id}`, { trashed: true }, "PATCH")));
  const replaces = [p.fileId, p.thumbId, ...(p.instaParts || []).map((x) => x.id), ...(p.shortsMade || []).map((s) => driveId(s.drive_link))].filter(Boolean);
  const { photos, ...kept } = look; // Photos picks are already copied into the folder
  await writeJson("settings.json", { ...withFormats(kept, formatsOf(look)), replaces }, p.id, p.settingsId);
  if (p.done) await postJson(`${DRIVE}/${p.id}?addParents=${F.Inbox}&removeParents=${F.Processed}`, {}, "PATCH");
  await startRun(p.name, Boolean(look.review));
  $("sheet").close();
  toast(look.review ? "Redoing: writing a new script for you to review." : "Redoing your video from scratch.", "ok");
  await refreshVideos();
}

async function showResult(p) {
  if (!p.resultId) {
    openSheet(p.name, banner("This video was made before the dashboard existed. Find it in Google Drive > VlogMe Free > Finished."));
    return;
  }
  openSheet(p.name, h("p", { className: "muted" }, "Loading…"));
  let r;
  try { r = await readJson(p.resultId); } catch (e) { openSheet(p.name, banner(e.message)); return; }
  const used = await voiceUsed(p);

  const copy = copyBlock;
  // Drive's own player, when the link is a Drive file. Plays if this browser is signed in to that Google account.
  const fileId = driveId(r.drive_link);
  const insta = r.instagram?.parts || (r.instagram?.drive_link ? [r.instagram] : []);

  openSheet(p.name,
    h("div", { className: "ready" }, icon("check"), h("h2", { style: "font-size:1.4rem" }, "Your video is ready!")),
    h("div", { className: "actions", style: "margin-bottom:1rem" },
      r.drive_link && h("a", { className: "btn success", href: r.drive_link, target: "_blank", rel: "noopener" }, icon("folder"), "Open in Google Drive"),
      r.youtube_link && h("a", { className: "btn", href: r.youtube_link, target: "_blank", rel: "noopener" }, "Open on YouTube (private)"),
      r.minutes && h("span", { className: "muted" }, `${r.minutes} min`),
      used !== null && h("span", { className: "muted" }, "(", h("b", { className: "num" }, used.toLocaleString()), " voice credits)")),
    fileId
      ? h("iframe", { className: "player", src: `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`, allow: "autoplay; fullscreen", title: r.title || p.name })
      : thumb(p.thumb, p.name, "big"),
    copy("Title", r.title),
    copy("Description", r.description),
    copy("Hashtags", (r.hashtags || []).map((t) => "#" + String(t).replace(/^#/, "")).join(" ")),
    copy("Playlist idea", r.playlist_title),
    // Thumbnail ideas: prompts to paste into an AI image tool (like ChatGPT), one Copy each. The
    // short texts are in them; videos from before the prompts existed show just the texts.
    (r.thumbnail_prompts || []).length
      ? r.thumbnail_prompts.map((prompt, i) => copy(`Thumbnail idea ${i + 1}: paste into ChatGPT`, prompt))
      : copy("Thumbnail ideas", (r.thumbnail_text_ideas || []).join("\n")),
    h("div", { className: "actions", style: "margin-top:.9rem" }, h("button", { className: "btn small", onclick: (e) => busy(e.currentTarget, () => newMeta(p, r)) },
      icon("sparkle"), (r.thumbnail_prompts || []).length ? "Write a new description and thumbnail ideas" : "Write a YouTube description and thumbnail ideas"),
      h("span", { className: "muted" }, "Free: Google's AI, no voice credits.")),
    used !== null && voiceCost(used, r.seconds ?? (r.minutes ? r.minutes * 60 : 0)),
    howItWent(p),
    (r.shorts || []).length > 0 && h("div", { className: "copy" }, h("div", {}, h("h3", {}, "Shorts"),
      h("div", { className: "actions", style: "margin-top:.5rem" }, r.shorts.map((short, i) =>
        h("a", { className: "btn small", href: short.youtube_link || short.drive_link, target: "_blank", rel: "noopener" },
          icon(short.youtube_link ? "yt" : "folder"), `${short.title || "Short " + (i + 1)}  •  ${clock(short.seconds || 0)}`))))),
    insta.length > 0 && h("div", { className: "copy" }, h("div", {}, h("h3", {}, "Instagram"),
      h("div", { className: "actions", style: "margin-top:.5rem" }, insta.map((x, i) =>
        h("a", { className: "btn small", href: x.drive_link, target: "_blank", rel: "noopener" },
          icon("image"), `${x.title || (insta.length > 1 ? `Instagram part ${i + 1} of ${insta.length}` : "Instagram")}  •  ${clock(x.seconds || 0)}`))))));
}

// What a video's voiceover cost: ElevenLabs charges per character of the text it reads, which
// voice.json keeps word for word. Videos from before voice.json: the narration in script.json.
// A Re-edit reuses the voiceover, so the count is what the video cost once, however often it's rebuilt.
async function voiceUsed(p) {
  try {
    if (p.voiceId) return String((await readJson(p.voiceId)).script || "").length;
    if (p.scriptId) {
      const parts = (await readJson(p.scriptId)).segments || [];
      return parts.filter((s) => !s.own).map((s) => String(s.narration || "").trim()).filter(Boolean).join(" ").length;
    }
  } catch { /* no count is better than a wrong one */ }
  return null;
}

function voiceCost(chars, seconds) {
  const b = (x) => h("b", { className: "num" }, typeof x === "number" ? x.toLocaleString() : x);
  const lines = [[b(chars), " characters, about ", b(`${Math.max(1, Math.round(chars / CHARS_PER_MINUTE))} minutes`), " of narration",
    ...(seconds >= 60 ? [" in a ", b(clock(seconds)), " video (about ", b(Math.round(chars / (seconds / 60))), " a minute of video)."] : ["."])]];
  if (creditsLimit && chars) {
    const more = Math.floor((creditsLeft ?? 0) / chars);
    lines.push(["That's ", b(`${Math.max(1, Math.round(chars / creditsLimit * 100))}%`), " of your monthly ", b(creditsLimit), ". With the ",
      b(creditsLeft ?? 0), " you have left, you could make about ", b(more), ` more video${more === 1 ? "" : "s"} like this one.`]);
  }
  lines.push(["Re-editing it doesn't use any more: it keeps the same voiceover."]);
  return h("div", { className: "copy" }, h("div", {}, h("h3", {}, "Voice credits used"), ...lines.map((parts) => h("p", {}, ...parts))));
}

// A new description and thumbnail ideas for a finished video, written from its script by Google's
// AI (free) and saved into its result file, so they stay. The chapter list under the description
// is kept. YouTube isn't changed: paste the new description there yourself.
async function newMeta(p, r) {
  if (!p.scriptId) throw new Error("This video has no script saved, so there's nothing to write from.");
  const [script, saved] = await Promise.all([readJson(p.scriptId), p.settingsId ? readJson(p.settingsId).catch(() => ({})) : {}]);
  const words = (script.segments || []).map((s) => (s.own ? (s.said ? `(On camera) ${s.said}` : "") : s.narration || "")).filter(Boolean).join("\n");
  const meta = await api("meta", { title: r.title || p.name, style: STYLES[saved.style]?.[0] || "", script: words.slice(0, 30000) });
  const chapters = (r.description || "").match(/\n\nChapters:\n[\s\S]*$/)?.[0] || "";
  await writeJson("result.json", { ...r, ...meta, description: meta.description + chapters }, p.id, p.resultId);
  toast("New description and thumbnail ideas saved.", "ok");
  await showResult(p);
}

// How it went: how long the video took to make, and what went wrong along the way (things the
// engine got past on its own: retries, skipped clips), from the log of the run that made it.
// A button shows that whole log. Only the newest 40 runs are known, so an old video may have none.
const ISSUE = /warning|error|trying again|skipp|couldn't|failed|dropped/i;
function howItWent(p) {
  const run = runs.find((r) => r.title === p.name + " · video" && r.conclusion === "success");
  if (!run?.id) return null;
  const took = (new Date(run.updated_at) - new Date(run.started_at || run.created_at)) / 1000;
  const mins = Math.round(took / 60);
  const issues = h("div", {}, h("p", { className: "muted" }, "Reading the log…"));
  const box = h("div", { className: "copy" }, h("div", {},
    h("h3", {}, "How it went"),
    took > 0 && h("p", {}, "Took ", h("b", { className: "num" }, mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${Math.max(1, mins)} min`),
      ` to make, started ${new Date(run.started_at || run.created_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.`),
    issues));
  api("log?run=" + run.id).then(({ lines }) => {
    // The engine's own lines (indented text), not the JSON bodies Google sends with an error;
    // web addresses taken off, so "503 Server Error: Service Unavailable" is what's left.
    const found = lines.filter((l) => ISSUE.test(l) && /^\s*[A-Za-z(]/.test(l) && !/DeprecationWarning|--trace-deprecation/.test(l))
      .map((l) => l.trim().replace(/ for url: \S+/, "").replace(/\s+—\s*\{?$/, "").replace(/ \(attempt \d+\/\d+\)/, ""))
      // The same hiccup again and again (Google's AI busy 18 times) is one line with a count.
      .reduce((seen, l) => seen.set(l, (seen.get(l) || 0) + 1), new Map());
    const listed = [...found].map(([l, n]) => (n > 1 ? `${l} (${n} times)` : l));
    const logBtn = h("button", { className: "btn small", onclick: (e) => e.currentTarget.replaceWith(
      h("pre", { className: "log" }, ...lines.map((l) => (ISSUE.test(l) ? h("mark", {}, l + "\n") : l + "\n")))) }, "Show the full log");
    issues.replaceChildren(...[
      h("p", {}, listed.length ? "What it ran into along the way (it still finished):" : "No problems along the way."),
      listed.length > 0 && h("ul", { className: "issues" }, listed.slice(0, 12).map((l) => h("li", {}, l))),
      listed.length > 12 && h("p", { className: "muted" }, `…and ${listed.length - 12} more in the log.`),
      h("div", { className: "actions", style: "margin-top:.5rem" }, logBtn)].filter(Boolean));
  }, (e) => issues.replaceChildren(h("p", { className: "muted" }, "Couldn't read the log: " + e.message)));
  return box;
}

// ---------- My Music ----------
// The creator's own tracks (a Pixabay download, their own music…), kept in VlogMe/Music in their
// Drive. Each can be tagged with a mood. Music Mood can also be "Any of my tracks" or one track ("track:<id>");
// the engine picks and downloads it (chooseMusic() in engine.js). There are no built-in tracks in this version.
const TRACK_MOODS = { none: "Only when picked", upbeat: "Upbeat", calm: "Calm", inspiring: "Inspiring", beats: "Hip-hop & Beats", happy: "Fun & Happy",
  cinematic: "Cinematic & Epic", lofi: "Lo-fi & Chill", acoustic: "Acoustic & Warm", romantic: "Romantic & Piano", energetic: "Energetic & Workout",
  jazz: "Jazz & Café", luxury: "Luxury & Elegant", tech: "Tech & Modern" };
const trackName = (t) => t.name.replace(/\.[^.]+$/, "");

async function loadMusic() {
  myTracks = F.Music ? await list(`'${F.Music}' in parents and trashed=false and mimeType contains 'audio/'`, "id,name,mimeType,appProperties", "name") : [];
}

// Every Music Mood choice as {value: label}: the moods, then the creator's tracks.
function musicChoices(current = settings.music_mood) {
  const mine = Object.fromEntries(myTracks.map((t) => ["track:" + t.id, "♪ " + trackName(t)]));
  if (String(current).startsWith("track:") && !mine[current]) mine[current] = "♪ A track that was removed (another of yours instead)";
  return { ...MOODS, ...(myTracks.length && { mine: "Any of my tracks" }), ...mine };
}

function musicOptions(current) {
  const all = musicChoices(current);
  const own = Object.fromEntries(Object.entries(all).filter(([k]) => !(k in MOODS)));
  return [...optionsFor(MOODS, current),
    h("optgroup", { label: "My music" }, optionsFor(own, current), h("option", { value: "+music" }, myTracks.length ? "Manage My Music…" : "+ Add your own music…"))];
}

function showMusic() {
  const done = async () => { await loadMusic(); drawSettings(); drawChips(); showMusic(); };
  const picker = h("input", { type: "file", accept: "audio/*,.mp3,.m4a,.wav", multiple: true, hidden: true });
  picker.onchange = () => busy(addBtn, async () => {
    for (const file of picker.files) await uploadFile(file, F.Music, () => {});
    toast(`${picker.files.length === 1 ? "Track" : "Tracks"} added.`, "ok");
    await done();
  });
  const addBtn = h("button", { className: "btn primary", onclick: () => picker.click() }, icon("plus"), "Add tracks");
  const rows = myTracks.map((t) => h("div", { className: "track-row" },
    h("input", { type: "text", value: trackName(t), ariaLabel: "Track name", maxLength: 80, onchange: (e) => busy(e.target, async () => {
      const name = e.target.value.trim();
      if (!name) return;
      await postJson(`${DRIVE}/${t.id}`, { name: name + (t.name.match(/\.[^.]+$/)?.[0] || ".mp3") }, "PATCH");
      await loadMusic(); drawSettings(); drawChips();
    }) }),
    h("select", { ariaLabel: "Mood for " + trackName(t), onchange: (e) => busy(e.target, async () => {
      await postJson(`${DRIVE}/${t.id}`, { appProperties: { mood: e.target.value } }, "PATCH");
      t.appProperties = { mood: e.target.value };
    }) }, optionsFor(TRACK_MOODS, t.appProperties?.mood || "none")),
    h("a", { className: "btn small", href: `https://drive.google.com/file/d/${t.id}/view`, target: "_blank", rel: "noopener", title: "Play in Google Drive" }, icon("play")),
    h("button", { className: "btn small tool danger", ariaLabel: "Remove " + trackName(t), onclick: (e) => busy(e.currentTarget, async () => {
      if (!await ask(`Remove "${trackName(t)}"?`, "It goes to Google Drive's trash, where you can get it back for about 30 days.", { confirmLabel: "Remove", danger: true })) return;
      await postJson(`${DRIVE}/${t.id}`, { trashed: true }, "PATCH");
      if (settings.music_mood === "track:" + t.id) set("music_mood", "any");
      await done();
    }) }, icon("trash"))));
  openSheet("My Music",
    h("p", { className: "muted" }, "Add your own tracks: a song from ", h("a", { href: LINKS.pixabayMusic, target: "_blank", rel: "noopener" }, "Pixabay Music"), " (free; download it there first), your own music, anything you're allowed to use. They're kept in VlogMe Free › Music in your Google Drive."),
    h("p", { className: "muted", style: "margin:.6rem 0 1rem" }, "Give a track a mood and it's used for that mood (and Any mood). Or pick one track for a video under Music Mood. Note: YouTube sometimes flags popular free tracks with a copyright claim; it can usually be cleared by disputing it with the track's licence."),
    rows.length ? rows : h("p", { className: "empty" }, "No tracks yet."),
    h("div", { className: "actions", style: "margin-top:1rem" }, addBtn, picker,
      F.Music && h("a", { className: "btn", href: `https://drive.google.com/drive/folders/${F.Music}`, target: "_blank", rel: "noopener" }, icon("folder"), "Open folder")));
}

function showVoices() {
  const box = h("div");
  const voiceRow = (v = { name: "", id: "", gender: "female" }) => {
    const row = h("div", { className: "voice-row" },
      h("input", { type: "text", placeholder: "Name, e.g. My voice", value: v.name, ariaLabel: "Voice name" }),
      h("select", { ariaLabel: "Voice type" }, optionsFor(GENDERS, GENDERS[v.gender] ? v.gender : "neutral")),
      h("input", { type: "text", placeholder: "ElevenLabs voice ID", value: v.id, ariaLabel: "ElevenLabs voice ID" }),
      h("button", { className: "x", ariaLabel: "Remove voice", onclick: () => row.remove() }, icon("x")));
    box.append(row);
  };
  settings.voices.forEach(voiceRow);
  if (!settings.voices.length) voiceRow();

  openSheet("My Voices",
    h("p", { className: "muted", style: "margin-bottom:1rem" }, "The voices in your ElevenLabs account are already in the Voice menu. To give one your own name or tag, or to add another, paste its voice ID here (in ElevenLabs: Voices, the ⋯ next to a voice, Copy voice ID). ",
      h("a", { href: ELEVENLABS_LINK, target: "_blank", rel: "noopener" }, "Find or clone voices on ElevenLabs"), "."),
    box,
    h("button", { className: "link", style: "margin-bottom:1.25rem", onclick: () => voiceRow() }, icon("plus"), "Add a voice"),
    h("div", { className: "actions" }, h("button", { className: "btn primary", onclick: () => {
      const voices = [...box.children]
        .map((row) => { const [n, id] = row.querySelectorAll("input"); return { name: n.value.trim(), id: id.value.trim(), gender: row.querySelector("select").value }; })
        .filter((v) => v.id)
        .map((v) => ({ ...v, name: v.name || v.id }));
      if (![...voices, ...myVoices.voices].some((v) => v.id === settings.voice)) settings.voice = "";
      set("voices", voices);
      drawSettings();
      $("sheet").close();
    } }, "Save voices")));
}

// ---------- account ----------

// The circle in the top right (and in the account panel): the photo if there is one, otherwise a person icon.
function avatarInto(el) {
  const photo = /^data:image\//.test(settings.avatar) ? settings.avatar : G.user()?.picture || ""; // their Google photo until they add one
  el.replaceChildren(photo ? h("img", { src: photo, alt: "", referrerPolicy: "no-referrer", onerror() { this.replaceWith(icon("user")); } }) : icon("user"));
}
function drawUser() {
  $("userName").textContent = "My account";
  avatarInto($("avatar"));
}

// Shrinks any picture to a 160px square (cropped from the middle) so it is small enough to keep with the settings.
async function squarePhoto(file) {
  const picture = await createImageBitmap(file);
  const side = Math.min(picture.width, picture.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: 160, height: 160 });
  canvas.getContext("2d").drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 160, 160);
  return canvas.toDataURL("image/jpeg", 0.85);
}

function showAccount() {
  const preview = h("div", { className: "avatar big" });
  avatarInto(preview);
  const setPhoto = (data) => { set("avatar", data); drawUser(); avatarInto(preview); };
  const photoInput = h("input", { type: "file", accept: "image/*", hidden: true, onchange: (e) => busy(uploadBtn, async () => {
    if (e.target.files[0]) setPhoto(await squarePhoto(e.target.files[0]));
    e.target.value = "";
  }) });
  const uploadBtn = h("button", { className: "btn", onclick: () => photoInput.click() }, icon("upload"), "Upload photo");

  const me = G.user();
  openSheet("Your account",
    h("div", { className: "photo-row" }, preview,
      h("div", { className: "actions" }, uploadBtn, photoInput,
        h("button", { className: "btn", onclick: () => setPhoto("") }, "Remove photo"))),
    h("div", { className: "copy" }, h("div", {}, h("h3", {}, me?.name || "Your Google account"), h("p", {}, me?.email || ""))),
    h("p", { className: "muted gap-top" }, "You're signed in with Google, so there is no password to keep here. Signing out removes your keys from this browser."),
    h("div", { className: "actions gap-top" },
      h("button", { className: "btn primary", onclick: () => showKeys() }, icon("key"), "Keys"),
      h("button", { className: "btn", onclick: signOut }, icon("out"), "Sign out")));
}

// ---------- Keys ----------
// The person's own Gemini and ElevenLabs keys (see keys.js). Opens by itself after signing in while one is missing, and
// from Quick Access, straight at the key asked for.
function showKeys(at) {
  const voicePick = h("select", { ariaLabel: "Default voice", onchange: (e) => { K.save("vm_voice", e.target.value); set("voice", ""); gotVoices({ ...myVoices, voice: e.target.value }); } });
  const voiceRow = h("label", { className: "field", hidden: true }, "Default voice", h("span", { className: "hint" }, "Reads your videos unless you pick another under Voice."), voicePick);
  const showList = (voices) => {
    if (!voices.some((v) => v.id === K.defaultVoice())) K.save("vm_voice", voices[0].id);
    voicePick.replaceChildren(...voices.map((v) => h("option", { value: v.id, selected: v.id === K.defaultVoice() }, v.name)));
    voiceRow.hidden = false;
    gotVoices({ voices, voice: K.defaultVoice() });
  };
  const fields = {};
  const box = (title, name, has, steps, link, check) => {
    const state = h("span", { className: "state" }), msg = h("p", { className: "msg" });
    msg.setAttribute("role", "status");
    // A plain text box: dictation, clipboard and password tools often refuse to fill a password one. Emptied once saved.
    const field = fields[name] = h("input", { type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: false, ariaLabel: title + " key" });
    const save = h("button", { className: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      msg.className = "msg"; msg.textContent = "Checking…";
      try {
        const key = field.value.trim();
        await check(key);
        K.save(name, key);
        field.value = "";
        msg.textContent = "It works.";
        draw();
      } catch (e) { msg.className = "msg bad"; msg.textContent = e.message; }
    }) }, "Save and check");
    const remove = h("button", { className: "btn", onclick: (e) => busy(e.currentTarget, async () => {
      if (!await ask(`Disconnect ${title.replace(/^\d\. | \(.*/g, "")}?`, "No videos can be made until you paste a key again.", { confirmLabel: "Disconnect", danger: true })) return;
      K.save(name, "");
      msg.textContent = "";
      if (name === "vm_eleven") { voiceRow.hidden = true; gotVoices({ voices: [], voice: "" }); }
      draw();
    }) }, "Disconnect");
    const show = () => {
      const key = has();
      state.textContent = key ? `Connected (ends in ${key.slice(-4)})` : "Disconnected";
      state.classList.toggle("ok", Boolean(key));
      field.placeholder = key ? "Paste a new key to change it" : "Paste your key here";
      remove.hidden = !key;
    };
    const draw = () => { show(); drawAccounts(); done.hidden = !(K.geminiKey() && K.elevenKey()); if (name === "vm_eleven") drawCredits(); };
    show();
    field.onkeydown = (e) => { if (e.key === "Enter") save.click(); }; // braces matter: a handler that returns false cancels the key
    return h("div", { className: "keybox" }, h("h3", {}, icon("key"), title, state), steps, h("div", { className: "actions keylink" }, link), h("label", { className: "field" }, "Key", field), h("div", { className: "actions" }, save, remove), msg);
  };
  const b = (text) => h("b", {}, text);
  const li = (...kids) => h("li", {}, ...kids);
  const out = (href, text) => h("a", { href, target: "_blank", rel: "noopener" }, text);
  const go = (href, text) => h("a", { className: "btn small", href, target: "_blank", rel: "noopener" }, text, icon("arrow"));
  const done = h("button", { className: "btn success big gap-top", hidden: !(K.geminiKey() && K.elevenKey()), onclick: () => $("sheet").close() }, icon("check"), "All set: start making videos");
  openSheet(K.ready() ? "Keys" : "Connect your keys to start",
    h("p", { className: "muted" }, window.demo ? "These are sample videos, but the keys you save here are real: they are ready to use once you sign in with Google." : K.ready() ? "Change a key any time: paste the new one and it replaces the old one."
      : "VlogMe needs two keys of your own: one for the AI that watches your clips and writes the script, one for the voice. It takes about 5 minutes, once."),
    box("1. Google Gemini (free)", "vm_gemini", K.geminiKey, h("ol", {},
      li("Open ", out(LINKS.geminiKey, "aistudio.google.com/apikey"), " and sign in with your Google account."),
      li("Press ", b("Create API key"), ". If it asks for a project, choose the one it offers or create one."),
      li("Copy the key, paste it below and press ", b("Save and check"), ".")),
      go(LINKS.geminiKey, "Get your Gemini key"),
      async (key) => K.save("vm_model", await K.checkGemini(key))),
    box("2. ElevenLabs (the voice)", "vm_eleven", K.elevenKey, h("ol", {},
      li(out(ELEVENLABS_LINK, "Sign up for ElevenLabs"), ", or log in if you have an account."),
      li("Open ", out(LINKS.elevenKey, "Developers, then API Keys"), " and press ", b("Create Key"), "."),
      li("Turn ", b("Restrict Key"), " off and create the key. It works for your whole ElevenLabs account, so don't share it."),
      li("Copy the key straight away (it starts with ", b("sk_"), " and is only shown once), paste it below and press ", b("Save and check"), ".")),
      go(LINKS.elevenKey, "Get your ElevenLabs key"),
      async (key) => showList(await K.checkEleven(key))),
    voiceRow,
    h("p", { className: "muted" }, "Your keys stay in this browser until you sign out, and only go to Google and ElevenLabs. Checking them is free. On a free Gemini key, Google may use what is sent to it to improve its products. " + DISCLOSURE),
    done);
  if (at) fields[at].focus();
  if (K.elevenKey()) K.checkEleven(K.elevenKey()).then(showList, () => {});
}

// ---------- shell ----------

// What VlogMe is connected to. Google's three come with the sign-in (YouTube unless its box was unticked), the other two
// with their keys. All five always show; one that isn't connected has a Connect button.
const links = () => [
  ["folder", "Google Drive", G.connected("drive")], ["image", "Google Photos", G.connected("photos")], ["yt", "YouTube", G.connected("youtube")],
  ["sparkle", "Google Gemini", K.geminiKey(), "vm_gemini"], ["eleven", "ElevenLabs", K.elevenKey(), "vm_eleven"],
].map(([shape, name, ok, key]) => ({ shape, name, key, ok: Boolean(ok || (window.demo && !key)) }));
let linksLook = "";
function drawAccounts() {
  const all = links();
  linksLook = all.map((a) => a.ok).join();
  $("accounts").replaceChildren(...all.map(({ shape, name, key, ok }) => h("div", { className: "account" }, h("div", { className: "tile" }, icon(shape)),
    h("div", {}, h("b", {}, name), h("small", { className: ok ? "ok" : "off" }, ok ? "Connected" : "Disconnected")),
    !ok && h("button", { className: "btn small", ariaLabel: `Connect ${name}`, onclick: (e) => {
      if (key) return showKeys(key);
      busy(e.currentTarget, async () => { await G.signIn({ again: G.signedIn() }); drawAccounts(); });
    } }, "Connect"))));
}
// Google ends a sign-in after an hour: show it when it happens.
setInterval(() => { if (signedIn && links().map((a) => a.ok).join() !== linksLook) drawAccounts(); }, 15000);

// Signing out leaves nothing behind in this browser: no sign-in, no keys, nothing remembered.
async function signOut() {
  if (engine.busy() && !await ask("Sign out while a video is being made?", "It stops, and you can press Try again after signing back in. Anything already done is saved.", { confirmLabel: "Sign out", danger: true })) return;
  G.signOut();
  K.forget();
  engine.stop();
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* private mode */ }
  location.replace("/");
}

// Google ends a sign-in after an hour. If that happens while something needs it, this asks for one click and waits.
G.onExpired(() => new Promise((resolve) => {
  const dlg = $("againDialog"), msg = h("p", { className: "ask-text" }, "Google ends a sign-in after an hour. Press the button to carry on: whatever is being made waits for you and nothing is lost.");
  notify("VlogMe needs you", "Reconnect Google to carry on.");
  dlg.replaceChildren(h("h2", {}, "Reconnect Google"), msg, h("div", { className: "actions" },
    h("button", { className: "btn primary", onclick: (e) => busy(e.currentTarget, async () => {
      await G.signIn();
      drawAccounts();
      dlg.oncancel = null;
      dlg.close();
      resolve();
    }) }, "Reconnect"),
    h("button", { className: "btn", onclick: signOut }, "Sign out")));
  dlg.oncancel = (e) => e.preventDefault(); // Esc would leave the engine waiting for ever
  if (!dlg.open) dlg.showModal();
}));

async function start() {
  signedIn = true;
  if (!window.demo) K.belongTo(G.user().sub);
  $("login").hidden = true;
  $("app").hidden = false;
  drawUser();
  $("vgrid").replaceChildren(h("div", { className: "empty" }, "Connecting to Google Drive…"));
  try {
    F.root = await ensureRoot();
    await Promise.all(["Inbox", "Finished", "Processed", "Music"].map(async (n) => { F[n] = await ensureFolder(n, F.root); }));
    await engine.init(F, {
      onChange(name, progress) { const p = projects.find((x) => x.name === name); if (p) { p.progress = progress; drawProgress(); } },
      onDone(name, what) {
        notify({ script: "Your script is ready", video: "Your video is ready", failed: "A video didn't finish" }[what], name);
        if (!$("sheet").open || listOpen) refreshVideos();
      },
    });
    await loadMusic();
    const [saved] = await list(`'${F.root}' in parents and name='settings.json' and trashed=false`);
    if (saved) { settingsId = saved.id; settings = { ...DEFAULTS, ...(await readJson(saved.id)) }; }
    // Pop-up Words used to be on/off; it is a size now.
    if (!(settings.popups in POPUPS)) settings.popups = settings.popups === false ? "off" : settings.popups === true ? "small" : DEFAULTS.popups;
    if (!STYLES[settings.style]) settings.style = DEFAULTS.style; // a style that has since been removed
    settings.formats = formatsOf(settings); // saved before Formats existed: from orientation + shorts
  } catch (e) {
    console.error(e);
    $("vgrid").replaceChildren(banner(e.message));
    toast(e.message, "error");
    return;
  }
  drawUser(); drawAccounts(); drawSettings(); drawStyles(); drawFormats(); drawChips(); drawFiles();
  if (K.elevenKey()) K.checkEleven(K.elevenKey()).then((voices) => gotVoices({ voices, voice: K.defaultVoice() }), () => {});
  if (!K.ready()) showKeys(); // nothing can be made without them
  await refreshVideos();
}

// Icons for the fixed parts of the page (see data-icon in index.html).
for (const el of document.querySelectorAll("[data-icon]")) {
  const svg = icon(el.dataset.icon);
  el.tagName === "I" ? el.replaceWith(svg) : el.append(svg);
}
for (const el of document.querySelectorAll("[data-pos]")) el.style.objectPosition = el.dataset.pos;
for (const el of document.querySelectorAll("[data-bg]")) el.style.background = el.dataset.bg;
// Use the owner's own sign-in background if one has been put in web/login/.
Object.assign(new Image(), { onload: () => $("login").classList.add("own-bg"), src: "login/background.jpg" });
$("login").querySelector(".story").classList.add("own-clips"); // the picture pile in login/clips.png
// The soundwave under the sign-in picture: bars that swell in the middle.
$("wave").append(...Array.from({ length: 46 }, (_, i) => {
  const bar = document.createElement("i");
  bar.style.height = `${Math.round(6 + 38 * Math.sin((i / 45) * Math.PI) ** 2 * (0.45 + 0.55 * Math.abs(Math.sin(i * 1.7))))}px`;
  return bar;
}));

$("googleBtn").onclick = (e) => busy(e.currentTarget, async () => {
  $("loginMsg").textContent = "";
  try { await G.signIn(); } catch (err) { $("loginMsg").textContent = err.message; return; }
  start();
});

for (const btn of document.querySelectorAll("[data-go]")) {
  btn.onclick = () => {
    document.querySelector(".side nav .on")?.classList.remove("on");
    btn.classList.add("on");
    $(btn.dataset.go).scrollIntoView();
  };
}
$("navVoices").onclick = showVoices;
$("navMusic").onclick = showMusic;
$("navVideos").onclick = $("viewAll").onclick = showAllVideos;
$("navShorts").onclick = $("viewShorts").onclick = showAllShorts;
$("navFeeds").onclick = $("viewFeeds").onclick = showAllFeeds;
$("sheet").addEventListener("close", () => {
  listOpen = false;
  // Closing a dialog only hides it: a player left inside keeps playing its sound. Empty it so it stops.
  if (!$("sheet").open) $("sheet").replaceChildren();
});
// A click on the dimmed page around the pop-up closes it (not one on its scrollbar, which is inside its box).
$("sheet").addEventListener("click", (e) => {
  const box = e.currentTarget.getBoundingClientRect();
  if (e.target === e.currentTarget && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) e.currentTarget.close();
});
$("userBtn").onclick = showAccount;
$("navOut").onclick = signOut;
$("navHelp").onclick = showHelp;
$("navKeys").onclick = () => showKeys();
$("search").oninput = drawVideos;
$("refresh").onclick = (e) => busy(e.currentTarget, refreshVideos);
$("cleanRefresh").onclick = (e) => busy(e.currentTarget, refreshVideos);
$("creditRefresh").onclick = (e) => busy(e.currentTarget, drawCredits);
$("presetBtn").onclick = (e) => busy(e.currentTarget, savePreset);
$("createBtn").onclick = (e) => busy(e.currentTarget, createVideo);

const drop = $("drop");
drop.onclick = () => $("fileInput").click();
drop.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") $("fileInput").click(); };
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); addFiles(e.dataTransfer.files); };
$("fileInput").onclick = (e) => e.stopPropagation(); // its own click must not re-trigger the drop area's
$("fileInput").onchange = (e) => { addFiles(e.target.files); e.target.value = ""; };
$("srcDevice").onclick = () => $("fileInput").click();
$("srcDrive").onclick = () => browseDrive(addPicked);
$("srcPhotos").onclick = (e) => busy(e.currentTarget, () => pickFromPhotos(addPicked));

// When steps 1 to 3 end above the bottom of the settings column, stretch step 3 to meet it. Then
// whatever comes next (step 4) starts clear of the column and gets the full width, with no empty
// band. When a long file list makes the steps the longer side, nothing is stretched.
function evenColumns() {
  const [s3, s4, find, right] = [".s3", ".s4", ".find", ".right"].map((q) => document.querySelector(q));
  s3.style.minHeight = s4.style.minHeight = "";
  if (getComputedStyle(right).float !== "right") return; // stacked layout on small screens
  const edge = right.getBoundingClientRect().bottom + parseFloat(getComputedStyle(right).marginBottom);
  const short = edge - s3.getBoundingClientRect().bottom;
  if (short <= 0) return; // the steps already reach past the column
  if (short < 260) {
    // Step 4 would start in a sliver beside the column: stretch step 3 to the column's edge so step 4 starts below it, full width.
    s3.style.minHeight = `${s3.offsetHeight + short}px`;
    return;
  }
  // Otherwise step 4 and the search block under it sit beside the column. If the search block ends
  // above the column's edge, stretch step 4 so it meets it: its notes box grows, so the search block
  // ends right where Your Recent Videos starts.
  const gap = edge - find.getBoundingClientRect().bottom;
  if (gap > 0) s4.style.minHeight = `${s4.offsetHeight + gap}px`;
}
const columnsWatcher = new ResizeObserver(evenColumns);
// Steps 3 and 4 too: they settle after sign-in, and the search block must still end where Your Recent Videos starts.
for (const part of [".hero", ".s1", ".s2", ".s3", ".s4", ".right", "#notices"]) columnsWatcher.observe(document.querySelector(part));

// Keep progress fresh while something is being made. Only the video grid is redrawn, never a form.
setInterval(() => {
  if (!signedIn || document.hidden || $("sheet").open || !projects.some((p) => isWorking(statusOf(p).key))) return;
  loadProjects().then(() => (videosLook() !== drawnLook ? drawVideos() : drawProgress()), () => {});
}, 15000);

// ?demo shows the dashboard with sample videos: nothing real is touched, saved or sent.
if (new URLSearchParams(location.search).has("demo")) {
  (await import("./demo.js")).enableDemo();
  start();
} else if (G.signedIn()) start();
else {
  G.signOut(); // what's left of a sign-in that has run out
  $("login").hidden = false;
}
