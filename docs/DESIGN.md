# Japa Companion — design

## Why
Elderly devotees, and people whose illness affects their hands (ataxia, arthritis,
autoimmune conditions), often can no longer hold japa beads, but still want to chant the Hare Krishna maha-mantra
(16 words, 32 syllables; 108 per round, 16 rounds a day) and know how far they
have come. Finger counters need working hands. This app listens and counts —
and gently shows how clearly each mantra was chanted compared with the person's
own clear chanting. It informs; it never scolds.

## Goals
- Count mantras hands-free from voice, 108 per round, any daily goal.
- Time every round. Round time leaves out breaks: any silence beyond 15 s is shown
  separately as a break, so answering the door does not make a round look slow.
- Recognise the **Pañca-tattva mantra** (chanted after each round) as its own thing:
  never counted as a mahā-mantra; logged; optionally it can close a round that is
  within 8 of its end.
- A personal **baseline**: the person chants a few mantras slowly and clearly
  (Prabhupada's standard: every word distinctly heard). Every later mantra gets a
  "closeness to baseline" score; each round shows how well it was sustained.
- Records, neat charts, trends over days/weeks.
- 100 % local: no server, no cloud speech, no audio stored. Works offline.
- Lightweight: plain JS, no frameworks. The listener is 0.3 MB, its practice sounds 1 MB.
- Web first (installable PWA); Android wrapper later.

## Non-goals / anti-goals
- Not a pronunciation grader against some "correct" voice. Age and illness change
  speech; the baseline is the person's own clear chanting.
- No red marks, no failure language. Scores are shown softly.
- Never needs fine hand control during chanting: one big Start, everything else automatic.

## Approaches considered
1. **Cloud / browser speech recognition (Web Speech API)** — sends audio to Google, poor on
   Sanskrit words, stops on long sessions. Rejected (not local, not reliable).
2. **On-device ASR model (Whisper/Vosk in WASM)** — 40–150 MB download, heavy CPU for
   2 hours of continuous audio, trained on conversational speech, not on slurred
   elderly chanting. Rejected (not lightweight, not tuned to the person's voice).
3. **Personal template matching** — the first version. The person's own recordings were
   followed through the chanting (DTW). Near perfect while the voice stood well above the
   room, but on the first real recording (a soft voice on a laptop microphone) it counted
   11 of 32 and called 2 more Pañca-tattva. Replaced.
4. **A tiny listener that knows only this mantra, tuned to each person on their own
   device (chosen)** — it hears three words (hare, krishna, rama), "other speech" and
   Pañca-tattva words, and a follower counts full 16-word cycles.

## How it works (`js/ear/`)
- **Microphone**: opened before the audio context, with a fresh context for each session
  (Bluetooth headsets change the sound settings when their microphone opens). The person
  can choose a microphone, or let "Find the clearest" listen through each one for 6 s
  while they chant. It compares how far the voice stands above the room, not loudness,
  because a louder microphone makes the room louder too.
- **Lost-sound repair** (`dsp.js`, Conceal): runs of exact zeros (0.5–300 ms) are sound
  that never arrived; they are filled by repeating the last 10 ms.
- **Sound check** (`js/soundcheck.js`): names one problem in plain words: breaking up, no
  sound, too loud, or voice too close to the background.
- **Volume** (`sound.js`): 40 mel bands, 100 frames/s, each divided by its own recent
  level (PCEN), beside the same bands measured against their running average and spread.
  A steady soft or loud voice looks the same.
- **Listener** (`net.js`): 3 small convolutions + 2 recurrent layers, 299,304 weights,
  trained with CTC. An output every 20 ms.
- **Follower** (`follow.js`): keeps every plausible explanation of the words heard and
  counts a mantra only when all of them agree, so the count never jumps backwards.
- **Learning a voice** (`learn.js`, in workers, on the device): three copies practise on
  the setup takes and are averaged; one alone varied a lot with luck. Between the
  person's own chanting they also practise on what must *not* count: their words in random
  order, other people's words and talk, and their empty room. The result is then tested on
  2 minutes of room sound and 2 of talk it has never heard, and practises more if it
  "counts" anything.
- **What is kept**: 8-bit pictures of the setup takes (loudness per band over time), not
  audio. When the shipped listener improves (`EAR` in `voice.js`), or after restoring a
  backup, the voice is learned again from them without asking.
- **"I may have missed N"**: enough time and enough of the mantra's words went by without
  a count. It offers to add them; it never adds them by itself.
- **Pañca-tattva**: never counted as a mantra in any test here. Recognising it as such is weak: found
  for some voices only, and ordinary talk can be taken for it. So it only closes a round
  when it follows within 8 s of a mantra and at most 8 are missing.
- **Clarity**: how surely each of the 16 words was heard, relative to the person's own
  clear takes, per mantra and per line. It never affects the count.
- **Per round**: round time (breaks left out), elapsed time, chanting time, short pauses,
  breaks, average clarity, sustain (last third vs first third), steadiness, pace.
- **Round end**: overlay + vibration at once; a soft bell without muting the microphone;
  "Round N complete" is spoken only at a pause of ≥ 1 s (within 45 s, else skipped).

## Screens
Chant (big counter + 108-bead mala ring + current line of the mantra) · Today ·
Trends · Round detail · Voice profile · Settings. Large text, high contrast,
light/dark, optional voice announcement and bell at each round, screen wake lock.

## Storage
IndexedDB: settings, voice profile(s), rounds (summary) + round details (per-mantra arrays).
Export/import JSON (setup pictures included; a restored phone first learns the voice again from them),
CSV export. No audio is ever saved.

## Measured (23 Dec 2026)
Three averaged learners, 800 steps of 2, as the app does it.

**A real soft voice** (an adult on a MacBook microphone, voice only 4-7 dB above the room, 32
mantras in 2 minutes; the same two minutes were used while choosing the recipe, so expect
somewhat less on new chanting):

| | Counted | Counted by mistake |
|---|---|---|
| template matching (old) | 11 | 2 heard as Pañca-tattva |
| the listener without learning the voice | 7 | 0 |
| after learning, in Node / in the browser | 27 / 29 | 0 |
| "I may have missed" in the browser run | 3 more, making 32 | |

Two learning runs that only differ by chance can end several mantras apart (23-29 across the
recipes tried).

**Trying to fool it with that voice** (Node): room 0, talk 0, Pañca-tattva 0. Of 25 real
mantras among 7 halved ones 23 counted, among 7 removed ones 21, among 7 talked over 17.
20 dB softer 27 of 32, 20 dB louder 27, loudness swinging by up to 12 dB either way 26. Not
solved: the same chanting with its words shuffled still counts 17, played backwards 7.

**Computer voices it was not trained on**, 24 mantras each:

| Voice above the room | Counted | In their own talk |
|---|---|---|
| Lekha, 3 dB | 24 | 0 (4 false Pañca-tattva) |
| Tara, loudness swinging | 24 | 0 |
| Rishi, loudness swinging | 20 | 0 |
| Aman, -2 dB | 24 | 0 |

53 minutes of Lekha with talk and pauses: 720 of 720.

**Cost** (M4 Pro): learning about 45 s in the background; counting under 1% of one core.
Not measured on a phone. **Not tested yet:** an elderly or ataxic real voice, and more than
one real person.

## Testing
- `node tools/learn.mjs js/ear/listener.bin js/ear/others.bin <folder>`: the app's setup
  and counting on a folder of recordings made with `tools/capture/server.py`.
- `node tools/hear.mjs <learned voice> <wav>`: counts a recording.
- Always run the fooling tests as well: talk, empty rooms, mantras cut in half or removed.
  A learner without counter-examples scored 32 of 32 and also counted talk.
