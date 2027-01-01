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
- Web first (installable PWA). The Android app is a separate project with its own copy of the listener.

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
- **"I may have missed N"** (`maybeMissed`): there was time for N more from the start of one counted
  mantra to the start of the next, at this person's pace, and at least 8 of a mantra's 16 words
  were heard within the time of one mantra. It asks only about stretches that have ended (the next
  mantra was counted, or listening stopped), never about the mantra being chanted, and once each.
  Mantras added by hand meanwhile are taken off. It never adds them by itself.
- **Pañca-tattva**: never counted as a mantra in any test here. Recognising it as such is weak: found
  for some voices only, and ordinary talk can be taken for it. So it only closes a round
  when it follows within 8 s of a mantra and at most 8 are missing.
- **Clarity**: how surely each of the 16 words was heard, relative to the person's own
  clear takes, per mantra and per line. It never affects the count.
- **Per round**: round time (breaks left out), elapsed time, chanting time, short pauses,
  breaks, average clarity, sustain (last third vs first third), steadiness, pace.
- **Round end**: a message + vibration at once, which never stands in the way of counting: touches go
  through it to the mala. A soft bell, also when counting by tap, without muting the microphone;
  "Round N complete" is spoken only at a pause of ≥ 1 s (within 45 s, else skipped).

## Screens
Japa alone, or japa with the Soulful Japa course: one switch at the top of the Japa screen and first in
Settings, off at first (`settings.soulful`). Off, there are two places, **Japa** and **Journey**; on, **Course**
stands between them and the first screen has a thought for the day. Switching never touches counts or voice. While chanting there are
only the count, the mantra with its current line, one Pause button and that switch; with the course on, also the
name of the round and what it is for (`mood()` in `js/app.js`). The page measures whether all of it fits
inside the mala (`notes()`): if not, the mantra shrinks to the line being chanted, then goes, then the number gets
smaller. The words of the round and the button never give way, and the button stays put when a note appears. Notes come one at a time. Every page shows what most people
need first and keeps the rest behind one button (All charts, More about this round, More settings).

Notes come in this order: why nothing is being counted, mantras that may have been missed, mantras below
the clarity goal, how well the microphone hears. An answer takes no second tap for 0.6 s, so a double tap
never answers the next question. When counting by tap, a finger that slides by up to 60 px still counts.

The picture is a mala: 108 wooden beads on a thread and a main bead with its tassel at the bottom.
Counting goes clockwise from the main bead back to it, and a bead turns from plain wood to gold as its
mantra is counted. When the round is full they turn back one after another, ready for the next. The main
bead itself turns to gold with the day's rounds. In the course the same beads are its modules. Śrīla
Prabhupāda is on the opening screen, inside the mala, and small in the top corner of every main screen;
it is not a button and never lies over anything.

The opening is a dedication, one screen: Śrīla Prabhupāda first and large, and beneath, smaller, thanks to
Sri Madhu Pandit Dasa. Where the browser needs a touch for full screen it waits for that touch. Where it
does not (the Mac app, an installed page, an iPhone) it goes on by itself after 5.5 seconds (`DEDICATION` in
`js/app.js`), or at a touch. Least contrast of any line on any background, by day or by night: 6.1 to 1.

The mala lies on one of six backgrounds (`GROUNDS`), each with colours for day and for night. Light or
dark is one choice for the whole app; on Auto the pages follow the device and the picture follows the sun.

- `js/leaf.js` paints the background once into a texture (again only when the size, the light or the choice
  changes). A picture after that is the texture plus beads, glass buttons and the numerals, a few small quads.
- **Nothing is drawn while nothing changes.** While the microphone is on the picture moves in four
  steps a mantra plus a short ripple, at most 30 pictures a second. A phone that cannot keep up gets
  a coarser picture first and then a still one (`Stage.pace`). Without WebGL the page is plain colour
  and everything still works.
- Full screen starts with the first touch, because browsers do not allow it without one. Installed
  to the home screen it opens full screen by itself. iPhone Safari has no full screen for pages.
- Pages, sheets and dialogs close with the phone's back gesture (`js/layers.js`).

## Clarity goal
Off at first. Set to 50–95 % it is compared with each mantra's clarity (against the person's own
baseline). Below it a mantra is **counted and marked** (a smaller, half-gold bead) or, by choice, **not
counted**: it waits behind a question, "One was 71%, below your clarity goal. Count it / Leave it".
Mantras whose clarity could not be measured always count. A round remembers its goal, how many
reached it and how many were left out. Settings shows where the last 108 mantras fell, so the number
is chosen from the person's own chanting and not guessed.

## The course
`tools/pack-course.mjs` packs Soulful Japa into an index (100 KB), sixteen text files (3.5 MB),
pictures (18 MB) and recordings (31 MB). With the switch off none of it is downloaded.
Opening the course keeps all its text for offline use; pictures and recordings are kept as they are
opened, or all at once from Settings. © ISKCON Bangalore, included with permission for ISKCON Bangalore.

## The device's sound comes first
The browser hands over sound on a thread that must answer within 1.3 to 2.7 ms, 375 to 750 times a second.
Whoever is late there chops the sound of the whole device. Listening used to run on that thread and took up
to 40 ms on a busy computer. Now `pass.js` only copies the sound (0.08 ms at worst, on the same busy
computer) and passes it on 25 times a second to `listen-worker.js`, where all listening and counting is done.

- **Not listening means holding nothing**: Pause, leaving the page and the end of a microphone test close the
  audio context, stop the microphone and end the worker. The bell opens its own sound and closes it after 3 s.
- **Never knocking for ever**: if the sound stays away, the microphone is opened again once; if it is gone
  again within a minute the app stops and says so.
- **Tests never use the real sound system.** Pages opened by a test get a stand-in for `AudioContext`; the
  worklet itself is tested in an `OfflineAudioContext`. Many hidden pages with live audio can jam a Mac.

## When something goes wrong
- **The sound stops** (a phone call, another app): the engine reports ten times a second, so silence from
  it for 4 s means nothing is being counted. The app says so, tries to go on, opens the microphone afresh
  after about 8 s, and if that fails stops and says that it has stopped.
- **The microphone test** belongs to its page: leaving it, or pressing Begin, ends the test and frees the
  microphone first.
- **The device cannot save**: the count stays on the screen, a second copy goes to `localStorage`, the
  person is told, and everything is saved with the next count that works. A dropped database connection
  is opened again.
- **Midnight**: a round belongs to the day on which it is finished; the new day begins at round 1.
- **Open twice**: a copy that is not listening follows the one that counts (`BroadcastChannel`).
- **A mistake at the end of a round**: "take one off" within five minutes opens that round again.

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

Two learning runs that only differ by chance can end several mantras apart. In the browser this
recording has given 29, 26, 25 and 22 of 32 (with 3, 5, 4 and 8 more offered as "may have missed"),
and 26 with the version of 23 Dec run beside it: the setup recordings are cut slightly differently
each time. Taking that spread out is the next thing to work on.

**Answering "Add" every time it asks** (the app itself, one learned voice, fed faster than real time):
this recording ends at 32 of 32, the same 20 dB softer at 31, with swinging loudness at 28; 25 of 25 with
7 mantras removed and with 7 talked over. Nothing is offered in talk. For the computer voices below, 24 of
24 stays 24 in all but one of twelve recordings (25). Before, the offer included mantras still being
chanted, and most answers added none.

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

**Cost** (M4 Pro, Safari's engine, 390 x 844, the same recording for each, all page processes added up):

| | CPU, % of one core | GPU busy |
|---|---|---|
| version of 23 Dec, listening | 11.3 | 2.3 % |
| leaf version, listening (two runs) | 10.0 and 11.7 | 0.7 and 1.2 % |
| leaf version, nothing happening | 0.2 | 0 |

The listener itself is about 1.2 % of one core; most of the rest is the browser's own audio handling.
Learning takes about 45 s, once, in the background. Asking for a picture must never queue a second one
(`Stage.wake`): an earlier build doubled its requests while the leaf moved and drew thousands a second.
Not measured on a phone. **Not tested yet:** an elderly or ataxic real voice, and more than
one real person.

## Testing
- Every fault found in the check of 23 Dec 2026 (lost taps, missed-mantra offers, midnight, interruptions,
  saving, setup) has been reproduced first and then run again on the corrected version.
- `node tools/learn.mjs js/ear/listener.bin js/ear/others.bin <folder>`: the app's setup
  and counting on a folder of recordings made with `tools/capture/server.py`.
- `node tools/hear.mjs <learned voice> <wav>`: counts a recording.
- Always run the fooling tests as well: talk, empty rooms, mantras cut in half or removed.
  A learner without counter-examples scored 32 of 32 and also counted talk.
