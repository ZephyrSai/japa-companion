// On the sound thread, and only what has to be there: copy the sound and hand it over, 25 times a second.
// The device gives this thread one to three thousandths of a second for each piece. Whoever takes longer
// chops the sound of the whole device, so all listening and counting is done elsewhere (listen-worker.js).
class JapaProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(Math.ceil(sampleRate / 25));
    this.n = 0;
    this.on = true;
    this.port.onmessage = ({ data }) => {
      if (data.to) this.to = data.to;
      else if (data === 'end') { this.pass(); this.to?.postMessage('end'); this.on = false; }
    };
  }
  pass() {
    if (this.n && this.to) this.to.postMessage(this.buf.slice(0, this.n));
    this.n = 0;
  }
  process(inputs) {
    const x = inputs[0] && inputs[0][0];
    if (x && this.on) {
      if (this.n + x.length > this.buf.length) this.pass();
      this.buf.set(x, this.n);
      this.n += x.length;
    }
    return this.on;
  }
}
registerProcessor('japa-processor', JapaProcessor);
