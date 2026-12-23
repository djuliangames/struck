/** Counts beats. Changing tempo or stopping never makes the count jump. */
export class Clock {
  constructor(bpm) {
    this.bpm = bpm;
    this.running = false;
    this.base = 0;
    this.since = 0;
  }

  beat(now) {
    return this.running ? this.base + ((now - this.since) * this.bpm) / 60 : this.base;
  }

  /** When, in seconds, a given beat falls. */
  timeOf(beat) {
    return this.since + ((beat - this.base) * 60) / this.bpm;
  }

  set(now, { bpm = this.bpm, running = this.running }) {
    this.base = this.beat(now);
    this.since = now;
    this.bpm = bpm;
    this.running = running;
  }
}
