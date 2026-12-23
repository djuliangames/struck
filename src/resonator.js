// Audio thread. Every partial of every drum is a decaying rotation: a strike
// kicks it, and the output is the sum of their heights. Because the state keeps
// running, a second hit adds to a drum that is still ringing, as on a real one.

const SILENT = 1e-9;

class Resonator extends AudioWorkletProcessor {
  constructor() {
    super();
    this.drums = new Map();
    this.due = []; // strikes waiting for their moment
    this.port.onmessage = ({ data }) => this[data.type]?.(data);
  }

  tune({ id, freq, decay, pan }) {
    const n = freq.length;
    const old = this.drums.get(id);
    const re = new Float64Array(n), im = new Float64Array(n);
    if (old) for (let m = 0; m < Math.min(n, old.re.length); m++) { re[m] = old.re[m]; im[m] = old.im[m]; }
    const angle = (pan + 1) * Math.PI / 4;
    this.drums.set(id, {
      re, im, freq, decay,
      left: Math.cos(angle), right: Math.sin(angle),
      bowed: old && old.bowed < n ? old.bowed : -1, level: old?.level ?? 0, leaving: false,
    });
  }

  /** With `at`, in audio-clock seconds, the strike waits until then. */
  strike({ id, levels, at }) {
    if (at > currentTime) { this.due.push({ id, levels, at }); return; }
    const d = this.drums.get(id);
    if (d) for (let m = 0; m < Math.min(d.re.length, levels.length); m++) d.re[m] += levels[m];
  }

  hush() {
    this.due = [];
  }

  bow({ id, mode, level }) {
    const d = this.drums.get(id);
    if (d) { d.bowed = mode < d.re.length ? mode : -1; d.level = level; }
  }

  remove({ id }) {
    const d = this.drums.get(id);
    if (d) { d.leaving = true; d.bowed = -1; d.decay = d.decay.map(() => 40); }
  }

  process(_, [out]) {
    const left = out[0], right = out[1] ?? out[0], frames = left.length;
    if (this.due.length) {
      const end = currentTime + frames / sampleRate;
      const now = this.due.filter((s) => s.at < end);
      if (now.length) {
        this.due = this.due.filter((s) => s.at >= end);
        for (const { id, levels } of now) this.strike({ id, levels });
      }
    }
    this.mix = this.mix?.length === frames ? this.mix.fill(0) : new Float64Array(frames);
    for (const [id, d] of this.drums) {
      let sounding = false;
      const mix = this.mix.fill(0);
      for (let m = 0; m < d.re.length; m++) {
        let re = d.re[m], im = d.im[m];
        const size = Math.hypot(re, im), bowed = m === d.bowed;
        if ((size < 1e-5 && !bowed) || d.freq[m] > sampleRate * 0.45) { d.re[m] = d.im[m] = 0; continue; }
        sounding = true;
        let r = Math.exp(-d.decay[m] / sampleRate);
        if (bowed) {
          if (size < 1e-4) re = 1e-4;
          const now = Math.max(size, 1e-4);
          r = ((now + (d.level - now) * 0.03) / now) ** (1 / frames);
        }
        const w = (2 * Math.PI * d.freq[m]) / sampleRate;
        const c = r * Math.cos(w), s = r * Math.sin(w);
        for (let i = 0; i < frames; i++) {
          const next = re * c - im * s;
          im = re * s + im * c;
          re = next;
          mix[i] += im;
        }
        d.re[m] = Math.abs(re) < SILENT ? 0 : re;
        d.im[m] = Math.abs(im) < SILENT ? 0 : im;
      }
      if (sounding) {
        for (let i = 0; i < frames; i++) {
          left[i] += mix[i] * d.left;
          if (right !== left) right[i] += mix[i] * d.right;
        }
      } else if (d.leaving) this.drums.delete(id);
    }
    return true;
  }
}

registerProcessor('resonator', Resonator);
