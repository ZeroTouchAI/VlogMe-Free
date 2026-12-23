// Sample data, so the dashboard can be looked at without signing in: open the site with ?demo.
// It replaces fetch with a pretend Google Drive and a pretend engine, all in memory:
// nothing is saved, uploaded or sent anywhere.

export function enableDemo() {
  window.demo = true;
  const FOLDER = "application/vnd.google-apps.folder";
  const folder = (id, name, parent) => ({ id, name, mimeType: FOLDER, parents: [parent] });
  const clip = (id, name, parent) => ({ id, name, mimeType: "video/quicktime", parents: [parent] });
  let next = 100;

  const db = [
    folder("R", "VlogMe", "root"), folder("I", "Inbox", "R"), folder("Fi", "Finished", "R"), folder("P", "Processed", "R"), folder("Mu", "Music", "R"),
    { id: "m1", name: "Sunset Drive.mp3", mimeType: "audio/mpeg", parents: ["Mu"], appProperties: { mood: "calm" } },
    { id: "m2", name: "Our Wedding Song.mp3", mimeType: "audio/mpeg", parents: ["Mu"] },

    folder("p1", "Lisbon, day 2", "I"),
    ...["IMG_4101.MOV", "IMG_4102.MOV", "IMG_4107.MOV", "IMG_4110.MOV", "IMG_4113.MOV"].map((n, i) => clip("c1" + i, n, "p1")),
    { id: "s1", name: "script.json", mimeType: "application/json", parents: ["p1"], content: {
      title: "We Got Lost in Lisbon (Best Mistake of the Trip)",
      description: "Day two in Lisbon. A wrong turn in Alfama, a tram we almost missed, and the best custard tart of my life.",
      hashtags: ["lisbon", "portugal", "travelvlog"], thumbnail_text_ideas: ["WE GOT LOST", "LISBON, DAY 2"],
      thumbnail: { clip: "IMG_4107.MOV", time: 6 },
      segments: [
        { clip: "IMG_4101.MOV", start: 2, narration: "This is the exact moment I realised we had no idea where we were. And honestly, it was the best thing that happened all day." },
        { clip: "IMG_4102.MOV", start: 0, narration: "Alfama is all stairs. Every street looks like the last one, and every one of them goes up." },
        { clip: "IMG_4107.MOV", start: 12, narration: "", own: true, duration: 6, said: "Okay, I think it's this way. No, wait. Definitely this way." },
        { clip: "IMG_4107.MOV", start: 4, narration: "Then we turned a corner and found this. The whole city, right there, with nobody else around.", popup: "the whole city" },
        { clip: "IMG_4110.MOV", start: 1, narration: "We nearly missed the tram back. I have never run that fast for public transport." },
        { clip: "IMG_4113.MOV", start: 0, narration: "We ended the day with these. If you go to Lisbon, eat them warm. Subscribe and I'll show you where." },
      ],
    } },

    folder("p2", "Sunday pasta", "I"),
    ...["pasta-1.mp4", "pasta-2.mp4", "pasta-3.mp4"].map((n, i) => clip("c2" + i, n, "p2")),

    folder("p3", "Porto river walk", "I"),
    ...["GX010021.MP4", "GX010022.MP4", "GX010025.MP4", "GX010026.MP4"].map((n, i) => clip("c3" + i, n, "p3")),
    { id: "g3", name: "progress.json", mimeType: "application/json", parents: ["p3"], content: {
      doing: "recording the voiceover", fraction: 0.55, at: new Date(Date.now() + 60000).toISOString() } },

    folder("p4", "Madrid market", "I"),
    ...["market-a.mov", "market-b.mov"].map((n, i) => clip("c4" + i, n, "p4")),

    { id: "e4", name: "error.json", mimeType: "application/json", parents: ["p4"], content: {
      doing: "looking at your clips (market-a.mov)", voice_spent: false,
      reason: "Google's AI service was too busy to look at your clips, even after trying for several minutes. That is on Google's side and usually clears up soon.",
    } },

    folder("p5", "Rome in a day", "P"),
    { id: "v5", name: "voice.json", mimeType: "application/json", parents: ["p5"], content: { script: "x".repeat(3120), timings: [] } },
    ...Array.from({ length: 9 }, (_, i) => clip("c5" + i, `rome-${i + 1}.mov`, "p5")),
    { id: "r5", name: "result.json", mimeType: "application/json", parents: ["p5"], content: {
      drive_link: "https://drive.google.com/file/d/V5/view", youtube_link: "https://www.youtube.com/", minutes: 4.3,
      title: "Rome in One Day: What We Actually Managed to See",
      description: "One day, one city, far too much walking. The Colosseum at sunrise, the fountain everyone warned us about, and a carbonara worth the flight.",
      hashtags: ["rome", "italy", "travelvlog", "romeinaday", "carbonara"],
      thumbnail_text_ideas: ["ROME IN 24H", "WORTH THE WALK", "ONE DAY ONLY"], playlist_title: "Italy Travel Vlogs 2026",
      thumbnail_prompts: [
        "A 16:9 YouTube thumbnail (1280x720). A traveller in the foreground, mouth open in shock, pointing back at the Colosseum glowing orange at sunrise. If I attach a photo of myself, use my face. Big bold white text with a thick black outline in the top left: \"ROME IN 24H\". Warm, saturated colours, strong contrast, a soft blur behind the subject, nothing else in frame. Must read clearly on a phone.",
        "A 16:9 YouTube thumbnail (1280x720). Split screen: on the left a plate of carbonara in close-up, on the right a tired traveller with sore feet on cobblestones. Use my face if I attach a photo. Yellow text across the middle: \"WORTH THE WALK?\". Bright, punchy, high contrast, clean background.",
        "A 16:9 YouTube thumbnail (1280x720). A crowded Trevi Fountain with one surprised traveller turning to the camera, eyebrows raised. Use my face if I attach a photo. Red banner text at the bottom: \"ONE DAY ONLY\". Cinematic golden light, bold colours, uncluttered."],
      shorts: [
        { title: "Sunrise at the Colosseum", drive_link: "https://drive.google.com/file/d/S1/view", youtube_link: "https://www.youtube.com/", seconds: 34 },
        { drive_link: "https://drive.google.com/file/d/S2/view", youtube_link: "", seconds: 41 }, // an older Short, made before Shorts had titles
      ],
    } },

    // The finished files, as Drive would list them (a length means Drive has made them playable).
    { id: "V5", name: "Rome in One Day.mp4", mimeType: "video/mp4", parents: ["Fi"], videoMediaMetadata: { width: 1920, height: 1080, durationMillis: "258000" } },
    { id: "S1", name: "Rome in One Day Short 1.mp4", mimeType: "video/mp4", parents: ["Fi"], videoMediaMetadata: { width: 1080, height: 1920, durationMillis: "34000" } },
    { id: "S2", name: "Rome in One Day Short 2.mp4", mimeType: "video/mp4", parents: ["Fi"], videoMediaMetadata: { width: 1080, height: 1920, durationMillis: "41000" } },

    folder("d1", "Holiday 2026", "root"), clip("d11", "beach-sunset.mp4", "d1"), clip("d12", "boat-trip.mp4", "d1"),
    { id: "d13", name: "group-photo.jpg", mimeType: "image/jpeg", parents: ["d1"] },
    folder("d2", "Phone backups", "root"),
  ];

  const runs = [
    { title: "Porto river walk · video", status: "in_progress", conclusion: null, url: "#", created_at: new Date().toISOString() },
    { title: "Madrid market · script", status: "completed", conclusion: "failure", id: 4, url: "#", created_at: new Date().toISOString() },
    { id: 5, title: "Rome in a day · video", status: "completed", conclusion: "success", url: "#", created_at: "2026-09-25T10:00:00Z", started_at: "2026-09-25T10:00:20Z", updated_at: "2026-09-25T10:24:50Z" },
  ];

  const json = (data, headers = {}) =>
    new Response(JSON.stringify(data), { headers: { "content-type": "application/json", ...headers } });

  const real = window.fetch.bind(window);
  window.fetch = async (url, init = {}) => {
    url = String(url);
    // Checking a key is real, here too (free).
    if (/^https:\/\/(generativelanguage\.googleapis\.com|api\.elevenlabs\.io)\//.test(url)) return real(url, init);
    const method = init.method || "GET";

    if (url === "/api/runs") return json(runs);
    if (url.startsWith("/api/log?run=5")) return json({ lines: ["=== Rome in a day ===", "  Downloading rome-1.mov...", "  Watching rome-1.mov...",
      "  Google's AI is busy (503), trying again in 60 s...", "  Warning: Google Photos is still processing rome-9.mov, skipping it.",
      "  Script: 3120 characters, 540 words, 0 own-voice part(s)", "  Generating voiceover...", "  Assembling video...", "  Uploading to Drive...", "  Done: https://drive.google.com/file/d/V5/view"] });
    if (url.startsWith("/api/log")) return json({ lines: ["=== Madrid market ===", "  Downloading market-a.mov...", "  Watching market-a.mov...", "  Google's AI is busy (503), trying again in 60 s...", "  FAILED while looking at your clips (market-a.mov): Google's AI service was too busy."] });
    if (url === "/api/credits") return json({ used: 12400, limit: 30000, resets: Math.floor(Date.now() / 1000) + 19 * 86400, plan: "starter" });
    if (url === "/api/meta") return json({ description: "We gave ourselves one day in Rome. Was it enough? 🏛️\n\nSunrise at the Colosseum before the crowds, a fountain everyone warned us about, and a carbonara worth the flight.\n\nWhat would you see with one day in Rome? Tell us below, and subscribe for the next city.",
      thumbnail_text_ideas: ["24 HOURS. ENOUGH?", "WORTH THE PAIN?", "DON'T DO THIS"], thumbnail_prompts: ["A 16:9 YouTube thumbnail (1280x720) in sample mode: a traveller in front of the Colosseum at sunrise, shocked face, big text \"24 HOURS. ENOUGH?\" top left."] });
    if (url === "/api/rewrite") return json({ narration: "A fresh take on this part, written in sample mode." });
    if (url === "/api/run") {
      const { folder: name, script_only } = JSON.parse(init.body);
      runs.unshift({ title: `${name} · ${script_only ? "script" : "video"}`, status: "in_progress", conclusion: null, url: "#", created_at: new Date().toISOString() });
      return json({ started: true });
    }

    if (url.includes("photospicker")) {
      if (method === "POST") return json({ id: "demo", pickerUri: "about:blank" });
      if (url.includes("/sessions/")) return json({ id: "demo", mediaItemsSet: true });
      return json({ mediaItems: ["PXL_20260924_101500.mp4", "PXL_20260924_113012.jpg"].map((filename, i) => ({ id: "ph" + i, type: i ? "PHOTO" : "VIDEO", mediaFile: { filename } })) });
    }

    const u = new URL(url);
    if (u.pathname.includes("/upload/")) {
      if (method === "PATCH") {
        db.find((f) => f.id === u.pathname.split("/").pop()).content = JSON.parse(await init.body.text());
        return json({});
      }
      if (u.searchParams.get("uploadType") === "multipart") {
        const meta = JSON.parse(await init.body.get("metadata").text());
        const file = { id: "n" + next++, ...meta, mimeType: "application/json", content: JSON.parse(await init.body.get("file").text()) };
        db.push(file);
        return json({ id: file.id });
      }
      return json({}, { Location: "demo" });
    }

    const one = u.pathname.match(/files\/([^/]+)(\/copy)?$/);
    if (one) {
      const file = db.find((f) => f.id === one[1]);
      if (one[2]) { db.push({ ...file, id: "n" + next++, ...JSON.parse(init.body) }); return json({}); }
      if (method === "PATCH") { Object.assign(file, JSON.parse(init.body)); return json({}); }
      return json(file.content);
    }
    if (method === "POST") {
      const file = { id: "n" + next++, ...JSON.parse(init.body) };
      db.unshift(file);
      return json({ id: file.id });
    }

    const q = u.searchParams.get("q");
    const parent = q.match(/'([^']+)' in parents/)[1];
    const name = q.match(/name='((?:[^'\\]|\\.)*)'/)?.[1];
    const foldersOnly = q.includes(`and mimeType='${FOLDER}' and`);
    const dates = { p1: "2026-09-24", p2: "2026-09-22", p3: "2026-09-20", p4: "2026-09-18", p5: "2026-09-15" };
    return json({ files: db
      .filter((f) => f.parents.includes(parent) && !f.trashed && (!name || f.name === name) && (!foldersOnly || f.mimeType === FOLDER))
      // Made-up dates and sizes, so the sample rows look like real ones.
      .map((f) => ({ ...f, createdTime: dates[f.id] || new Date().toISOString(), size: f.mimeType === FOLDER ? undefined : (f.name.length * 2.9 + 5) * 1048576 })) });
  };
}
