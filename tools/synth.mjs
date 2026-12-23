// Generates TTS clips (macOS `say` + ffmpeg) for the offline test harness.
// Usage: node tools/synth.mjs <outDir>
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('usage: synth.mjs <outDir>');

const PT_ROMAN = 'Jaya Sri Krishna Chaitanya Prabhu Nityananda, Sri Advaita Gadadhara Srivasadi Gaura Bhakta Vrinda';
const VOICES = {
  Lekha: { words: { hare: 'हरे', krishna: 'कृष्ण', rama: 'राम' }, pt: 'जय श्रीकृष्ण चैतन्य प्रभु नित्यानन्द, श्री अद्वैत गदाधर श्रीवासादि गौर भक्त वृन्द' },
  Rishi: { words: { hare: 'Hare', krishna: 'Krishna', rama: 'Rama' }, pt: PT_ROMAN },
  Aman: { words: { hare: 'Hare', krishna: 'Krishna', rama: 'Rama' }, pt: PT_ROMAN },
  Tara: { words: { hare: 'Hare', krishna: 'Krishna', rama: 'Rama' }, pt: PT_ROMAN },
};
export const MANTRA = ['hare', 'krishna', 'hare', 'krishna', 'krishna', 'krishna', 'hare', 'hare', 'hare', 'rama', 'hare', 'rama', 'rama', 'rama', 'hare', 'hare'];
const DISTRACT = [
  'Where did I keep my glasses',
  'Please switch off the stove, the milk is boiling',
  'Who is at the door',
  'I will have some tea after this',
  'Can you bring me some water please',
  'The doctor appointment is on Monday',
  'Did you call your brother today',
  'Turn the fan on, it is very hot',
];
const OTHER = ['Om Namah Shivaya, Om Namah Shivaya', 'Govinda Govinda Gopala', 'Sri Rama Jaya Rama Jaya Jaya Rama'];
const RATES = [110, 140, 175, 215];
const WRATES = [100, 140, 185];
const PITCH = ['', '[[pbas -6]] ', '[[pbas +6]] '];

function synth(voice, text, rate, file) {
  const aiff = file + '.aiff';
  execFileSync('say', ['-v', voice, '-r', String(rate), '-o', aiff, text]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', aiff, '-ac', '1', '-ar', '48000', '-f', 'f32le', file + '.f32']);
  rmSync(aiff);
}

for (const [voice, { words, pt }] of Object.entries(VOICES)) {
  const dir = join(out, voice);
  if (existsSync(join(dir, 'done'))) continue;
  mkdirSync(dir, { recursive: true });
  const full = MANTRA.map((w) => words[w]).join(' ');
  RATES.forEach((r) => PITCH.forEach((p, pi) => synth(voice, p + full, r, join(dir, `mantra_r${r}_p${pi}`))));
  for (const w of ['hare', 'krishna', 'rama']) WRATES.forEach((r) => PITCH.forEach((p, pi) => synth(voice, p + words[w], r, join(dir, `word_${w}_r${r}_p${pi}`))));
  [110, 150, 190].forEach((r) => PITCH.forEach((p, pi) => synth(voice, p + pt, r, join(dir, `pt_r${r}_p${pi}`))));
  // half mantra (should not count on its own)
  synth(voice, MANTRA.slice(0, 8).map((w) => words[w]).join(' '), 160, join(dir, 'partial_0'));
  synth(voice, MANTRA.slice(8).map((w) => words[w]).join(' '), 160, join(dir, 'partial_1'));
  DISTRACT.forEach((s, i) => synth(voice, s, 170, join(dir, `talk_${i}`)));
  OTHER.forEach((s, i) => synth(voice, s, 150, join(dir, `other_${i}`)));
  execFileSync('touch', [join(dir, 'done')]);
  console.log('voice done', voice);
}

// Wider range of paces: a very slow "clear" take and the fast pace of real japa (≈3–4 s a mantra).
const PACE_RATES = [90, 280, 340];
for (const [voice, { words }] of Object.entries(VOICES)) {
  const dir = join(out, voice);
  if (existsSync(join(dir, 'done-pace'))) continue;
  mkdirSync(dir, { recursive: true });
  const full = MANTRA.map((w) => words[w]).join(' ');
  PACE_RATES.forEach((r) => PITCH.forEach((p, pi) => synth(voice, p + full, r, join(dir, `mantra_r${r}_p${pi}`))));
  execFileSync('touch', [join(dir, 'done-pace')]);
  console.log('pace clips done', voice);
}
