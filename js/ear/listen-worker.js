// All listening and counting runs here: off the sound thread, which must never wait, and off the page,
// so counting keeps going while the page is busy. Sound arrives in pieces of 40 ms.
import { Engine } from './engine.js';

let engine = null, ending = 0;
const PIECE = 128;
const hear = (x) => { for (let i = 0; i < x.length; i += PIECE) engine.process(x.subarray(i, i + PIECE)); };
const end = () => { clearTimeout(ending); ending = 0; engine.finish(); self.postMessage({ type: 'finished' }); };

self.onmessage = ({ data: m }) => {
  if (m.type === 'open') {
    engine = new Engine(m.sampleRate, (x) => self.postMessage(x));
    m.from.onmessage = ({ data }) => { if (data !== 'end') hear(data); else if (ending) end(); };
  } else if (m.type === 'weights') { engine.setSensitivity(m.sensitivity); engine.setWeights(m.weights); }
  else if (m.type === 'mode') engine.setMode(m.mode);
  else if (m.type === 'sens') engine.setSensitivity(m.sensitivity);
  else if (m.type === 'finish') ending = setTimeout(end, 400); // at once when the last piece is in, or if none comes
};
