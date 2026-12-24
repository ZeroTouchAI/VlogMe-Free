# Porting log

Changes ported from the private VlogMe repo. Newest first.

- 2026-12-24 (1.1.13): Coming back from Google Photos without picking anything no longer shows the loading bar; it says no clips were picked (private 1.19.11).

- 2026-12-24 (1.1.12): Google Photos opens as a small window over VlogMe instead of a full tab, closes itself after Done or Cancel, and the Open Google Photos button opens the same window (private 1.19.10).

- 2026-12-23 (1.1.11): Coming back from Google Photos shows a loading bar until the clips are in (private 1.19.9).

- 2026-12-23 (1.1.10): Google Photos shows a window with an Open Google Photos button and Cancel while it waits, so a blocked tab no longer leaves the button spinning (private 1.19.8).

- 2026-12-23 (1.1.9): Only here: when the hour's Google sign-in has run out, the Google Photos button asks to reconnect first instead of opening a tab that stays blank (the private version renews its own sign-in).

- 2026-12-23 (1.1.8): The menu has a third section, Settings (Keys, Help & Support, Sign Out), under Quick Access (private 1.19.7).

- 2026-12-23 (1.1.7): Clips are reordered by dragging three dots (or the arrows); the number is no longer a box to type in (private 1.19.6).

- 2026-12-23 (1.1.6): The voice picked under Keys shows in Video Settings, and the Voice menu lists the ElevenLabs account's voices (private 1.19.5). ElevenLabs step is now just: Restrict Key off.

- 2026-12-23 (1.1.5): ElevenLabs key steps match its current screen (private 1.19.4).

- 2026-12-23 (1.1.4): Fixed in both (private 1.19.3): handlers written as `(e) => test && act()` returned false, which cancelled all typing and pasting in the key boxes and the Rename box, links on video cards, and Tab on the upload area.

- 2026-12-23 (1.1.3): Only here: keys can be added in sample mode too (checked for real, kept for the sign-in that follows).

- 2026-12-23 (1.1.2): The key boxes are plain text boxes, so dictation and clipboard tools can fill them (private 1.19.2).

- 2026-12-23 (1.1.1): The Keys pop-up has a button straight to each service's API key page (private 1.19.1).

- 2026-12-23 (1.1.0): Made in both versions at once (private 1.19.0). Quick Access always lists Google Drive, Google Photos, YouTube, Google Gemini and ElevenLabs, each Connected or Disconnected with a Connect button, on phones too; the Keys pop-up gets Disconnect. The private version now has the Keys button as well. Only here: "Remember my keys" is gone, keys stay in this browser until sign-out and are dropped if another Google account signs in.

- 2026-12-23 (1.0.0): The full dashboard and engine of VlogMe 1.18.3, everything it can do. `web/index.html` and `web/app.js` were ported nearly line for line, `src/create_vlog.py` became `engine.js`, `writer.js`, `timeline.js` and `render.js`. On purpose different: Google sign-in instead of a password, the Keys pop-up, notifications instead of emails, no bundled music, a YouTube refusal doesn't fail the video, a paid voiceover is saved at once so a retry never charges, chapters and the chosen clip order survive (the private version loses both).

- 2026-11-10: Initial browser-based rewrite (new codebase, not a copy).
- 2026-11-11: Ported the VlogMe dashboard design (CSS, icons, hero banner, 18 style tiles and guidance). Browser engine unchanged.
- 2026-11-12: Google Sign-In (no database), login page ported from VlogMe's design, settings synced to the user's own Drive.
