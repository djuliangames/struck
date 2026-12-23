const LEVEL = 0.06;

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
      const node = new AudioWorkletNode(context, 'resonator', { numberOfInputs: 0, outputChannelCount: [2] });
      const gain = new GainNode(context, { gain: LEVEL });
      const limit = new DynamicsCompressorNode(context, { threshold: -10, knee: 6, ratio: 12, attack: 0.002, release: 0.15 });
      node.connect(gain).connect(limit).connect(context.destination);
      this.node = node;
      for (const message of this.waiting) node.port.postMessage(message);
      this.waiting = [];
    } catch (error) {
      this.failed = true;
      this.waiting = [];
      console.error('Sound could not start', error);
      this.onfail?.();
    }
  }

  send(message) {
    if (this.node) this.node.port.postMessage(message);
    else if (!this.failed) this.waiting.push(message);
  }
}
