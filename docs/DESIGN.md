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
- Lightweight: plain JS, no frameworks, no ML model download. Runs on old Android phones.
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
   elderly chanting. Rejected (not lightweight, not tuned to her voice).
3. **Personal template matching (chosen)** — the person records a few mantras once;
   the app learns *her* sound of the mantra and follows her chanting through a
   repeating (cyclic) alignment of those recordings, counting each completed cycle.
   Tiny CPU cost, nothing to download, works for any accent or speech
   difficulty because it compares her with herself. The alignment cost doubles as
   the "closeness to baseline" score.

## How it works
- **Features** (AudioWorklet, 50 frames/s): pre-emphasis, 1024-pt FFT, 26 mel bands,
  minimum-statistics noise floor + spectral subtraction, 12 cepstra + deltas.
- **Voice activity**: SNR against the tracked noise floor with adaptive margin and
  hangover. Silent frames are skipped, so pauses (even long mid-mantra pauses
  typical of ataxic speech) never break the count.
- **Voice profile** (calibration, ~1 min): 3 single mantras chanted slowly and clearly
  (ended by a pause), then 3 mantras back-to-back at natural pace, then (optional)
  one Pañca-tattva. Takes are checked against each other; the natural-pace run
  auto-tunes the acceptance threshold so it counts exactly 3, and its mantras are
  added as extra templates. Each template also gets a "loud parts only" copy, which
  is what the microphone still hears in a noisy room. Extra takes can be added
  later ("train more").
- **Decoder**: cyclic template follower (one-pass DTW / token passing) over all
  templates, with a filler ("not the mantra") state so talking, coughing and
  half-mantras are not counted. Pañca-tattva templates are a second class: a
  match is reported as Pañca-tattva, never as a count. Partial traceback commits a
  mantra only when all surviving hypotheses agree, so the count never jumps
  backwards. A pause after a completed mantra flushes it immediately. Guards
  against false counts: a pace limit (a "mantra" much slower than her own is two
  halves), a penalty on the loud-parts-only templates that grows with how quiet
  the room is, and a syllable check (a counted mantra must have at least ~55 % of
  her usual number of syllable peaks).
- **Clarity** (the "closeness to baseline"): each counted mantra is aligned again,
  off the audio thread, against her **clear** takes only (never the natural-pace or
  loud-parts templates, which exist only to help counting). The alignment may skip
  a stray word swallowed at the start. 100 = as close as her clear takes are to
  each other; it falls toward 40 at the counting threshold. Per-line clarity comes
  from the same alignment. Clarity never affects the count.
- **Per mantra**: start/end time, duration, voiced time, clarity, voice level,
  per-line clarity (the four lines of the mantra).
- **Per round**: round time (breaks left out), elapsed time, chanting time, short
  pauses, breaks, average clarity, sustain (last third vs first third), steadiness,
  pace vs her usual pace.
- **Round end**: overlay + vibration at once; a soft bell rings without muting the
  microphone; "Round N complete" is spoken only at a pause of ≥ 1 s (within 45 s,
  else skipped), so the phone never talks over a mantra. Measured: muting the
  microphone for the bell (2.2 s) lost 27 of 160 mantras that overlapped a bell;
  not muting lost 1, the same as with no bell at all.

## Screens
Chant (big counter + 108-bead mala ring + current line of the mantra) · Today ·
Trends · Round detail · Voice profile · Settings. Large text, high contrast,
light/dark, optional voice announcement and bell at each round, screen wake lock.

## Storage
IndexedDB: settings, voice profile(s), rounds (summary) + round details (per-mantra arrays).
Export/import JSON (voice patterns included, so a restored phone counts at once),
CSV export. No audio is ever saved.

## Measured (synthetic voices, `tools/eval.mjs`)
Four Indian-English/Hindi TTS voices; "ataxic" = word-by-word with uneven gaps,
speed and loudness; "noisy" = SNR 9 dB plus mains hum; "distract" = talking and
half-mantras between mantras.

| Scenario | Mantras | Missed | Extra |
|---|---|---|---|
| fluent (108 × 4 voices) | 432 | 0 | 0 |
| ataxic | 160 | 0 | 0 |
| noisy, SNR 15 | 160 | 0 | 0 |
| noisy, SNR 9 + hum | 160 | 11 | 0 |
| noisy + ataxic | 120 | 0 | 3 |
| distract | 120 | 0 | 11 |
| 16 rounds × 108 + Pañca-tattva + talk (2 voices) | 3,456 | 0 | 0 |

Pañca-tattva: 16/16 recognised in the long run, never counted. Real-time factor
in Node ≈ 250–700×. In the browser (AudioWorklet, real-time playback of
`test/session.wav`): 12/12 mantras, Pañca-tattva recognised, talk not counted.
**Not yet tested on a real elderly voice** — use Settings → Check a recording.

## Testing
- `node tools/synth.mjs <dir>` makes the synthetic clips (macOS `say` + ffmpeg).
- `node tools/eval.mjs <dir> --voices Lekha,Tara --scen fluent,ataxic,noisy,distract`
  prints counts and clarity per voice/scenario. `--bell N [--bellMute S]` rings the
  round bell inside N mantras; `--calibStyle fluent` calibrates on clear speech
  and tests on another style; `--wav <dir>` writes a calibration and session WAV.
- In the browser: `japa.listener.testFile = 'test/calib.wav'` before voice setup,
  `'test/session.wav'` before Begin, to feed a file instead of the microphone.
