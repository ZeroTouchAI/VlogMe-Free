import { GOOGLE_CLIENT_ID } from './auth-config.js';

// "My Google Drive": uses the user's Google sign-in only (no API key). The first click asks Google for
// read-only Drive access, then a small in-app list shows their videos. Only the clips they tick are
// downloaded, straight into the browser. Nothing is changed in their Drive and nothing is sent elsewhere.
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3/files';

let token = null;
let until = 0;
const $ = (id) => document.getElementById(id);

function waitForGoogle() {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      if (window.google?.accounts?.oauth2) return resolve();
      if (Date.now() - t0 > 10000) return reject(new Error('Google could not load. Check your connection or ad blocker and try again.'));
      setTimeout(poll, 100);
    })();
  });
}

async function getToken() {
  if (token && Date.now() < until) return token;
  await waitForGoogle();
  return new Promise((resolve, reject) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        if (!r.access_token) return reject(new Error(r.error_description || r.error || 'Google Drive access was not granted.'));
        if (r.scope && !r.scope.includes('drive.readonly')) return reject(new Error('Google Drive access was not granted. Tick the Drive box on the Google screen and try again.'));
        token = r.access_token;
        until = Date.now() + ((Number(r.expires_in) || 3600) - 60) * 1000;
        resolve(token);
      },
      error_callback: (e) => reject(new Error(
        e?.type === 'popup_closed' ? 'Google Drive access was cancelled.'
          : e?.type === 'popup_failed_to_open' ? 'Your browser blocked the Google popup. Allow popups for this site and try again.'
          : 'Google Drive access failed.')),
    }).requestAccessToken({ prompt: '' });
  });
}

const fmtSize = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

async function listVideos(tk, query, pageToken) {
  const safe = query.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `mimeType contains 'video/' and trashed = false${safe ? ` and name contains '${safe}'` : ''}`;
  const u = new URL(API);
  u.search = new URLSearchParams({ q, orderBy: 'modifiedTime desc', pageSize: '30', fields: 'nextPageToken,files(id,name,size,mimeType,modifiedTime,thumbnailLink)', ...(pageToken ? { pageToken } : {}) });
  const r = await fetch(u, { headers: { Authorization: `Bearer ${tk}` } });
  if (r.status === 401) { token = null; throw new Error('Your Google Drive access expired. Close this and try again.'); }
  if (!r.ok) throw new Error(r.status === 403 ? 'Google blocked Drive access for this app. Make sure the Google Drive permission was allowed.' : `Google Drive error ${r.status}.`);
  return r.json();
}

// Opens the picker; resolves to [{ id, name, size, mime }] (empty if closed without adding).
export async function pickDriveVideos() {
  const tk = await getToken();
  const modal = $('driveModal'), list = $('driveList'), msg = $('driveMsg'), add = $('driveAdd'), more = $('driveMore'), query = $('driveQuery');
  const chosen = new Map();
  let nextToken = null, q = '';
  return new Promise((resolve) => {
    const finish = (docs) => {
      modal.hidden = true;
      document.removeEventListener('keydown', onKey);
      $('driveClose').onclick = $('driveAdd').onclick = $('driveMore').onclick = $('driveSearch').onsubmit = modal.onclick = null;
      resolve(docs);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish([]); };
    const refreshAdd = () => { add.disabled = chosen.size === 0; add.textContent = chosen.size ? `Add ${chosen.size} selected clip${chosen.size === 1 ? '' : 's'}` : 'Add selected clips'; };
    const load = async (append) => {
      msg.textContent = 'Loading your videos...';
      more.hidden = true;
      try {
        const d = await listVideos(tk, q, append ? nextToken : null);
        if (!append) list.replaceChildren();
        for (const f of d.files || []) {
          const row = document.createElement('label');
          row.className = 'drive-row';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = chosen.has(f.id);
          cb.addEventListener('change', () => { cb.checked ? chosen.set(f.id, { id: f.id, name: f.name, size: Number(f.size) || 0, mime: f.mimeType }) : chosen.delete(f.id); refreshAdd(); });
          const th = document.createElement('span'); th.className = 'drive-thumb'; th.setAttribute('aria-hidden', 'true');
          if (f.thumbnailLink) {
            const im = document.createElement('img');
            im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer';
            im.onerror = () => im.remove();
            im.src = f.thumbnailLink.replace(/=s\d+$/, '=s220');
            th.append(im);
          }
          const name = document.createElement('span'); name.className = 'drive-name'; name.textContent = f.name;
          const meta = document.createElement('small'); meta.className = 'muted';
          meta.textContent = [f.size ? fmtSize(Number(f.size)) : '', f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString() : ''].filter(Boolean).join(' · ');
          row.append(cb, th, name, meta);
          list.append(row);
        }
        nextToken = d.nextPageToken || null;
        more.hidden = !nextToken;
        msg.textContent = list.children.length ? '' : (q ? 'No videos match that search.' : 'No videos found in your Google Drive.');
      } catch (e) { msg.textContent = e.message || 'Could not load your Drive.'; }
    };
    $('driveClose').onclick = () => finish([]);
    modal.onclick = (e) => { if (e.target === modal) finish([]); };
    $('driveSearch').onsubmit = (e) => { e.preventDefault(); q = query.value.trim(); load(false); };
    more.onclick = () => load(true);
    add.onclick = () => finish([...chosen.values()]);
    document.addEventListener('keydown', onKey);
    query.value = ''; list.replaceChildren(); refreshAdd();
    modal.hidden = false; query.focus();
    load(false);
  });
}

// Downloads one picked file into a File object. onProgress(receivedBytes, totalBytes).
export async function downloadDriveFile(d, onProgress) {
  const tk = await getToken();
  const r = await fetch(`${API}/${encodeURIComponent(d.id)}?alt=media`, { headers: { Authorization: `Bearer ${tk}` } });
  if (!r.ok) throw new Error(`Google Drive error ${r.status}: could not download ${d.name}.`);
  const total = Number(r.headers.get('content-length')) || d.size || 0;
  const chunks = [];
  let got = 0;
  if (r.body?.getReader) {
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (onProgress) onProgress(got, total);
    }
  } else {
    chunks.push(new Uint8Array(await r.arrayBuffer()));
  }
  return new File(chunks, d.name, { type: d.mime || 'video/mp4' });
}
