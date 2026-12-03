import { tokenFor, forgetToken } from './gtoken.js';

// "My Google Drive": uses the user's Google sign-in only (no API key). The first click asks Google for
// read-only Drive access, then a small in-app list shows their videos or photos. Only the items they tick
// are downloaded, straight into the browser. Nothing is changed in their Drive and nothing is sent elsewhere.
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3/files';
const $ = (id) => document.getElementById(id);
const getToken = () => tokenFor(SCOPE, 'Google Drive');
const KIND_Q = {
  video: "mimeType contains 'video/'",
  photo: "(mimeType = 'image/jpeg' or mimeType = 'image/png' or mimeType = 'image/webp')",
};

const fmtSize = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

async function listFiles(tk, kind, query, pageToken) {
  const safe = query.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `${KIND_Q[kind]} and trashed = false${safe ? ` and name contains '${safe}'` : ''}`;
  const u = new URL(API);
  u.search = new URLSearchParams({ q, orderBy: 'modifiedTime desc', pageSize: '30', fields: 'nextPageToken,files(id,name,size,mimeType,modifiedTime,thumbnailLink)', ...(pageToken ? { pageToken } : {}) });
  const r = await fetch(u, { headers: { Authorization: `Bearer ${tk}` } });
  if (r.status === 401) { forgetToken(SCOPE); throw new Error('Your Google Drive access expired. Close this and try again.'); }
  if (!r.ok) throw new Error(r.status === 403 ? 'Google blocked Drive access for this app. Make sure the Google Drive permission was allowed.' : `Google Drive error ${r.status}.`);
  return r.json();
}

// Opens the picker; resolves to [{ id, name, size, mime, kind }] (empty if closed without adding).
export async function pickDriveMedia() {
  const tk = await getToken();
  const modal = $('driveModal'), list = $('driveList'), msg = $('driveMsg'), add = $('driveAdd'), more = $('driveMore'), query = $('driveQuery');
  const tabs = { video: $('driveTabVideo'), photo: $('driveTabPhoto') };
  const chosen = new Map();
  let kind = 'video', nextToken = null, q = '', gen = 0;
  return new Promise((resolve) => {
    const finish = (docs) => {
      modal.hidden = true;
      document.removeEventListener('keydown', onKey);
      $('driveClose').onclick = $('driveAdd').onclick = $('driveMore').onclick = $('driveSearch').onsubmit = modal.onclick = null;
      tabs.video.onclick = tabs.photo.onclick = null;
      resolve(docs);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish([]); };
    const refreshAdd = () => { add.disabled = chosen.size === 0; add.textContent = chosen.size ? `Add ${chosen.size} selected item${chosen.size === 1 ? '' : 's'}` : 'Add selected items'; };
    const load = async (append) => {
      const mine = ++gen;
      msg.textContent = 'Loading your ' + (kind === 'video' ? 'videos' : 'photos') + '...';
      more.hidden = true;
      try {
        const d = await listFiles(tk, kind, q, append ? nextToken : null);
        if (mine !== gen) return;
        if (!append) list.replaceChildren();
        for (const f of d.files || []) {
          const row = document.createElement('label');
          row.className = 'drive-row';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = chosen.has(f.id);
          cb.addEventListener('change', () => { cb.checked ? chosen.set(f.id, { id: f.id, name: f.name, size: Number(f.size) || 0, mime: f.mimeType, kind }) : chosen.delete(f.id); refreshAdd(); });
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
        msg.textContent = list.children.length ? '' : (q ? `No ${kind === 'video' ? 'videos' : 'photos'} match that search.` : `No ${kind === 'video' ? 'videos' : 'photos'} found in your Google Drive.`);
      } catch (e) { if (mine === gen) msg.textContent = e.message || 'Could not load your Drive.'; }
    };
    const setKind = (k) => {
      kind = k; q = ''; query.value = '';
      for (const [key, b] of Object.entries(tabs)) { b.setAttribute('aria-selected', String(key === k)); b.classList.toggle('on', key === k); }
      query.placeholder = k === 'video' ? 'Search your videos by name' : 'Search your photos by name';
      list.replaceChildren();
      load(false);
    };
    $('driveClose').onclick = () => finish([]);
    modal.onclick = (e) => { if (e.target === modal) finish([]); };
    tabs.video.onclick = () => kind !== 'video' && setKind('video');
    tabs.photo.onclick = () => kind !== 'photo' && setKind('photo');
    $('driveSearch').onsubmit = (e) => { e.preventDefault(); q = query.value.trim(); load(false); };
    more.onclick = () => load(true);
    add.onclick = () => finish([...chosen.values()]);
    document.addEventListener('keydown', onKey);
    refreshAdd();
    modal.hidden = false; query.focus();
    setKind('video');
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
  return new File(chunks, d.name, { type: d.mime || (d.kind === 'photo' ? 'image/jpeg' : 'video/mp4') });
}
