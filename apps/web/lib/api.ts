'use client';
export const SERVER = process.env.NEXT_PUBLIC_SERVER_URL ?? (typeof window !== 'undefined' ? `${location.protocol}//${location.hostname}:4000` : 'http://localhost:4000');

export interface Session { userId: string; token: string; name: string }
const KEY = 'arena.session';
export function getSession(): Session | null { if (typeof window === 'undefined') return null; try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } }
export async function ensureSession(name?: string): Promise<Session> {
  const cur = getSession();
  if (cur && (!name || name === cur.name)) return cur;
  const r = await fetch(`${SERVER}/api/auth/guest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: name ?? cur?.name ?? 'Guest', token: cur?.token }) });
  if (!r.ok) throw new Error((await r.json()).error ?? 'Could not sign in');
  const s = await r.json() as Session; localStorage.setItem(KEY, JSON.stringify(s)); return s;
}
export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const s = getSession();
  const r = await fetch(`${SERVER}${path}`, { ...init, headers: { 'content-type': 'application/json', ...(s ? { 'x-arena-token': s.token } : {}), ...(init?.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Request failed (${r.status})`);
  return body as T;
}
