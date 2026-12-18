'use client';
import { useEffect, useState } from 'react';

export type Action = 'bid' | 'confirm' | 'close' | 'panels' | 'mute' | 'bidControls';
export interface Settings { sound: boolean; commentary: boolean; haptics: boolean; holdToConfirmCr: number; shortcuts: Record<Action, string>; reducedMotion: boolean }
export const DEFAULT_SETTINGS: Settings = {
  sound: true, commentary: true, haptics: true, holdToConfirmCr: 10, reducedMotion: false,
  shortcuts: { bid: ' ', confirm: 'Enter', close: 'Escape', panels: 'Tab', mute: 'm', bidControls: 'b' },
};
const KEY = 'arena.settings';
const listeners = new Set<(s: Settings) => void>();
export function readSettings(): Settings { if (typeof window === 'undefined') return DEFAULT_SETTINGS; try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { ...DEFAULT_SETTINGS, ...s, shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...(s.shortcuts ?? {}) } }; } catch { return DEFAULT_SETTINGS; } }
export function writeSettings(patch: Partial<Settings>) { const s = { ...readSettings(), ...patch }; localStorage.setItem(KEY, JSON.stringify(s)); listeners.forEach(l => l(s)); }
export function useSettings(): [Settings, (p: Partial<Settings>) => void] {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => { setS(readSettings()); listeners.add(setS); return () => { listeners.delete(setS); }; }, []);
  return [s, writeSettings];
}
export const keyLabel = (k: string) => (k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k);
