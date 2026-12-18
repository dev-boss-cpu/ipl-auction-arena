import type { Clock } from '../apps/server/src/room';
/** Deterministic virtual clock: timers fire only when advanced. */
export class FakeClock implements Clock {
  t = 1_750_000_000_000; private q: { at: number; fn: () => void; id: number }[] = []; private id = 0;
  now() { return this.t; }
  setTimeout(fn: () => void, ms: number) { const h = { at: this.t + Math.max(0, ms), fn, id: ++this.id }; this.q.push(h); return h; }
  clearTimeout(h: unknown) { this.q = this.q.filter(x => x !== h); }
  /** advance time, firing timers in order */
  advance(ms: number) { const end = this.t + ms; for (;;) { this.q.sort((a, b) => a.at - b.at || a.id - b.id); const n = this.q[0]; if (!n || n.at > end) break; this.q.shift(); this.t = Math.max(this.t, n.at); n.fn(); } this.t = end; }
  /** run until predicate or timer queue empty */
  runUntil(pred: () => boolean, maxMs = 1e9) { const stop = this.t + maxMs; while (!pred() && this.t < stop) { this.q.sort((a, b) => a.at - b.at || a.id - b.id); const n = this.q[0]; if (!n) break; this.q.shift(); this.t = Math.max(this.t, n.at); n.fn(); } }
  pending() { return this.q.length; }
}
