import { GOOGLE_CLIENT_ID } from './auth-config.js';

// Access tokens for extra Google permissions (Drive, Photos), asked for only when the user clicks the
// matching button. Tokens live in memory only, one per scope.
const cache = new Map();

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

export function forgetToken(scope) { cache.delete(scope); }

export async function tokenFor(scope, what) {
  const hit = cache.get(scope);
  if (hit && Date.now() < hit.until) return hit.token;
  await waitForGoogle();
  const want = scope.split('/').pop();
  return new Promise((resolve, reject) => {
    window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope,
      callback: (r) => {
        if (!r.access_token) return reject(new Error(r.error_description || r.error || `${what} access was not granted.`));
        if (r.scope && !r.scope.includes(want)) return reject(new Error(`${what} access was not granted. Tick the box on the Google screen and try again.`));
        cache.set(scope, { token: r.access_token, until: Date.now() + ((Number(r.expires_in) || 3600) - 60) * 1000 });
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new Error(
        e?.type === 'popup_closed' ? `${what} access was cancelled.`
          : e?.type === 'popup_failed_to_open' ? 'Your browser blocked the Google popup. Allow popups for this site and try again.'
          : `${what} access failed.`)),
    }).requestAccessToken({ prompt: '' });
  });
}
