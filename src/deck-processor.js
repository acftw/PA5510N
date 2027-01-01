import { DeckCore } from './deck-core.js';

registerProcessor('deck', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = new DeckCore(sampleRate);
    this.blocks = 0;
    this.port.onmessage = ({ data: m }) => {
      const c = this.core;
      if (m.cmd === 'load') c.load(m.L, m.R);
      else if (m.cmd === 'parts') { c.mix = [1, 1, 1]; c.parts = m.parts; }
      else if (m.cmd === 'play') { if (m.at === undefined) c.play(m.pos); else c.start = { frame: Math.round(m.at * sampleRate), pos: m.pos ?? c.pos }; }
      else if (m.cmd === 'pause') c.pause();
      else if (m.cmd === 'seek') c.seek(m.pos);
      else if (m.cmd === 'loop') c.setLoop(m.loop);
      else if (m.cmd === 'scratch') c.scratch(m.pos);
      else if (m.cmd === 'grab') c.grab(m.kind);
      else if (m.cmd === 'release') c.release();
      else if (m.cmd === 'roll') c.roll(m.loop);
      else if (m.cmd === 'rollEnd') c.rollEnd();
      else if (m.cmd === 'set') { Object.assign(c, m.values); if (!c.playing) c.rate = c.rateTo; }
      this.report(m.seq);
    };
  }
  report(seq) {
    if (seq !== undefined) this.seq = seq;
    const c = this.core;
    this.port.postMessage({ pending: !!c.start, pos: c.start ? c.start.pos : c.pos, frame: this.frame ?? currentFrame, rate: c.free ? c.fv : c.rate, free: !!c.free, playing: c.playing, loop: c.loop, ended: c.ended, seq: this.seq });
    c.ended = false;
  }
  process(_, [[l, r]]) {
    this.core.render(l, r, l.length, currentFrame);
    this.frame = currentFrame + l.length;
    if ((++this.blocks % 6 === 0 && (this.core.playing || this.core.free)) || this.core.ended || this.wasFree !== !!this.core.free) this.report();
    this.wasFree = !!this.core.free;
    return true;
  }
});

registerProcessor('recorder', class extends AudioWorkletProcessor {
  constructor() { super(); this.on = true; this.buf = new Int16Array(8192); this.n = 0; this.port.onmessage = () => { this.flush(); this.on = false; this.port.postMessage(null); }; }
  flush() { if (this.n) { const b = this.buf.slice(0, this.n); this.port.postMessage(b, [b.buffer]); this.n = 0; } }
  process([input]) {
    if (!this.on) return false;
    const l = input[0], r = input[1] || l;
    for (let i = 0; i < 128; i++) { for (const c of [l, r]) this.buf[this.n++] = c ? Math.max(-1, Math.min(1, c[i])) * 32767 : 0; }
    if (this.n >= this.buf.length) this.flush();
    return true;
  }
});
