const LEVEL = 0.085;
const ROOM = 0.35;

/** The echo of a small wooden room, made from fading noise. */
function room(context) {
  const seconds = 1.3, length = Math.round(seconds * context.sampleRate);
  const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: context.sampleRate });
  for (let side = 0; side < 2; side++) {
    const data = buffer.getChannelData(side);
    let soft = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Walls soak up treble first, so the tail gets duller as it fades.
      soft += (Math.random() * 2 - 1 - soft) * (0.5 - 0.42 * t);
      data[i] = soft * Math.exp(-6.5 * t) * Math.min(1, i / 400);
    }
  }
  return new ConvolverNode(context, { buffer });
}

/** Resonators, a touch of room, and a limiter for when everything lands at once. */
export function connect(context) {
  const node = new AudioWorkletNode(context, 'resonator', { numberOfInputs: 0, outputChannelCount: [2] });
  const gain = new GainNode(context, { gain: LEVEL });
  const limit = new DynamicsCompressorNode(context, { threshold: -12, knee: 8, ratio: 14, attack: 0.001, release: 0.12 });
  const out = new GainNode(context, { gain: 0.8 });
  node.connect(gain).connect(limit).connect(out).connect(context.destination);
  gain.connect(room(context)).connect(new GainNode(context, { gain: ROOM })).connect(limit);
  return { node, out };
}

/** Sends drums to the audio thread. Safe to call before sound is allowed. */
export class Speaker {
  constructor() {
    this.context = null;
    this.node = null;
    this.waiting = [];
    this.failed = false;
  }

  /** Call from a tap, click or key press: browsers only allow sound after one. */
  wake() {
    if (this.failed) return;
    if (!this.context) this.start();
    else if (this.context.state !== 'running') this.context.resume().catch(() => {});
  }

  async start() {
    try {
      // Without this, an iPhone's silent switch mutes the page.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      const context = (this.context = new AudioContext({ latencyHint: 'interactive' }));
      context.resume().catch(() => {});
      await context.audioWorklet.addModule(new URL('./resonator.js', import.meta.url));
      const { node, out } = connect(context);
      this.node = node;
      this.out = out;
      for (const message of this.waiting) node.port.postMessage(message);
      this.waiting = [];
    } catch (error) {
      this.failed = true;
      this.waiting = [];
      console.error('Sound could not start', error);
      this.onfail?.();
    }
  }

  get running() {
    return Boolean(this.node) && this.context.state === 'running';
  }

  /** A copy of the sound for a recording. */
  tap() {
    const end = new MediaStreamAudioDestinationNode(this.context);
    this.out.connect(end);
    return { stream: end.stream, close: () => this.out.disconnect(end) };
  }

  /** Turns page time, in seconds, into audio time. Smoothed: the audio clock moves in steps. */
  timeAt(pageTime) {
    const gap = this.context.currentTime - performance.now() / 1000;
    if (this.gap === undefined || Math.abs(gap - this.gap) > 0.08) this.gap = gap;
    this.gap += (gap - this.gap) * 0.05;
    return pageTime + this.gap;
  }

  send(message) {
    if (this.node) this.node.port.postMessage(message);
    else if (!this.failed) this.waiting.push(message);
  }
}
