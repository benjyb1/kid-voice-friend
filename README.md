# kid-voice-friend

A tiny, supervised voice companion for **one child** (your own). The child taps a
glowing orb, talks for as long as they like, taps again when finished — and a warm
imaginary friend answers in a gentle voice. It remembers them between chats.

This is a **personal toy you play alongside your child**, not a product and not a
babysitter. Because it's for your own child and nothing is published, none of the
App-Store / COPPA / Children's-Code machinery applies.

## What makes it not interrupt

The **child ends their own turn**. The friend hears nothing until your kid taps
"done", so it can never cut off a thinking pause. Take all the time you want.

## Run it (about 2 minutes)

You need **Node 18+** and two API keys:

- `OPENAI_API_KEY` — used for ears (speech→text) and voice (text→speech)
- `ANTHROPIC_API_KEY` — used for the friend's brain (Claude)

```bash
cd kid-voice-friend
OPENAI_API_KEY=sk-...  ANTHROPIC_API_KEY=sk-ant-...  node server.js
```

Then open **http://localhost:3000** and allow the microphone.
(For talking on an iPad, run it on your laptop and open the laptop's
`http://<laptop-ip>:3000` in Safari on the same wifi.)

## Make it yours

Open `index.html` and edit the `CONFIG` block near the top:

```js
const CONFIG = {
  childName: "Sam",
  age: 5,
  friendName: "Bolt",
  friendIs: "a friendly, curious little robot",
  childLoves: "robots",
  voice: "coral",
};
```

The friend's whole personality and the "give space / play along / don't lecture"
rules live in `systemPrompt()` in `server.js` — tweak them as you learn what your
child loves.

## Grown-ups corner

Tap **grown-ups** (bottom-right) to read every conversation and see what the friend
remembers, or to wipe everything and start fresh. It's all stored locally in the
browser — your child, your device, your data.
