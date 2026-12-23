# VlogMe Free

A free AI vlog maker that runs in your browser. Add clips and photos, get a script, approve it, and get a finished video with voiceover, captions, music, Shorts and an Instagram version. It has the same dashboard and features as the private VlogMe.

**No accounts, no database, no server secrets.** People sign in with Google, everything is kept in their own Google Drive (`VlogMe Free/`), and they use their own Gemini and ElevenLabs keys, added in the **Keys** pop-up.

## How it works

| File | What it does |
|---|---|
| `public/index.html`, `styles.css`, `app.js` | The dashboard: the private VlogMe's own page |
| `public/google.js` | Google sign-in: Drive, Photos and YouTube in one window |
| `public/keys.js` | The person's Gemini and ElevenLabs keys, and the calls that use them |
| `public/drive.js` | Drive, YouTube uploads, Google Photos |
| `public/engine.js` | Makes a video, start to finish, in the browser tab |
| `public/writer.js` | What the AI is asked |
| `public/timeline.js`, `render.js` | Timing, and building the video (mediabunny/WebCodecs, ffmpeg.wasm for odd clips) |
| `public/demo.js` | Sample data: open the site with `?demo` |
| `api/photo.mjs` | Passes picked Google Photos items to the browser, which may not download them itself. Stores nothing |

Videos are made in the browser, so the tab must stay open until they finish. If it closes, Try again carries on from what was already saved; a voiceover is never paid for twice.

## Google Cloud setup

In the project that owns the Client ID in `public/auth-config.js`:

1. Enable the **Google Drive API**, **Google Photos Picker API** and **YouTube Data API v3**.
2. Under Google Auth Platform > Data Access, add the scopes `drive.file`, `drive.readonly`, `photospicker.mediaitems.readonly` and `youtube.upload`.
3. Submit the app for verification. `drive.readonly` is a restricted scope; until Google approves it, people see an "unverified app" warning and the number of users is capped.

The Client ID is public by design. There is no client secret.

## Deploy on Vercel

Import the repo. No framework preset and no environment variables: `vercel.json` sets the build, the output folder and a strict Content-Security-Policy. Add any new outside host there.

## Run and check

```
npm install
npm run dev    # http://localhost:8794 with the same security headers as Vercel
npm test
```

## Links

All affiliate and owner links are in `public/referrals.js`. The footer list comes live from [More-from-the-makers](https://github.com/ZeroTouchAI/More-from-the-makers).

## Good to know

- Needs a recent desktop Chrome or Edge for best results.
- No music comes with it (tracks can't be redistributed): people add their own in My Music.
- YouTube limits how many uploads one app may do a day. If it refuses, the video is still in Google Drive.
