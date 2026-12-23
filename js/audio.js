// The microphones this device offers. Names are only given once the microphone has been allowed.
export async function listMics() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId));
  return all.map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}`, named: !!d.label, bluetooth: isBluetooth(d.label) }));
}

// Microphone (or a test file) -> AudioWorklet (copies the sound) -> Worker (listens and counts).
// Messages from the engine are re-emitted.
import { isBluetooth } from './soundcheck.js';

export class Listener {
  constructor() {
    this.handlers = {};
    this.offset = null; // epoch ms - engine seconds*1000
    this.testFile = null;
    this.turn = 0; // goes up with every stop, so that a start still under way knows it was called off
  }
  on(type, fn) {
    (this.handlers[type] ||= []).push(fn);
    return () => (this.handlers[type] = this.handlers[type].filter((f) => f !== fn));
  }
  emit(m) {
    for (const f of this.handlers[m.type] || []) f(m);
  }
  get ready() {
    return !!this.node;
  }

  // A fresh audio context for each listening session, made after the microphone is open. Bluetooth
  // headsets switch into call mode when their microphone opens, which changes the sound settings;
  // a context made before that (or kept from an earlier session) can play the sound back chopped or
  // too fast. When listening ends the context is closed, not kept: a page that is not listening holds
  // nothing of the device's sound.
  async _makeContext() {
    await this._closeContext();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.AudioWorkletNode) throw new Error('no-audio');
    this.ctx = new AC({ latencyHint: 'playback' });
    await this.ctx.audioWorklet.addModule(new URL('./ear/pass.js', import.meta.url));
    this.node = new AudioWorkletNode(this.ctx, 'japa-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });
    this.worker = new Worker(new URL('./ear/listen-worker.js', import.meta.url), { type: 'module' });
    const { port1, port2 } = new MessageChannel();
    this.worker.postMessage({ type: 'open', sampleRate: this.ctx.sampleRate, from: port2 }, [port2]);
    this.node.port.postMessage({ to: port1 }, [port1]);
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    this.node.connect(sink).connect(this.ctx.destination);
    this.offset = null;
    this.clockMarks = [];
    this.worker.onerror = (e) => console.warn('listener:', e.message);
    this.worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'level') {
        this.levelAt = performance.now();
        this.offset = Date.now() - m.t * 1000;
        this._clock(m.t);
      }
      this.emit(m);
    };
  }

  async _closeContext() {
    const { ctx, node, worker } = this;
    this.ctx = this.node = this.worker = null;
    worker?.terminate();
    try { node?.port.postMessage('end'); node?.disconnect(); } catch {}
    try { await ctx?.close(); } catch {}
  }

  // Does the audio keep up with the clock? If sound is being dropped before it reaches us, the
  // engine's time falls behind real time. Measured over the last 10 s while the page is in front.
  _clock(t) {
    if (document.visibilityState !== 'visible') { this.clockMarks = []; return; }
    const now = performance.now();
    const marks = this.clockMarks;
    marks.push([now, t]);
    while (marks.length && now - marks[0][0] > 10000) marks.shift();
    if (now - marks[0][0] < 8000) return;
    const ratio = (t - marks[0][1]) / ((now - marks[0][0]) / 1000);
    this.emit({ type: 'clock', ratio });
  }

  toEpoch(t) {
    return Math.round((this.offset ?? Date.now() - t * 1000) + t * 1000);
  }

  send(m) {
    this.worker?.postMessage(m);
  }
  setVoice(weights, sensitivity = 'normal') {
    this.send({ type: 'weights', weights, sensitivity });
  }
  setMode(mode) {
    this.send({ type: 'mode', mode });
  }

  // Count the mantra in progress (if nearly complete) and wait until the engine has done so.
  finish() {
    if (!this.node) return Promise.resolve();
    return new Promise((resolve) => {
      const off = this.on('finished', () => { off(); resolve(); });
      this.send({ type: 'finish' });
      this.node.port.postMessage('end'); // the last piece of sound, then stop
      setTimeout(() => { off(); resolve(); }, 1500);
    });
  }

  // One start at a time: a new one waits until the one before has opened or given up.
  start(options = {}) {
    const turn = this.turn;
    return (this.starting = (this.starting || Promise.resolve()).catch(() => {}).then(() => this._start(options, turn)));
  }
  async _start({ processing = false, micId = '' }, turn) {
    if (this.src) return;
    const still = () => { if (turn !== this.turn) throw new Error('cancelled'); };
    still();
    if (this.testFile) {
      await this._makeContext();
      this.info = { label: 'test file', bluetooth: false };
      return this._startFile(this.testFile);
    }
    // microphone first, then the audio context (see _makeContext)
    const audio = { echoCancellation: processing, noiseSuppression: processing, autoGainControl: processing, channelCount: 1 };
    this.fellBack = false;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: micId ? { ...audio, deviceId: { exact: micId } } : audio });
    } catch (e) {
      if (!micId || e.name === 'NotAllowedError') throw e;
      this.stream = await navigator.mediaDevices.getUserMedia({ audio }); // the chosen microphone is not there: use the usual one
      this.fellBack = true;
    }
    const track = this.stream.getAudioTracks()[0];
    try {
      still();
      await this._makeContext();
      still();
      this.src = this.ctx.createMediaStreamSource(this.stream);
      this.src.connect(this.node);
      await this.ctx.resume();
      still();
      if (this.ctx.state !== 'running') throw new Error('audio-suspended');
    } catch (e) {
      await this._release();
      throw e;
    }
    track.onended = () => this.emit({ type: 'mic-lost' });
    this._watch();
    const st = track.getSettings ? track.getSettings() : {};
    this.info = { id: st.deviceId || '', label: track.label || '', bluetooth: isBluetooth(track.label), trackRate: st.sampleRate || null, ctxRate: this.ctx.sampleRate };
  }

  // A phone call or another app can stop the sound without a word from the browser. While the microphone
  // is on, the engine reports ten times a second: when that stops, try to go on, and say so.
  _watch() {
    let gone = 0;
    this.levelAt = performance.now();
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (performance.now() - this.levelAt < 2500) { if (gone > 1) this.emit({ type: 'sound-back' }); gone = 0; return; }
      gone++;
      if (gone < 10 || gone % 10 === 0) this.ctx?.resume().catch(() => {}); // a long call: ask less often
      if (gone > 1) this.emit({ type: 'sound-gone', sec: gone });
    }, 1000);
  }

  async _startFile(file) {
    const buf = file instanceof AudioBuffer ? file : await this.ctx.decodeAudioData(await (await fetch(file)).arrayBuffer());
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.node);
    src.onended = () => this.emit({ type: 'file-ended' });
    this.src = src;
    await this.ctx.resume();
    src.start();
  }

  stop() {
    this.turn++;
    return this._release();
  }
  async _release() {
    clearInterval(this.watch);
    if (this.src) {
      try { this.src.disconnect(); } catch {}
      if (this.src.stop) try { this.src.stop(); } catch {}
      this.src = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    await this._closeContext();
  }

  get listening() {
    return !!this.src;
  }
}
