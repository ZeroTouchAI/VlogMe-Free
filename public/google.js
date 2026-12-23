// Google sign-in for the whole app. One Google window signs the user in and connects Drive, Photos and YouTube.
// There is no server behind it: the access token lives in this browser tab only (sessionStorage, gone when the tab
// closes, or after an hour when Google ends it) and only ever goes to Google (and through /api/photo, see engine.js).
import { GOOGLE_CLIENT_ID } from './auth-config.js';

const S = 'https://www.googleapis.com/auth/';
// drive.file: change only what VlogMe itself made. drive.readonly: read the clips the user picks.
export const SCOPES = { drive: [S + 'drive.file', S + 'drive.readonly'], photos: [S + 'photospicker.mediaitems.readonly'], youtube: [S + 'youtube.upload'] };
const ALL = ['openid', 'email', 'profile', ...Object.values(SCOPES).flat()].join(' ');
const KEY = 'vm_google';

const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } };
let login = read(); // {token, exp, scope, user: {sub, name, email, picture}}
export const user = () => login?.user || null;
export const minutesLeft = () => (login ? (login.exp - Date.now()) / 60000 : 0);
export const connected = (service) => Boolean(login) && SCOPES[service].every((s) => login.scope.split(' ').includes(s));
export const signedIn = () => Boolean(login) && minutesLeft() > 1;

const ready = () => new Promise((resolve, reject) => {
  const began = Date.now();
  (function look() {
    if (window.google?.accounts?.oauth2) return resolve();
    if (Date.now() - began > 10000) return reject(new Error('Google sign-in could not load. Check your connection or ad blocker and try again.'));
    setTimeout(look, 100);
  })();
});

// Opens Google's window. Must be called from a click, or browsers block it.
async function askGoogle(prompt) {
  await ready();
  return new Promise((resolve, reject) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID, scope: ALL, login_hint: login?.user?.email,
      callback: (r) => (r.access_token ? resolve(r) : reject(new Error(r.error_description || 'Google did not sign you in.'))),
      error_callback: (e) => reject(new Error({ popup_closed: 'The Google window was closed before it finished.',
        popup_failed_to_open: 'Your browser blocked the Google window. Allow pop-ups for this site and try again.' }[e?.type] || 'Google sign-in failed. Try again.')),
    }).requestAccessToken({ prompt });
  });
}

// again: show Google's permission page once more (to connect something that was left unticked).
export async function signIn({ again = false } = {}) {
  const r = await askGoogle(again ? 'consent' : '');
  const me = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + r.access_token } });
  if (!me.ok) throw new Error('Google did not share your profile. Try again.');
  const p = await me.json();
  if (login?.user && login.user.sub !== p.sub) throw new Error(`Please pick the account you're signed in with (${login.user.email}), or sign out first.`);
  const next = { token: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000, scope: r.scope || '', user: { sub: p.sub, name: p.name || '', email: p.email || '', picture: p.picture || '' } };
  if (![...SCOPES.drive, ...SCOPES.photos].every((s) => next.scope.split(' ').includes(s))) {
    throw new Error('VlogMe needs Google Drive and Google Photos to work. Press the button again and leave every box ticked on Google\'s page.');
  }
  login = next;
  try { sessionStorage.setItem(KEY, JSON.stringify(login)); } catch { /* private mode: signed in until the page reloads */ }
}

let waiting = null;
let reconnect = () => Promise.reject(new Error('Please sign in again.'));
export const onExpired = (fn) => { reconnect = fn; }; // shows the "Reconnect Google" pop-up and resolves once signed in again

export async function token() {
  if (window.demo) return 'demo';
  if (!signedIn()) await (waiting ??= reconnect().finally(() => { waiting = null; }));
  return login.token;
}
export const expire = () => { if (login) login.exp = 0; };
export function signOut() { login = null; try { sessionStorage.removeItem(KEY); } catch { /* nothing stored */ } }
