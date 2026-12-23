# VlogMe-Free - working rules

Public, browser-only sibling of the private VlogMe project. Never commit secrets, personal data, `.env` files, handoff notes, or anything under the private repo's never-copy list.

## Port rule

Whenever the private VlogMe repo changes, port anything non-sensitive and relevant to this repo in the same session (styles, prompts, wording, features that work in the browser). Note each port in `PORTING.md`. The owner wants the two to look and work the same: the only differences allowed are listed in `PORTING.md` (1.0.0). Skip only what needs server-side secrets, Gmail or GitHub Actions.

## Architecture

Static site in `public/` plus one pass-through function (`api/photo.mjs`); see the table in `README.md`. All calls (Google, Gemini, ElevenLabs) go from the user's browser with the user's own sign-in and keys. No database. Keep the CSP in `vercel.json` in sync if a new host is added; it allows no inline styles or scripts. All affiliate and owner links live in `public/referrals.js`. Bump the version in `app.js`, `makers.js` and `package.json` together. Pushing `main` publishes the site.
