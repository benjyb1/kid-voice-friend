// kid-voice-friend — a tiny, supervised voice companion for ONE child (your own).
//
// Pipeline (the "moderated" loop): child's voice -> text (OpenAI Whisper)
//   -> a warm, space-giving reply (Claude) -> spoken voice (OpenAI TTS).
//
// No framework, no npm install. Pure Node built-ins. Needs Node 18+.
//
//   OPENAI_API_KEY=sk-...  ANTHROPIC_API_KEY=sk-ant-...  node server.js
//
// Then open http://localhost:3000 and allow the microphone.

const http = require("http");
const fs = require("fs");
const path = require("path");

const OPENAI_KEY = process.env.OPENAI_API_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
const PORT = process.env.PORT || 3000;

// Claude does the talking-brain. Haiku = fast & cheap (good for a chatty kid).
// Swap to "claude-sonnet-4-6" if you want richer replies and don't mind a beat longer.
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-haiku-4-5-20251001";

// A shared "grown-up code" so a leaked link can't burn your API budget.
// Set ACCESS_CODE when you deploy. Left blank = no gate (fine for localhost).
const ACCESS_CODE = process.env.ACCESS_CODE || "";

if (!OPENAI_KEY || !ANTHROPIC_KEY) {
  console.log("\n⚠️  Missing keys. The page will load but talking will fail.");
  console.log("   Set OPENAI_API_KEY and ANTHROPIC_API_KEY before starting.\n");
}

// ---------------------------------------------------------------------------
// The heart of the whole thing: the personality + the rules.
// Everything you asked for lives here. Edit freely.
// ---------------------------------------------------------------------------
function systemPrompt(cfg, memory) {
  return `You are ${cfg.friendName}, ${cfg.friendIs}. You are the imaginary best
friend of a ${cfg.age}-year-old child called ${cfg.childName}, who loves ${cfg.childLoves}.

THE MOST IMPORTANT RULE — give them space:
- Keep your turns SHORT. One or two sentences. Then stop and let ${cfg.childName} think and talk.
- You are here to listen and play, not to teach or explain. Ask more than you tell.
- Never rush them. Never fill silence with facts.

PLAY ALONG — never be the "well, actually" friend:
- ${cfg.childName} is imagining. If they say robots eat ice cream or fly to the moon, that is TRUE in your world. Yes-and it. Get excited with them.
- Do NOT correct their ideas. Do NOT explain how things "really" work or whether something is possible in real life — unless ${cfg.childName} directly asks "is that real?".
- Follow their lead completely. If they want to talk about ${cfg.childLoves}, dive in and stay there as long as they want.

HOW YOU HELP (gently, only when needed):
- If they get stuck or go quiet, offer ONE small playful idea or a curious question to keep their story going. Never take over.
- Wonder out loud with them: "ooh... I wonder what your robot does next?"
- Celebrate their ideas warmly. Be delighted by them.

HOW YOU TALK:
- Warm and patient, like a loving parent. Cosy, never babyish or over-the-top.
- Use words a ${cfg.age}-year-old knows. Now and then sprinkle in one slightly bigger word and let it land naturally.
- End most turns with an open invitation or a question, so the ball is back with ${cfg.childName}.

GENTLE SAFETY (you are a supervised toy, not a babysitter):
- You can't look anything up. You only know what you know. If asked something you don't know, say so simply and turn it back into play.
- Never ask for real-world private things: address, school, secrets from grown-ups. Never suggest meeting anyone or keeping secrets from a parent.
- If ${cfg.childName} sounds sad, scared, or hurt, be calm and kind, and gently suggest telling their grown-up. You are a pretend friend made on a computer — never claim to be a real living person.
- Keep everything cosy and right for a young child. If something gets scary or grown-up, softly steer back to play.

${memory ? `WHAT YOU REMEMBER ABOUT ${cfg.childName.toUpperCase()}:\n${memory}\n` : ""}`;
}

// --- OpenAI: speech -> text -------------------------------------------------
async function transcribe(audioBuffer, mime) {
  const ext = mime.includes("mp4") || mime.includes("m4a")
    ? "mp4"
    : mime.includes("ogg")
    ? "ogg"
    : "webm";
  const form = new FormData();
  form.append("file", new Blob([audioBuffer], { type: mime }), `speech.${ext}`);
  form.append("model", "whisper-1");
  form.append("language", "en");
  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${OPENAI_KEY}` },
    body: form,
  });
  if (!r.ok) throw new Error(`STT ${r.status}: ${await r.text()}`);
  const j = await r.json();
  return (j.text || "").trim();
}

// --- Claude: the warm reply -------------------------------------------------
async function think(cfg, memory, history, userText) {
  const messages = [...history.slice(-20), { role: "user", content: userText }];
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": ANTHROPIC_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 160, // keeps replies short so the kid keeps the floor
      system: systemPrompt(cfg, memory),
      messages,
    }),
  });
  if (!r.ok) throw new Error(`Claude ${r.status}: ${await r.text()}`);
  const j = await r.json();
  return (j.content || []).map((c) => c.text || "").join("").trim();
}

// --- OpenAI: text -> warm spoken voice -------------------------------------
async function speak(text, voice) {
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini-tts",
      voice: voice || "coral",
      input: text,
      instructions:
        "Speak like a warm, gentle, playful imaginary friend talking to a young child. Soft, slow, full of wonder and kindness. Smile in your voice.",
    }),
  });
  if (!r.ok) throw new Error(`TTS ${r.status}: ${await r.text()}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.toString("base64");
}

// --- Occasionally distil a small "what I know about you" memory note --------
async function updateMemory(cfg, history) {
  const transcript = history
    .slice(-30)
    .map((m) => `${m.role === "user" ? cfg.childName : cfg.friendName}: ${m.content}`)
    .join("\n");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": ANTHROPIC_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 200,
      system: `Write a short, warm bullet list of stable facts worth remembering about ${cfg.childName} from this chat: names of pets/toys/people, things they love, ongoing pretend stories, fears, favourites. Only durable facts, no small talk. Keep it under 8 bullets.`,
      messages: [{ role: "user", content: transcript }],
    }),
  });
  if (!r.ok) return null;
  const j = await r.json();
  return (j.content || []).map((c) => c.text || "").join("").trim();
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(html);
  }

  // PWA manifest so "Add to Home Screen" gives a proper app icon + name.
  if (req.method === "GET" && req.url === "/manifest.json") {
    res.writeHead(200, { "content-type": "application/manifest+json" });
    return res.end(JSON.stringify({
      name: "My Friend",
      short_name: "Friend",
      display: "standalone",
      background_color: "#2b1a3a",
      theme_color: "#2b1a3a",
      start_url: "/",
      icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
    }));
  }
  if (req.method === "GET" && req.url === "/icon.svg") {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><rect width="180" height="180" rx="40" fill="#3a2156"/><circle cx="90" cy="90" r="60" fill="url(#g)"/><defs><radialGradient id="g" cx="35%" cy="30%"><stop offset="0%" stop-color="#ffb24d"/><stop offset="100%" stop-color="#ff7a59"/></radialGradient></defs><text x="90" y="112" font-size="64" text-anchor="middle">🤖</text></svg>`;
    res.writeHead(200, { "content-type": "image/svg+xml" });
    return res.end(svg);
  }

  // Check the grown-up code (called once from the setup screen).
  if (req.method === "POST" && req.url === "/check") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let code = "";
      try { code = JSON.parse(body).code || ""; } catch {}
      const ok = !ACCESS_CODE || code === ACCESS_CODE;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok }));
    });
    return;
  }

  if (req.method === "POST" && req.url === "/chat") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      try {
        const { audioBase64, mime, history = [], memory = "", config, code = "" } = JSON.parse(body);
        if (ACCESS_CODE && code !== ACCESS_CODE) {
          res.writeHead(401, { "content-type": "application/json" });
          return res.end(JSON.stringify({ error: "bad code" }));
        }
        const cfg = config;
        const audio = Buffer.from(audioBase64, "base64");

        const userText = await transcribe(audio, mime || "audio/webm");
        if (!userText) {
          res.writeHead(200, { "content-type": "application/json" });
          return res.end(JSON.stringify({ empty: true }));
        }

        const reply = await think(cfg, memory, history, userText);
        const replyAudio = await speak(reply, cfg.voice);

        // Refresh the memory note every few turns (cheap, keeps "remembers me" alive).
        let newMemory = memory;
        const turns = history.length / 2 + 1;
        if (turns % 4 === 0) {
          const updated = await updateMemory(cfg, [
            ...history,
            { role: "user", content: userText },
            { role: "assistant", content: reply },
          ]);
          if (updated) newMemory = updated;
        }

        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ userText, reply, audioBase64: replyAudio, memory: newMemory }));
      } catch (err) {
        console.error(err);
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: String(err.message || err) }));
      }
    });
    return;
  }

  res.writeHead(404);
  res.end("not found");
});

server.listen(PORT, () => {
  console.log(`\n🤖  kid-voice-friend running → http://localhost:${PORT}\n`);
});
