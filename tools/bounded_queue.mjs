// Asynchronous pipeline primitive (Training Acceleration Prompt §2.8):
// a bounded queue with backpressure. push() waits while the queue is full;
// shift() waits while it is empty; close() wakes all waiters.
//
// Also provides runPool(items, worker, concurrency) — a small concurrency
// limiter for asynchronous pipeline stages (bounded in-flight work).

export class BoundedQueue {
  constructor(capacity = 64) {
    if (!(capacity >= 1)) throw new Error('capacity must be >= 1');
    this.capacity = capacity;
    this.items = [];
    this.pushers = [];
    this.shifters = [];
    this.closed = false;
  }

  get size() { return this.items.length; }

  push(item) {
    if (this.closed) return Promise.reject(new Error('queue closed'));
    if (this.items.length < this.capacity) {
      this.items.push(item);
      this._wake();
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => this.pushers.push({ item, resolve, reject }));
  }

  tryPush(item) {
    if (this.closed || this.items.length >= this.capacity) return false;
    this.items.push(item);
    this._wake();
    return true;
  }

  shift() {
    if (this.items.length) {
      const it = this.items.shift();
      this._wake();
      return Promise.resolve(it);
    }
    if (this.closed) return Promise.resolve(null);
    return new Promise(resolve => this.shifters.push(resolve));
  }

  close() {
    this.closed = true;
    const p = this.pushers; this.pushers = [];
    for (const w of p) w.reject(new Error('queue closed'));
    const s = this.shifters; this.shifters = [];
    for (const r of s) r(null);
  }

  _wake() {
    while (this.pushers.length && this.items.length < this.capacity) {
      const w = this.pushers.shift();
      this.items.push(w.item);
      w.resolve();
    }
    while (this.shifters.length && this.items.length) this.shifters.shift()(this.items.shift());
    if (this.closed) {
      const s = this.shifters; this.shifters = [];
      for (const r of s) r(null);
    }
  }
}

// Run `worker` over `items` with at most `concurrency` in flight.
export async function runPool(items, worker, concurrency = 4) {
  let next = 0;
  const results = new Array(items.length);
  const lanes = Array.from({ length: Math.max(1, Math.min(concurrency, items.length || 1)) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(lanes);
  return results;
}
