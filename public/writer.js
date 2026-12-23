// What the AI is asked: picking moments, writing the script, titles, rewrites. The wording is the private VlogMe
// engine's own (write_script() and friends): keep the two in step (see PORTING.md).
import { BASE_VOICE, STYLES, TONES } from './styles-data.js';
import { askGemini } from './keys.js';

const WORDS_PER_SECOND = 2.4;
const wait = (seconds) => new Promise((r) => setTimeout(r, seconds * 1000));

// Asks Gemini, riding out its busy spells and free-tier limits: 20, 40, 60, 80, 100 seconds, five minutes in all.
export async function gemini(prompt, media, log = () => {}, tries = 6) {
  for (let n = 1; ; n++) {
    try { return await askGemini(prompt, media); } catch (e) {
      const passing = !e.status || e.status === 429 || e.status >= 500; // a wrong key or a refused request won't fix itself
      log(`Gemini call failed (attempt ${n}/${tries}): ${e.status || ''} ${e.said || e.message}`);
      if (!passing || n >= tries) throw Object.assign(e, { service: 'Gemini' });
      log(`Retrying in ${20 * n}s...`);
      await wait(20 * n);
    }
  }
}

export function momentsPrompt(wanted, keepVoice, where, longest = 20) {
  return `This is one clip from a personal vlog. Pick its best moments for the final edit.
${where}
Return JSON: {"moments": [{"start": seconds, "end": seconds, "score": 1 to 10 (how good it is for the edit), "description": "what is seen and heard, 1-2 specific sentences"${keepVoice ? ', "speech": true or false, "said": "their words"' : ''}}]}

Rules:
- Up to ${wanted} moments, in order, not overlapping, each 4 to ${longest} seconds long.
- Skip shaky, blurry, dark or boring stretches. If the whole clip is unusable return an empty list.
- Mention readable signs, landmarks, food, people's actions, and anything said on camera.${keepVoice ? `
- "speech" is true only when a person in the clip is clearly talking, to the camera or to someone
  with them, in words worth hearing, for most of the moment. Start and end such a moment on whole
  sentences. Background chatter, shouting over music, singing along and music are not speech.
- "said" is what they say, word for word, in the language they say it ("" when speech is false).` : ''}`;
}

export const PHOTO_PROMPT = `This is one photo from a personal vlog. It is shown for a few seconds in the final edit.

Return JSON: {"description": "what is seen, 1-2 specific sentences"}

Mention readable signs, landmarks, food and people's actions.`;

const WHOLE_NOTE = `
The clips play in full, start to finish: only these moments are narrated, and between them the
footage plays with its own sound. Keep each narration within its word budget so it never talks
over the next moment, and don't describe footage between moments.
`;

function lengthNote(moments, minutes) {
  const have = moments.reduce((a, m) => a + m.end - m.start, 0) / 60;
  if (have <= minutes * 1.05) {
    return `\nLENGTH: the creator wants about ${minutes} minutes, and these moments add up to about ${have.toFixed(0)}. Use them all (drop only unusable ones), each at its full word budget.\n`;
  }
  return `\nLENGTH: the finished video must run about ${minutes} minutes. Each moment plays for about its listed length, so choose moments whose lengths add up to about ${minutes} minutes (they add up to ${have.toFixed(0)} in all): drop the weakest, keep the order, and use each kept one's full word budget.\n`;
}

const list = (x) => (Array.isArray(x) ? x.map((s) => String(s).trim()).filter(Boolean) : []);

export async function writeScript(moments, { style, notes, tone, whole, minutes, keep }, log) {
  const length = (m) => (m.end - m.start).toFixed(0);
  const listing = moments.map((m, i) => (keep.has(m.clip) ? 'MUST USE ' : '') + (m.speech
    ? `${i}. [CREATOR SPEAKS, ${length(m)}s] They say: "${m.said}" (${m.description})`
    : `${i}. [${length(m)}s, about ${Math.round((m.end - m.start) * WORDS_PER_SECOND)} words] ${m.description}`)).join('\n');
  const result = await gemini(`You are writing the voiceover for a vlog made from the creator's own footage.

STYLE: ${STYLES[style]}
HOW TO TELL IT: ${TONES[tone] || TONES.personal}
${BASE_VOICE}
CREATOR'S NOTES (facts and feelings to work in, may be empty):
${notes || '(none)'}

MOMENTS, in the order they play:
${listing}

Write the narration one moment at a time. Each moment's narration plays over that
footage, so it must fit what is on screen and stay close to its word budget. Use the
moments in order. You may drop weak or repetitive moments, but keep at least one moment
from every clip and photo: the creator chose each one and put them in this order. Never drop a
moment marked MUST USE: the creator marked that clip or photo as a priority. The first narration is the
hook. The last one wraps up and asks viewers to subscribe.
${whole ? WHOLE_NOTE : ''}${minutes && !whole ? lengthNote(moments, minutes) : ''}
Pop-up words: give a "popup" to roughly one narrated part in three: a place name, a dish,
or a big moment, one to three words copied exactly from that part's narration ("Bogotá",
"first bite", "we made it"). Leave it "" everywhere else.

Chapters: give a "chapter" name (2 to 4 words, "Arriving in Bogotá") to each part that starts a
new section of the video: the first part always, 3 to 8 in all. Leave it "" everywhere else.

Also pick two pop-up colours that suit this footage's place and mood (warm sunset tones, a
city's flag, fresh greens, clean white...): "accent", a bold colour the word is shown in over the
footage, or that fills the whole screen behind the word; and "ink", the word's colour on top of
the accent, with strong contrast to it.

A moment marked CREATOR SPEAKS is different: the viewer hears the creator's own words
there, not the voiceover. Include it with "narration": "" and never narrate over it.
The narration before it can lead into what they are about to say, and the narration
after it can react, but must not repeat it.

Return JSON:
{
  "title": "YouTube title, under 70 characters",
  "description": "YouTube description (only what is really in these moments: never invent places, food or activities), 120 to 220 words, written for YouTube: a first line that hooks (it shows before 'more'), then two or three short paragraphs on what viewers will see and feel, naming the places, food or things in it (people search for those), then a line asking viewers to like, comment with a question for them, and subscribe. No hashtags and no chapter list (both are added separately). Short lines, a few emoji at most.",
  "hashtags": ["8 to 12 tags, no # sign"],
  "thumbnail_moment": index of the most eye-catching moment,
  "thumbnail_text_ideas": ["3 thumbnail texts, 2-4 words each, in the voice of this video, that make someone scrolling past stop and click: curiosity, surprise, a bold claim or a number ('I GOT SCAMMED?', '$5 VS $500 MEAL', 'NEVER AGAIN'). Not just the place name."],
  "playlist_title": "a YouTube playlist name this video belongs in, 3 to 7 words, worded the way people search (place + what it is + year or a hook, like 'Thailand Travel Vlogs 2026' or 'Street Food Around the World'), not this video's title",
  "thumbnail_prompts": ["3 complete prompts the creator can paste into an AI image tool (like ChatGPT) to make this video's YouTube thumbnail, each a different idea. Each one says: a 16:9 YouTube thumbnail (1280x720); the scene, built from what is really in this footage (the place, the food, the moment); the person's face and expression (big, readable emotion), noting that if the creator attaches a photo of themselves it should use that person's face; the big text to put on it, quoted exactly, 2-4 words, and where it goes; bold high-contrast colours and lighting; uncluttered, readable on a phone. 60 to 110 words each, ready to paste as it is, and each including this sentence word for word: 'If I attach a photo of myself, use my face for the person.'"],
  "popup_colors": {"accent": "#RRGGBB", "ink": "#RRGGBB"},
  "segments": [{"moment": index, "narration": "spoken text", "popup": "a word or name from this narration to show big on screen, or \\"\\"", "chapter": "a chapter name, or \\"\\""}]
}`, null, log);

  const segments = [];
  for (const s of result.segments || []) {
    const m = Number.isInteger(s.moment) && moments[s.moment];
    if (!m) continue;
    const narration = String(s.narration || '').trim(), chapter = String(s.chapter || '').trim();
    if (m.speech) { // the clip plays at full volume for this long and the narration waits
      segments.push({ clip: m.clip, start: m.start, narration: '', own: true, duration: Math.round((m.end - m.start) * 100) / 100, said: m.said, chapter });
    } else if (narration) {
      const popup = String(s.popup || '').trim(); // kept only if it really is in the narration, so it can be timed to the voice
      segments.push({ clip: m.clip, start: m.start, narration, popup: popup && narration.toLowerCase().includes(popup.toLowerCase()) ? popup : '', chapter });
    }
  }
  if (!segments.length) throw new Error("Google's AI sent back a script with no usable parts. Try again.");
  const thumb = moments[result.thumbnail_moment] || moments[0];
  return {
    title: String(result.title || 'My Vlog'), description: String(result.description || ''), hashtags: list(result.hashtags),
    thumbnail_text_ideas: list(result.thumbnail_text_ideas), thumbnail_prompts: list(result.thumbnail_prompts).slice(0, 3), playlist_title: String(result.playlist_title || '').trim(),
    popup_colors: result.popup_colors && typeof result.popup_colors === 'object' ? result.popup_colors : {},
    thumbnail: { clip: thumb.clip, time: (thumb.start + thumb.end) / 2 }, segments,
  };
}

// A title of its own for each Short. A Short is never held up by its title: plain ones if Gemini can't help.
export async function shortTitles(title, texts, log) {
  const plain = texts.map((_, i) => `${title} (Short ${i + 1})`);
  if (!texts.length) return plain;
  try {
    const result = await gemini(`These are short vertical videos (YouTube Shorts) cut from one longer vlog called "${title}".
Here is what is said in each:

${texts.map((t, i) => `${i + 1}. ${t}`).join('\n')}

Give each its own title: under 60 characters, specific to what happens in that Short, no hashtags,
no quotes, and different from the vlog's title and from each other.

Return JSON: {"titles": ["one title per Short, in the same order"]}`, null, log, 2);
    return plain.map((p, i) => String(result.titles?.[i] || '').trim().slice(0, 80) || p);
  } catch (e) {
    log(`Warning: couldn't get titles for the Shorts, using plain ones: ${e.message}`);
    return plain;
  }
}

const now = async (prompt) => { // for something the person is waiting for on screen
  try { return await askGemini(prompt); } catch (e) {
    throw [429, 503].includes(e.status) ? new Error("Google's AI is busy right now. Try again in a minute.") : e.status ? e : new Error("Google's AI didn't send back a usable answer. Try again.");
  }
};

export async function rewrite({ text, before = '', after = '', wish = '', tone = 'personal' }) {
  const how = { informative: 'informative, with interesting facts ("Did you know…")', mix: 'mostly personal, with a fact now and then' }[tone] || 'personal, first person, like talking to a friend';
  const out = await now(`You are editing one part of a vlog voiceover. It is spoken over a clip, so keep it about the same length (${text.split(/\s+/).filter(Boolean).length} words).
Tone: ${how}.
The part before it: "${before}"
The part to rewrite: "${text}"
The part after it: "${after}"
${wish ? `What the creator wants changed: ${wish}` : 'Give it a fresh, better take.'}
Keep it flowing with the parts around it and don't repeat them. Return JSON: {"narration": "the new text"}`);
  const narration = String(out.narration || '').trim();
  if (!narration) throw new Error("Google's AI didn't send back a new version. Try again.");
  return { narration };
}

export async function newMeta({ title = '', style = '', script = '' }) {
  if (!script.trim()) throw new Error("That video's script can't be used.");
  const out = await now(`This is the script of a finished ${style || 'personal'} vlog called "${title}" (the creator's narration, and their own words where they speak on camera):

${script}

Write, for YouTube:
- "description": 120 to 220 words. A first line that hooks (it shows before "more"), then two or three short paragraphs on what viewers will see and feel, naming the places, food or things in it (people search for those), then a line asking viewers to like, comment with a question for them, and subscribe. No hashtags and no chapter list. Short lines, a few emoji at most.
- "playlist_title": a YouTube playlist name this video belongs in, 3 to 7 words, worded the way people search (place + what it is + year or a hook, like "Thailand Travel Vlogs 2026" or "Street Food Around the World"), not this video's title.
- "thumbnail_text_ideas": 3 thumbnail texts, 2-4 words each, in the voice of this video, that make someone scrolling past stop and click: curiosity, surprise, a bold claim or a number ("I GOT SCAMMED?", "$5 VS $500 MEAL", "NEVER AGAIN"). Not just the place name.
- "thumbnail_prompts": 3 complete prompts the creator can paste into an AI image tool (like ChatGPT) to make this video's YouTube thumbnail, each a different idea and each using one of the texts above. Each says: a 16:9 YouTube thumbnail (1280x720); the scene, built from what really happens in this video; the person's face and expression (big, readable emotion), noting that if the creator attaches a photo of themselves it should use that person's face; the big text, quoted exactly, and where it goes; bold high-contrast colours and lighting; uncluttered, readable on a phone. 60 to 110 words each, ready to paste as it is.

Only use what is really in the script: never invent places, food, activities or moments that aren't there. Each thumbnail prompt must include this sentence word for word: "If I attach a photo of myself, use my face for the person."

Return JSON: {"description": "...", "playlist_title": "...", "thumbnail_text_ideas": ["", "", ""], "thumbnail_prompts": ["", "", ""]}`);
  const meta = { description: String(out.description || '').trim(), playlist_title: String(out.playlist_title || '').trim(), thumbnail_text_ideas: list(out.thumbnail_text_ideas).slice(0, 3), thumbnail_prompts: list(out.thumbnail_prompts).slice(0, 3) };
  if (!meta.description || !meta.thumbnail_prompts.length) throw new Error("Google's AI didn't send back a full set. Try again.");
  return meta;
}
