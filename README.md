# Japa Companion

A hands-free japa counter. It listens while you chant the Hare Kṛṣṇa mahā-mantra,
counts each one (108 to a round), times every round, and gently shows how clearly
each mantra was chanted compared with your own clear chanting. It recognises the
Pañca-tattva mantra between rounds and never counts it.

The **Soulful Japa** switch at the top (off at first) adds the course: its modules, cards,
weekly practice and questions, to read, search and keep offline. Off, the app is a chanting
tracker and nothing of the course is fetched or shown.

Everything stays on the phone: no account, no internet needed after the first
visit, no audio is ever saved.

## Run it
Any static web server works, e.g. from this folder:

```bash
python3 -m http.server 8841
```

Then open http://localhost:8841.

**On a phone:** open https://zephyrsai.github.io/japa-companion/ in Chrome on
Android → ⋮ → **Add to Home screen** (or **Install app**). It then opens like an
app and works offline. (A microphone needs `https://` or `localhost`, so any other
copy must also be served over HTTPS.)

**As an app:** [for Mac](https://github.com/ZephyrSai/japa-companion/releases/latest/download/JapaCompanion-Mac.zip)
(macOS 13 or later) and [for Android](https://github.com/ZephyrSai/japa-companion/releases/latest/download/SoulfulJapa-Android.apk)
(Android 12 or later). Both work without internet, keep their own count and learn your voice once. The links always
give the newest release, so every release carries both files under these names.

## First use
1. **Learn my voice**: chant one mantra slowly and clearly, three times; then three
   mantras at your usual pace; then, if you like, the Pañca-tattva once. That is about a
   minute of chanting. The device then learns from it, which took just under a minute on
   a MacBook Pro and will take longer on a phone. **Find the clearest microphone**
   listens through each microphone while you chant and picks the best one.
2. Press **Begin**. The count, the beads of the mala and the current line of the
   mantra follow your voice. Pauses are fine. The phone keeps its screen on. The moon
   button turns the screen black except for the count.
3. At 108 the phone rings a soft bell, vibrates, and says "Round N complete" at
   your next pause.

If it hears chanting it could not count, it asks ("I may have missed about 2 mantras.")
once that stretch is over: **Add 2** or **No**. If it often misses mantras: Settings → Your voice →
**Add more samples**, chanted the way you usually chant, or set **How carefully I count** (More settings) to Gentle. If it counts when you were not
chanting, set it to Strict. Pause, and **−** and **+** fix the count by hand.

Settings also has the **background** (lotus leaf, still water, saffron cloth, night sky, dawn clouds,
plain) and **light or dark**.

## What the numbers mean
- **Clarity** (0–100): how surely each word was heard, compared with your own clear
  takes. 100 = as clear as your baseline.
- **Clarity goal** (Settings, off at first): a number from 50% to 95% each mantra should reach.
  Below it a mantra is counted and marked, or, if you choose so, not counted until you
  allow it (**Count it** or **Leave it**). Without a goal, clarity never changes the count.
- **Held to the end**: clarity in the last third of a round compared with the first third.
- **Round time**: first mantra to last, leaving out breaks longer than 15 s.
- **The day**: a round belongs to the day on which it is finished. A round begun before
  midnight goes on after it.

## Files
- `index.html`, `css/`, `js/` – the app (plain JavaScript, no build step).
- `js/leaf.js`, `js/stage.js` – the picture: a mala of 108 wooden beads and a main bead, on a
  background painted once; it moves only when something is counted.
- `icons/prabhupada.webp` – Śrīla Prabhupāda, cropped from a photograph in the course (same permission).
- `course/` – the Soulful Japa course by Madhu Pandit Dasa, ISKCON Bangalore, included with
  permission for ISKCON Bangalore. Not free to reuse. Made by `tools/pack-course.mjs`.
- `js/ear/` – the listener: hears the mantra's words, learns a voice on the device,
  counts (also runs in Node for tests).
- `tools/` – a voice-sample capture page (`tools/capture/server.py`), `tools/learn.mjs`
  (runs the app's own setup and counting on saved recordings), `tools/hear.mjs` (counts
  a recording with a learned voice) and a synthetic clip generator (macOS).
- `docs/DESIGN.md` – how it works, choices made, measured accuracy.
