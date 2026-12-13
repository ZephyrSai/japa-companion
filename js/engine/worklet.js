// AudioWorklet: all listening, feature extraction and counting run here, off the UI thread,
// so counting keeps going even if the page is busy or briefly in the background.
import { Engine } from './engine.js';

class JapaProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.engine = new Engine(sampleRate, (m) => this.port.postMessage(m));
    this.port.onmessage = (e) => {
      const m = e.data, eng = this.engine;
      if (m.type === 'profile') eng.setProfile(m.profile, m.sensitivity);
      else if (m.type === 'mode') eng.setMode(m.mode);
      else if (m.type === 'sens') eng.setSensitivity(m.sensitivity);
      else if (m.type === 'mute') eng.mute(m.seconds);
      else if (m.type === 'finish') { eng.finish(); this.port.postMessage({ type: 'finished' }); }
    };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) this.engine.process(ch);
    return true;
  }
}
registerProcessor('japa-processor', JapaProcessor);
