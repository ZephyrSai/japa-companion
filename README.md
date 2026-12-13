# Japa Companion

A hands-free japa counter. It listens while you chant the Hare Kṛṣṇa mahā-mantra,
counts each one (108 to a round), times every round, and gently shows how clearly
each mantra was chanted compared with your own clear chanting. It recognises the
Pañca-tattva mantra between rounds and never counts it.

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

## First use
1. **Learn my voice** (about a minute): chant one mantra slowly and clearly, three
   times; then three mantras at your usual pace; then, if you like, the
   Pañca-tattva once. Keep the phone where it will stay while you chant.
2. Press **Begin chanting**. The count, the bead ring and the current line of the
   mantra follow your voice. Pauses are fine. The phone keeps its screen on.
3. At 108 the phone rings a soft bell, vibrates, and says "Round N complete" at
   your next pause.

If it misses mantras: Settings → Your voice → **Add 2 more samples**, chanted the way
you usually chant, or set **How strict** to Gentle. If it counts when you were not
chanting, set it to Strict. **− one / + one** fix the count by hand at any time.

## What the numbers mean
- **Clarity** (0–100): how close a mantra sounds to your own clear takes. 100 = as
  clear as your baseline. It never changes the count.
- **Sustain**: clarity in the last third of a round compared with the first third.
- **Round time**: first mantra to last, leaving out breaks longer than 15 s.

## Files
- `index.html`, `css/`, `js/` – the app (plain JavaScript, no build step).
- `js/engine/` – the listening engine (also runs in Node for tests).
- `tools/` – synthetic test-audio generator and the accuracy harness.
- `test/` – sample recordings for trying the app without chanting are not in the
  repository; make them with `node tools/synth.mjs <clips>` then
  `node tools/eval.mjs <clips> --wav test` (macOS, needs ffmpeg).
- `docs/DESIGN.md` – how it works, choices made, measured accuracy.
