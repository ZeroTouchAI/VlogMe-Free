import { tokenFor, forgetToken } from './gtoken.js';

// "Google Photos": uses Google's Photos Picker. The user picks in Google Photos' own window; this app
// only receives the items they picked, downloads them into the browser and then deletes the session.
// Sign-in only, no API key. Needs the "Photos Picker API" enabled in the Google Cloud project.
const SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const API = 'https://photospicker.googleapis.com/v1';
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = (d, fallback) => { const n = parseFloat(String(d || '')); return Number.isFinite(n) && n > 0 ? n : fallback; };

async function api(tk, path, init = {}) {
  const r = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${tk}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (r.status === 401) { forgetToken(SCOPE); throw new Error('Your Google Photos access expired. Close this and try again.'); }
  if (r.status === 403) throw new Error('Google blocked Photos access for this app. The Google Photos Picker API may not be turned on yet, or the permission was not allowed.');
  if (r.status === 400 || r.status === 412) throw new Error('Google Photos could not start. Make sure this Google account uses Google Photos.');
  if (!r.ok) throw new Error(`Google Photos error ${r.status}.`);
  return r.status === 204 ? null : r.json();
}

// Opens the picker window flow; resolves to [{ id, name, mime, kind, baseUrl }] (empty if cancelled).
export async function pickPhotosItems() {
  const tk = await tokenFor(SCOPE, 'Google Photos');
  const modal = $('photosModal'), open = $('photosOpen'), msg = $('photosMsg');
  msg.textContent = 'Setting things up...';
  open.removeAttribute('href'); open.setAttribute('aria-disabled', 'true');
  let session;
  try { session = await api(tk, '/sessions', { method: 'POST', body: JSON.stringify({}) }); }
  catch (e) { throw e; }
  let cancelled = false;
  return new Promise((resolve, reject) => {
    const finish = (val, err) => {
      cancelled = true;
      modal.hidden = true;
      document.removeEventListener('keydown', onKey);
      $('photosClose').onclick = modal.onclick = null;
      api(tk, `/sessions/${encodeURIComponent(session.id)}`, { method: 'DELETE' }).catch(() => {});
      err ? reject(err) : resolve(val);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish([]); };
    $('photosClose').onclick = () => finish([]);
    modal.onclick = (e) => { if (e.target === modal) finish([]); };
    document.addEventListener('keydown', onKey);
    open.href = session.pickerUri.replace(/\/+$/, '') + '/autoclose';
    open.removeAttribute('aria-disabled');
    msg.textContent = 'Waiting for you to pick items in Google Photos...';
    modal.hidden = false; open.focus();
    (async () => {
      const t0 = Date.now();
      let interval = secs(session.pollingConfig?.pollInterval, 3) * 1000;
      const limit = secs(session.pollingConfig?.timeoutIn, 600) * 1000;
      for (;;) {
        await sleep(interval);
        if (cancelled) return;
        if (Date.now() - t0 > limit) return finish([], new Error('Google Photos timed out waiting for your selection. Try again.'));
        let s;
        try { s = await api(tk, `/sessions/${encodeURIComponent(session.id)}`); } catch (e) { return finish([], e); }
        if (cancelled) return;
        if (s.mediaItemsSet) break;
        interval = secs(s.pollingConfig?.pollInterval, interval / 1000) * 1000;
      }
      msg.textContent = 'Getting your selection...';
      const items = [];
      let page = '';
      try {
        do {
          const d = await api(tk, `/mediaItems?sessionId=${encodeURIComponent(session.id)}&pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
          for (const m of d.mediaItems || []) {
            const f = m.mediaFile || {};
            items.push({ id: m.id, name: f.filename || `${m.id}.jpg`, mime: f.mimeType || '', kind: m.type === 'VIDEO' ? 'video' : 'photo', baseUrl: f.baseUrl, size: 0 });
          }
          page = d.nextPageToken || '';
        } while (page);
      } catch (e) { return finish([], e); }
      finish(items);
    })();
  });
}

// Downloads one picked item into a File. Photos come as a JPEG up to 2400 px (so HEIC works too).
export async function downloadPhotosItem(item, onProgress) {
  const tk = await tokenFor(SCOPE, 'Google Photos');
  const url = item.kind === 'video' ? `${item.baseUrl}=dv` : `${item.baseUrl}=w2400-h2400`;
  let r;
  try { r = await fetch(url, { headers: { Authorization: `Bearer ${tk}` } }); }
  catch {
    throw new Error('Google does not let this page read photos straight from Google Photos. Save them to your device from Google Photos, then add them with "My Videos & Photos".');
  }
  if (!r.ok) throw new Error(`Google Photos error ${r.status}: could not download ${item.name}.`);
  const total = Number(r.headers.get('content-length')) || 0;
  const chunks = [];
  let got = 0;
  if (r.body?.getReader) {
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      if (onProgress) onProgress(got, total);
    }
  } else chunks.push(new Uint8Array(await r.arrayBuffer()));
  const name = item.kind === 'photo' ? item.name.replace(/\.[a-z0-9]{2,5}$/i, '') + '.jpg' : item.name;
  return new File(chunks, name, { type: item.kind === 'photo' ? 'image/jpeg' : (item.mime || 'video/mp4') });
}
