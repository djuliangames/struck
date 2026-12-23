/** Runs solves off the main thread. Quick passes always go before full ones. */
export class SolverPool {
  constructor(size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency ?? 2) - 1))) {
    this.queue = [];
    this.running = new Map();
    this.job = 0;
    this.idle = Array.from({ length: size }, () => {
      const worker = new Worker(new URL('./solver-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => this.finish(worker, data);
      worker.onerror = (event) => this.finish(worker, { error: event.message || 'The solver could not start' });
      return worker;
    });
  }

  solve(poly, quality) {
    return new Promise((resolve, reject) => {
      const task = { poly, quality, resolve, reject };
      const firstFull = this.queue.findIndex((t) => t.quality === 'full');
      if (quality === 'quick' && firstFull >= 0) this.queue.splice(firstFull, 0, task);
      else this.queue.push(task);
      this.next();
    });
  }

  next() {
    while (this.idle.length && this.queue.length) {
      const worker = this.idle.pop(), task = this.queue.shift();
      this.running.set(worker, task);
      worker.postMessage({ job: ++this.job, poly: task.poly, quality: task.quality });
    }
  }

  finish(worker, { skin, error }) {
    const task = this.running.get(worker);
    this.running.delete(worker);
    this.idle.push(worker);
    if (skin) task?.resolve(skin);
    else task?.reject(new Error(error));
    this.next();
  }
}
