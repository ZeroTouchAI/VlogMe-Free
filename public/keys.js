// The person's own Gemini and ElevenLabs keys. Kept in this browser only, until they sign out.
// Sent only to Google and ElevenLabs. Never saved to Drive.
import { refused } from './drive.js';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/';
const ELEVEN = 'https://api.elevenlabs.io/';
export const NAMES = ['vm_gemini', 'vm_eleven', 'vm_model', 'vm_voice'];
const MODEL = 'gemini-3.1-flash-lite';
const get = (name) => { try { return localStorage.getItem(name) || ''; } catch { return ''; } };
export const geminiKey = () => get('vm_gemini');
export const elevenKey = () => get('vm_eleven');
export const model = () => get('vm_model') || MODEL;
export const defaultVoice = () => get('vm_voice');
export const ready = () => Boolean(window.demo || (geminiKey() && elevenKey()));

export function save(name, value) {
  try { value ? localStorage.setItem(name, value) : localStorage.removeItem(name); }
  catch { throw new Error("This browser doesn't let VlogMe keep your key. Allow site data for this page (or leave private mode) and try again."); }
}
export function forget() { try { for (const n of [...NAMES, 'vm_owner']) localStorage.removeItem(n); } catch { /* nothing could be stored */ } }
// Keys belong to the Google account that added them: someone else signing in on this device never gets to use them.
export function belongTo(account) {
  if (get('vm_owner') && get('vm_owner') !== account) forget();
  try { localStorage.setItem('vm_owner', account); } catch { /* nothing can be stored: no keys to protect */ }
}

const reach = (who) => (e) => { throw e instanceof TypeError ? new Error(`Couldn't reach ${who}. Check your connection or ad blocker and try again.`) : e; };

// Both checks are free. They throw what's wrong in plain words.
export async function checkGemini(key) {
  if (!key) throw new Error('Paste your Gemini key first.');
  const r = await fetch(GEMINI + 'models?pageSize=1000', { headers: { 'x-goog-api-key': key } }).catch(reach('Google Gemini'));
  if ([400, 401, 403].includes(r.status)) throw new Error('Google did not accept this Gemini key. Copy it again from Google AI Studio.');
  if (!r.ok) throw new Error(`Couldn't check the key (Gemini error ${r.status}). Try again in a moment.`);
  const names = ((await r.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => String(m.name).replace(/^models\//, ''));
  if (!names.length || names.includes(MODEL)) return MODEL;
  const newest = names.filter((n) => /^gemini-\d+(\.\d+)?-flash(-lite)?$/.test(n)).sort((a, b) => parseFloat(b.slice(7)) - parseFloat(a.slice(7)))[0];
  if (!newest) throw new Error('This key works, but it has no Gemini Flash model to use.');
  return newest;
}

export async function elevenError(r) {
  const e = await refused(r, 'ElevenLabs');
  if (/ID used as|key id/i.test(e.said)) e.message = "That's the key's ID, not the key. The key starts with sk_ and is only shown when you create it: create a new one.";
  else if (/missing.*permission|restrict/i.test(e.said)) e.message = `This ElevenLabs key is restricted: ${e.said}. Set Text to Speech to Access, Voices to Read and User to Access, or turn Restrict Key off.`;
  else if (r.status === 401) e.message = "ElevenLabs didn't accept this key. Copy it again (it starts with sk_).";
  return e;
}

// Returns the account's voices: [{id, name}].
export async function checkEleven(key) {
  if (!key) throw new Error('Paste your ElevenLabs key first.');
  const headers = { 'xi-api-key': key };
  const r = await fetch(ELEVEN + 'v2/voices?page_size=100&include_total_count=false', { headers }).catch(reach('ElevenLabs'));
  if (!r.ok) throw await elevenError(r);
  const voices = ((await r.json()).voices || []).map((v) => ({ id: v.voice_id, name: v.name, gender: v.labels?.gender }));
  if (!voices.length) throw new Error('Your ElevenLabs account has no voices yet. Add one under Voices in ElevenLabs, then try again.');
  return voices;
}

export async function credits() {
  if (!elevenKey()) throw new Error('Add your ElevenLabs key under Keys to see your voice credits.');
  const r = await fetch(ELEVEN + 'v1/user/subscription', { headers: { 'xi-api-key': elevenKey() } }).catch(reach('ElevenLabs'));
  if (!r.ok) throw await elevenError(r);
  const s = await r.json();
  return { used: s.character_count ?? 0, limit: s.character_limit ?? 0, resets: s.next_character_count_reset_unix ?? null, plan: s.tier ?? '' };
}

// One recording with its timings: {audio: base64 mp3, alignment}. Not tried again here: see engine.js.
export async function speak(text, voice) {
  const r = await fetch(`${ELEVEN}v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps`, {
    method: 'POST', headers: { 'xi-api-key': elevenKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
  });
  if (!r.ok) throw await elevenError(r);
  const data = await r.json();
  return { audio: data.audio_base64, alignment: data.alignment };
}

// Gemini's JSON, without the stray characters (even an extra brace) it sometimes adds after it.
export function parseAnswer(text) {
  for (let end = text.length; ;) {
    try { return JSON.parse(text.slice(0, end)); } catch (e) {
      end = end > 1 ? text.lastIndexOf('}', end - 2) + 1 : 0;
      if (!end || text.length - end > 200) throw e;
    }
  }
}

// One question to Gemini, answered in JSON.
export async function askGemini(prompt, media) {
  const r = await fetch(`${GEMINI}models/${encodeURIComponent(model())}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey() },
    body: JSON.stringify({ contents: [{ parts: [...(media ? [{ inline_data: media }] : []), { text: prompt }] }], generationConfig: { temperature: 0.9, responseMimeType: 'application/json' } }),
  });
  if (!r.ok) throw await refused(r, 'Gemini');
  const text = ((await r.json()).candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
  return parseAnswer(text);
}
