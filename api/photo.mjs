// Google Photos doesn't let a web page download a picked photo or video itself, so it passes through here on its way
// to the user's browser. Nothing is stored or logged. It only fetches from Google's own photo addresses, and only
// with the access the user's browser sends along.
export const config = { runtime: 'edge' };

const allowed = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.endsWith('.googleusercontent.com') && !u.port && !u.username; } catch { return false; } };

export default async function photo(req) {
  const site = req.headers.get('sec-fetch-site');
  const auth = req.headers.get('authorization') || '';
  let url = req.headers.get('x-photo-url') || ''; // in a header, so the address never lands in a web log
  if (req.method !== 'GET' || (site && site !== 'same-origin') || !/^Bearer [\w.~+/=-]{20,4000}$/.test(auth) || !allowed(url)) return new Response('Not allowed', { status: 403 });
  let res;
  for (let hop = 0; hop < 4; hop++) {
    res = await fetch(url, { headers: { authorization: auth }, redirect: 'manual' });
    if (res.status < 300 || res.status > 399) break;
    url = new URL(res.headers.get('location') || '', url).href;
    if (!allowed(url)) return new Response('Not allowed', { status: 502 });
  }
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !/^(image|video)\//.test(type)) return new Response('Google Photos did not hand over the file', { status: res.ok ? 502 : res.status });
  const headers = { 'content-type': type, 'cache-control': 'no-store', 'content-disposition': 'attachment' };
  if (res.headers.get('content-length')) headers['content-length'] = res.headers.get('content-length');
  return new Response(res.body, { headers });
}
