import { GOOGLE_CLIENT_ID, GOOGLE_API_KEY } from './auth-config.js';

// "Upload from Google Drive": the user picks video files in Google's own file picker and the
// browser downloads just those files. The drive.file scope only ever gives this app access to
// files the user picks (or that the app created), never the rest of their Drive.
// The button stays hidden until GOOGLE_API_KEY is set in auth-config.js.
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const driveEnabled = !!(GOOGLE_API_KEY && GOOGLE_CLIENT_ID);

let token = null;
let until = 0;
let pickerLib = null;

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

function loadPicker() {
  if (pickerLib) return pickerLib;
  pickerLib = new Promise((resolve, reject) => {
    const ready = () => window.gapi.load('picker', () => resolve(window.google.picker));
    if (window.gapi) return ready();
    const s = document.createElement('script');
    s.src = 'https://apis.google.com/js/api.js';
    s.async = true;
    s.onload = ready;
    s.onerror = () => { pickerLib = null; reject(new Error('Could not load the Google Drive picker. Check your connection or ad blocker.')); };
    document.head.append(s);
  });
  return pickerLib;
}

// Opens Google's picker; resolves to [{ id, name, size, mime }] (empty if cancelled).
export async function pickDriveVideos() {
  const [tk, picker] = await Promise.all([getToken(), loadPicker()]);
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS_VIDEOS).setIncludeFolders(true);
    new picker.PickerBuilder()
      .addView(view)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(tk)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setAppId(GOOGLE_CLIENT_ID.split('-')[0])
      .setTitle('Choose video clips from Google Drive')
      .setCallback((d) => {
        if (d.action === picker.Action.PICKED) {
          resolve((d.docs || []).map((x) => ({ id: x.id, name: x.name, size: Number(x.sizeBytes) || 0, mime: x.mimeType || '' })));
        } else if (d.action === picker.Action.CANCEL) {
          resolve([]);
        }
      })
      .build()
      .setVisible(true);
  });
}

// Downloads one picked file into a File object. onProgress(receivedBytes, totalBytes).
export async function downloadDriveFile(d, onProgress) {
  const tk = await getToken();
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(d.id)}?alt=media`, { headers: { Authorization: `Bearer ${tk}` } });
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
    const buf = new Uint8Array(await r.arrayBuffer());
    chunks.push(buf);
  }
  return new File(chunks, d.name, { type: d.mime || 'video/mp4' });
}
