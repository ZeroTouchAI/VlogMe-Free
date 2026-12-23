// Google Drive: where every video, script, recording and setting is kept. The browser talks to Google directly.
import { token, expire } from './google.js';

export const DRIVE = 'https://www.googleapis.com/drive/v3/files';
export const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const PHOTOS = 'https://photospicker.googleapis.com/v1';
export const FOLDER = 'application/vnd.google-apps.folder';
const YOUTUBE = 'https://www.googleapis.com/upload/youtube/v3/';
const wait = (seconds) => new Promise((r) => setTimeout(r, seconds * 1000));

// A failed answer from a service, with what it said. `service` picks the plain-words explanation in engine.js.
export async function refused(r, service) {
  const body = await r.json().catch(() => ({}));
  const said = body.error?.message || body.detail?.message || (typeof body.detail === 'string' && body.detail) || String(r.status);
  return Object.assign(new Error(`${service}: ${said}`), { service, status: r.status, said, full: /storageQuotaExceeded/.test(JSON.stringify(body)) });
}

// Google, with the person's sign-in. Reads are tried again when Google hiccups; anything that creates something isn't.
export async function g(url, init = {}, service = 'Google') {
  const tries = (init.method || 'GET') === 'GET' ? 3 : 1;
  for (let n = 1, renewed = false; ; n++) {
    let r;
    try {
      r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + (await token()) } });
    } catch (e) {
      if (n < tries && e instanceof TypeError) { await wait(n * 2); continue; }
      throw e instanceof TypeError ? new Error("Couldn't reach Google. Check your connection and try again.") : e;
    }
    if (r.ok) return r;
    if (r.status === 401 && !renewed) { renewed = true; n = 0; expire(); continue; } // the sign-in ran out: asks to reconnect
    if (n < tries && (r.status === 429 || r.status >= 500)) { await wait(n * 2); continue; }
    throw await refused(r, service);
  }
}

export const quote = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export async function list(q, fields = 'id,name,mimeType', orderBy = 'name') {
  const found = [];
  let pageToken;
  do {
    const params = new URLSearchParams({ q, orderBy, pageSize: 200, fields: `nextPageToken,files(${fields})` });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await (await g(`${DRIVE}?${params}`)).json();
    found.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);
  return found;
}

export const postJson = (url, body, method = 'POST') =>
  g(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function ensureFolder(name, parent) {
  const [found] = await list(`'${parent}' in parents and name='${quote(name)}' and mimeType='${FOLDER}' and trashed=false`);
  if (found) return found.id;
  return (await (await postJson(DRIVE, { name, mimeType: FOLDER, parents: [parent] })).json()).id;
}

// VlogMe's own folder, found by a private mark on it, so it is never mixed up with another folder of that name.
export async function ensureRoot() {
  if (window.demo) return ensureFolder('VlogMe', 'root');
  const [found] = await list(`appProperties has { key='vlogme' and value='root' } and trashed=false`, 'id', 'createdTime');
  if (found) return found.id;
  return (await (await postJson(DRIVE, { name: 'VlogMe Free', mimeType: FOLDER, parents: ['root'], appProperties: { vlogme: 'root' } })).json()).id;
}

export const readJson = async (id) => (await g(`${DRIVE}/${encodeURIComponent(id)}?alt=media`)).json();

export async function writeJson(name, obj, parent, id) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  if (id) {
    await g(`${UPLOAD}/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: blob });
    return id;
  }
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name, parents: [parent] })], { type: 'application/json' }));
  form.append('file', blob);
  return (await (await g(`${UPLOAD}?uploadType=multipart`, { method: 'POST', body: form })).json()).id;
}

export const trash = (id) => postJson(`${DRIVE}/${encodeURIComponent(id)}`, { trashed: true }, 'PATCH');

// Sends a big file to an upload address Google gave out. If the connection drops it carries on from where Google got to.
async function send(url, file, what, onProgress) {
  let from = 0;
  for (let fails = 0; ;) {
    const answer = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', url);
      if (fails) xhr.setRequestHeader('Content-Range', from < 0 ? `bytes */${file.size}` : `bytes ${from}-${file.size - 1}/${file.size}`);
      xhr.upload.onprogress = (e) => { if (from >= 0 && e.lengthComputable) onProgress((from + e.loaded) / file.size); };
      xhr.onload = () => resolve(xhr);
      xhr.onerror = () => resolve(null);
      xhr.send(from < 0 ? null : from ? file.slice(from) : file);
    });
    if (answer && answer.status >= 200 && answer.status < 300) { onProgress(1); return JSON.parse(answer.responseText || '{}'); }
    if (answer?.status === 308) { from = Number(/-(\d+)$/.exec(answer.getResponseHeader('Range') || '')?.[1] ?? -1) + 1; continue; }
    if ((answer && answer.status < 500) || ++fails > 6) {
      let said = '';
      try { said = JSON.parse(answer.responseText).error.message; } catch { /* no reason given */ }
      throw Object.assign(new Error(answer ? `Upload of ${what} failed (${answer.status}). ${said}` : `Upload of ${what} was interrupted. Check your connection and try again.`),
        { full: /storageQuotaExceeded/.test(answer?.responseText || '') });
    }
    await wait(fails * 3);
    from = -1; // ask how much arrived
  }
}

// Big files go straight from this browser to Drive. Returns the new file's id.
export async function uploadFile(file, parent, onProgress = () => {}, name = file.name) {
  const init = await g(`${UPLOAD}?uploadType=resumable&fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': file.type || 'application/octet-stream' },
    body: JSON.stringify({ name, parents: [parent] }),
  });
  const url = init.headers.get('Location');
  if (!url) throw new Error("Google Drive didn't return an upload address.");
  if (window.demo) return onProgress(1); // sample mode: pretend it uploaded
  return (await send(url, file, name, onProgress)).id;
}

export const fileLink = (id) => `https://drive.google.com/file/d/${id}/view`;
export const download = async (f) => {
  const blob = await (await g(`${DRIVE}/${encodeURIComponent(f.id)}?alt=media`)).blob();
  return f.mimeType && blob.type !== f.mimeType ? blob.slice(0, blob.size, f.mimeType) : blob;
};

// Copies a file the person picked in their Drive into the video's folder, inside Drive. Returns nothing.
export async function copyInto(f, name, parent) {
  try { await postJson(`${DRIVE}/${f.id}/copy`, { name, parents: [parent] }); } catch (e) {
    if (![403, 404].includes(e.status) || e.full) throw e;
    await uploadFile(await download(f), parent, () => {}, name); // Google won't copy this one for an app: down and up again
  }
}

// Bytes free in the person's Drive, or null when there is no limit.
export async function freeSpace() {
  const q = (await (await g('https://www.googleapis.com/drive/v3/about?fields=storageQuota')).json()).storageQuota || {};
  return q.limit ? Number(q.limit) - Number(q.usage || 0) : null;
}

// Uploads a video to the person's YouTube channel and returns its address. Private, unless a publish time is given.
export async function uploadToYouTube(file, { title, description, tags, thumbnail, publishAt }, onProgress, warn) {
  const init = await g(`${YOUTUBE}videos?uploadType=resumable&part=snippet,status`, {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(file.size) },
    body: JSON.stringify({
      snippet: { title: title.replace(/[<>]/g, '').slice(0, 100), description: description.replace(/[<>]/g, '').slice(0, 4900), tags: tags.map((t) => String(t).replace(/^#+/, '')), categoryId: '19', defaultLanguage: 'en', defaultAudioLanguage: 'en' },
      status: { privacyStatus: 'private', selfDeclaredMadeForKids: false, ...(publishAt && { publishAt }) },
    }),
  }, 'YouTube');
  const { id } = await send(init.headers.get('Location'), file, 'the video to YouTube', onProgress);
  if (thumbnail) { // a custom picture needs a phone-verified channel
    await g(`${YOUTUBE}thumbnails/set?videoId=${id}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: thumbnail }, 'YouTube')
      .catch((e) => warn(`Warning: YouTube didn't take the thumbnail: ${e.said || e.message}`));
  }
  return `https://www.youtube.com/watch?v=${id}`;
}

// ---------- Google Photos ----------

export async function pickedItems(sessionId) {
  const items = [];
  let pageToken;
  do {
    const params = new URLSearchParams({ sessionId, pageSize: 100 });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await (await g(`${PHOTOS}/mediaItems?${params}`, {}, 'Google Photos')).json();
    items.push(...(page.mediaItems || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

// A picked photo or video. Google Photos doesn't let web pages read these directly, so when the browser is refused it
// comes through /api/photo (which stores nothing).
let direct = true;
export async function photoFile(url) {
  if (window.demo) return (await g(url)).blob();
  if (direct) {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + (await token()) } }).catch(() => null);
    if (r?.ok) return r.blob();
    direct = false;
  }
  return (await g('/api/photo', { headers: { 'x-photo-url': url } }, 'Google Photos')).blob();
}
