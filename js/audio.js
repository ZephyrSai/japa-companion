// Microphone (or a test file) -> AudioWorklet engine. Messages from the engine are re-emitted.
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

  async init() {
    if (this.node) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.AudioWorkletNode) throw new Error('no-audio');
    this.ctx = new AC({ latencyHint: 'playback' });
    await this.ctx.audioWorklet.addModule(new URL('./engine/worklet.js', import.meta.url));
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
    this.node.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'level') this.offset = Date.now() - m.t * 1000;
      this.emit(m);
    };
  }

  toEpoch(t) {
    return Math.round((this.offset ?? Date.now() - t * 1000) + t * 1000);
  }

  send(m) {
    this.node?.port.postMessage(m);
  }
  setProfile(profile, sensitivity) {
    this.send({ type: 'profile', profile, sensitivity });
  }
  setMode(mode) {
    this.send({ type: 'mode', mode });
  }
  mute(seconds) {
    this.send({ type: 'mute', seconds });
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

  async start({ processing = false } = {}) {
    await this.init();
    if (this.src) return;
    if (this.testFile) return this._startFile(this.testFile);
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: processing, noiseSuppression: processing, autoGainControl: processing, channelCount: 1 },
    });
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.src.connect(this.node);
    const track = this.stream.getAudioTracks()[0];
    track.onended = () => this.emit({ type: 'mic-lost' });
    await this.ctx.resume();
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
