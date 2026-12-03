# VlogMe Free

A free, browser-based AI vlog maker. Upload clips, get a script written by Gemini, narrate it with ElevenLabs, and render an MP4 with captions (.srt) - all in your browser tab.

**There are no server secrets.** Users bring their own Gemini and ElevenLabs keys. Keys stay in the browser (session only unless the user ticks "remember"). The site is static files, so the host holds no accounts, no database and no keys.

## How it works

1. Each clip is converted to a tiny low-res silent preview with ffmpeg.wasm (in the browser).
2. Previews go straight from the browser to Gemini, which picks the best moments and writes a script.
3. The user edits the script, then ElevenLabs voices each segment (browser -> ElevenLabs).
4. ffmpeg.wasm cuts each moment to match its narration, joins everything, and optionally mixes in the user's own music.

## Deploy on Vercel

1. Import this repo in Vercel. No framework preset needed, and **no environment variables**.
2. `vercel.json` already sets the build command, output folder (`public`) and a strict Content-Security-Policy.
3. Deploy.

The build copies ffmpeg.wasm from `node_modules` into `public/vendor` so it is served from your own domain.

## Referrals and links

Everything money- or owner-related is in [`public/referrals.js`](public/referrals.js): the ElevenLabs affiliate link, extra referral slots, the footer owner link, and a "More projects" list. Set `enabled: true` on a new entry and it appears. An affiliate disclosure is shown on the page.

## Limits (by design)

- Video only (no photos yet). About 12 clips / 800 MB total, because browsers cap memory.
- Rendering happens on the user's device, so long or 4K projects are slow. 720p output.
- Phone clips that use HEVC may need converting to H.264 first.
- Music: no tracks are bundled. Users upload their own (Pixabay link provided).

## Status

v0.1. Written without a browser test run: expect to debug the first deploy (ffmpeg.wasm loading, API CORS). See the console if a step fails.

## Sign-in

Google Sign-In only, with no database. The site uses Google's browser sign-in (`public/auth.js`) and saves each user's settings (style, format, tone, length, voice, model) to a hidden app-only folder in **their own** Google Drive (`drive.appdata` scope). API keys are never synced and are cleared from the browser on sign-out.

### Upload from Google Drive

The "My Google Drive" button in the upload step uses the user's Google sign-in only, with no API key. It asks for the read-only `drive.readonly` scope the first time it is clicked, lists the user's videos in an in-app picker, and downloads just the clips they tick into the browser. Because `drive.readonly` is a Google "restricted" scope, public use needs Google's OAuth verification for that scope (until then Google shows an "unverified app" screen and caps test users at 100). Add the scope under Data Access on the OAuth consent screen.

### Photos

Photos (JPG, PNG, WebP) can be added alongside videos from the device, from Google Drive (the Drive picker has Videos and Photos tabs) and from Google Photos. Gemini describes each photo, and in the video each photo becomes a scene with a slow zoom under its narration. HEIC photos are not supported (export as JPG).

Google Photos uses Google's Photos Picker API with the user's sign-in only, no API key. In Google Cloud, enable the **Photos Picker API** for the project and add the `photospicker.mediaitems.readonly` scope under Data Access on the OAuth consent screen. Google does not always allow browsers to read picked photos directly; if so the app tells the user to save the photos to their device and add them from there.

### Keys

Gemini and ElevenLabs each have their own card, their own "Remember on this device" box and a "Save & verify" button. Gemini is checked against Google (and the chosen model is checked too; if Google has retired it, the newest Flash model is picked automatically). ElevenLabs is checked by loading the account's voices, so a restricted key needs **Text to Speech: Access** and **Voices: Read**. Once a key checks out, its box collapses to a "connected" row.

The Google OAuth **Client ID** in `public/auth-config.js` is public by design. There is no client secret in this app. The login is a UI gate: processing runs in the user's browser with their own keys, so there is nothing of ours behind it.
