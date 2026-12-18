'use client';
import { readSettings } from './settings';
// Synthesised auction sounds (no audio assets): paddle tick, gavel knock, sold chime, countdown beep.
let ctx: AudioContext | null = null;
function ac() { if (!ctx) { try { ctx = new (window.AudioContext || (window as any).webkitAudioContext)(); } catch { return null; } } if (ctx.state === 'suspended') ctx.resume(); return ctx; }
function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.15, when = 0, slide?: number) {
  const c = ac(); if (!c) return; const t = c.currentTime + when;
  const o = c.createOscillator(); const g = c.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur: number, gain = 0.3, when = 0) {
  const c = ac(); if (!c) return; const t = c.currentTime + when; const b = c.createBuffer(1, c.sampleRate * dur, c.sampleRate); const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; const g = c.createGain(); g.gain.value = gain; s.connect(f).connect(g).connect(c.destination); s.start(t);
}
export const sfx = {
  bid: (mine = false) => { if (!readSettings().sound) return; tone(mine ? 880 : 660, 0.12, 'triangle', 0.12); tone(mine ? 1320 : 990, 0.1, 'sine', 0.06, 0.05); },
  gavel: () => { if (!readSettings().sound) return; noise(0.18, 0.5); tone(140, 0.2, 'sine', 0.3, 0, 70); noise(0.14, 0.35, 0.28); tone(130, 0.16, 'sine', 0.25, 0.28, 60); },
  sold: () => { if (!readSettings().sound) return; [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 'triangle', 0.1, 0.35 + i * 0.09)); },
  unsold: () => { if (!readSettings().sound) return; tone(300, 0.35, 'sine', 0.1, 0, 180); },
  beep: () => { if (!readSettings().sound) return; tone(1000, 0.06, 'square', 0.04); },
  open: () => { if (!readSettings().sound) return; tone(392, 0.18, 'triangle', 0.08); tone(587, 0.25, 'triangle', 0.08, 0.12); },
};
export function haptic(pattern: number | number[]) { if (readSettings().haptics && typeof navigator !== 'undefined' && 'vibrate' in navigator) try { navigator.vibrate(pattern); } catch {} }
