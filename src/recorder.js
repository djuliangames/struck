// Saves the table as a video with its sound, made entirely in the browser.

const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const LONGEST = 60; // seconds

export const canRecord = Boolean(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);

export class Recorder {
  /** `onstop` is told when a clip ends, however it ends. */
  constructor(canvas, speaker, onstop) {
    Object.assign(this, { canvas, speaker, onstop, active: null });
  }

  start() {
    // Film a copy with the table's colour behind it: the page's own canvas is see-through.
    const film = document.createElement('canvas');
    film.width = this.canvas.width - (this.canvas.width % 2); // video sizes must be even
    film.height = this.canvas.height - (this.canvas.height % 2);
    const paint = film.getContext('2d', { alpha: false });
    const picture = film.captureStream(30);
    const sound = this.speaker.tap();
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(new MediaStream([...picture.getTracks(), ...sound.stream.getTracks()]), { mimeType, videoBitsPerSecond: 8e6 });
    const parts = [];
    recorder.ondataavailable = ({ data }) => { if (data.size) parts.push(data); };
    recorder.onstop = () => {
      clearTimeout(timer);
      this.active = null;
      sound.close();
      picture.getTracks().forEach((track) => track.stop());
      const type = (recorder.mimeType || 'video/webm').split(';')[0];
      if (parts.length) save(new Blob(parts, { type }), type === 'video/mp4' ? 'mp4' : 'webm');
      this.onstop(parts.length > 0);
    };
    this.active = { recorder, film, paint };
    this.frame();
    recorder.start(1000);
    const timer = setTimeout(() => this.stop(), LONGEST * 1000);
  }

  /** Call after each time the table is drawn. */
  frame() {
    if (!this.active) return;
    const { paint, film } = this.active;
    paint.fillStyle = '#101514';
    paint.fillRect(0, 0, film.width, film.height);
    paint.drawImage(this.canvas, 0, 0, film.width, film.height);
  }

  stop() {
    if (this.active?.recorder.state === 'recording') this.active.recorder.stop();
  }
}

function save(blob, extension) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `struck.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
