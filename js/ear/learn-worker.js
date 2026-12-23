import { learnVoice, examine } from './learn.js';

self.onmessage = ({ data: { job, general, bank, takes, weights, opts } }) => {
  try {
    if (job === 'check') return self.postMessage({ type: 'done', result: examine(weights, general, bank, takes) });
    const g = learnVoice(general, bank, takes, opts);
    for (;;) {
      const { value, done } = g.next();
      if (done) return self.postMessage({ type: 'done', result: value }, value.weights ? [value.weights.buffer] : []);
      self.postMessage({ type: 'progress', value });
    }
  } catch (e) {
    self.postMessage({ type: 'error', message: String((e && e.message) || e) });
  }
};
