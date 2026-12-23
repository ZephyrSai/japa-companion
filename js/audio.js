// The microphones this device offers. Names are only given once the microphone has been allowed.
export async function listMics() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId));
  return all.map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}`, named: !!d.label, bluetooth: isBluetooth(d.label) }));
}

// Microphone (or a test file) -> AudioWorklet engine. Messages from the engine are re-emitted.
import { isBluetooth } from './soundcheck.js';

export class Listener {
  constructor() {
    this.handlers = {};
    this.offset = null; // epoch ms - engine seconds*1000
    this.testFile = null;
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
  // too fast. Any earlier context is closed.
  async _makeContext() {
    await this._closeContext();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.AudioWorkletNode) throw new Error('no-audio');
    this.ctx = new AC({ latencyHint: 'playback' });
    await this.ctx.audioWorklet.addModule(new URL('./ear/worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(this.ctx, 'japa-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    this.node.connect(sink).connect(this.ctx.destination);
    this.offset = null;
    this.clockMarks = [];
    this.node.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'level') {
        this.offset = Date.now() - m.t * 1000;
        this._clock(m.t);
      }
      this.emit(m);
    };
  }

  async _closeContext() {
    if (!this.ctx) return;
    try { this.node?.disconnect(); } catch {}
    try { await this.ctx.close(); } catch {}
    this.ctx = null;
    this.node = null;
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
    this.node?.port.postMessage(m);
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
      setTimeout(() => { off(); resolve(); }, 1500);
    });
  }

  async start({ processing = false, micId = '' } = {}) {
    if (this.src) return;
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
      await this._makeContext();
      this.src = this.ctx.createMediaStreamSource(this.stream);
      this.src.connect(this.node);
      await this.ctx.resume();
      if (this.ctx.state !== 'running') throw new Error('audio-suspended');
    } catch (e) {
      await this.stop();
      throw e;
    }
    track.onended = () => this.emit({ type: 'mic-lost' });
    const st = track.getSettings ? track.getSettings() : {};
    this.info = { id: st.deviceId || '', label: track.label || '', bluetooth: isBluetooth(track.label), trackRate: st.sampleRate || null, ctxRate: this.ctx.sampleRate };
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

  async stop() {
    if (this.src) {
      try { this.src.disconnect(); } catch {}
      if (this.src.stop) try { this.src.stop(); } catch {}
      this.src = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend();
  }

  get listening() {
    return !!this.src;
  }
}
