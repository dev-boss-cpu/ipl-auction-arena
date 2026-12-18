'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { TEAMS, formatLakh, type TeamCode, type Player } from '@arena/shared';
import type { ReactNode, ButtonHTMLAttributes } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Original franchise badge (team colours + short code). No official logos are bundled. */
export function TeamBadge({ code, size = 36, ring = false }: { code: TeamCode; size?: number; ring?: boolean }) {
  const t = TEAMS[code];
  return (
    <span className={cx('relative inline-grid place-items-center shrink-0 rounded-full font-display font-extrabold tracking-wide', ring && 'ring-2 ring-gold-400')}
      style={{ width: size, height: size, fontSize: size * 0.3, background: `conic-gradient(from 210deg, ${t.primary}, ${t.secondary}, ${t.primary})`, color: '#fff', textShadow: '0 1px 2px rgba(0,0,0,.6)', boxShadow: `inset 0 0 0 ${Math.max(2, size / 14)}px rgba(255,255,255,.18), 0 4px 14px ${t.primary}55` }}
      title={t.name} aria-label={t.name}>
      <span className="absolute inset-[18%] rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.25), rgba(0,0,0,.25))' }} />
      <span className="relative">{t.short}</span>
    </span>
  );
}

const flag: Record<string, string> = { India: '🇮🇳', Australia: '🇦🇺', England: '🏴', 'South Africa': '🇿🇦', 'New Zealand': '🇳🇿', 'West Indies': '🌴', 'Sri Lanka': '🇱🇰', Afghanistan: '🇦🇫', Bangladesh: '🇧🇩' };
export const countryFlag = (c: string) => flag[c] ?? '🏏';

/** Generated broadcast-style portrait: silhouette + monogram. Real photos appear when imported by an admin. */
export function PlayerAvatar({ player, size = 160, team }: { player: Pick<Player, 'name' | 'photoUrl' | 'role'>; size?: number; team?: TeamCode | null }) {
  const c1 = team ? TEAMS[team].primary : '#8b5cf6'; const c2 = team ? TEAMS[team].secondary : '#c026d3';
  const initials = player.name.split(' ').map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  if (player.photoUrl) return <img src={player.photoUrl} alt={player.name} width={size} height={size} className="rounded-2xl object-cover" style={{ width: size, height: size }} />;
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" role="img" aria-label={player.name} className="drop-shadow-[0_10px_30px_rgba(139,92,246,.45)]">
      <defs>
        <linearGradient id={`bg-${initials}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c1} /><stop offset="1" stopColor={c2} /></linearGradient>
        <linearGradient id={`sil-${initials}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a1468" /><stop offset="1" stopColor="#0b0326" /></linearGradient>
        <radialGradient id={`gl-${initials}`} cx="50%" cy="30%" r="60%"><stop offset="0" stopColor="#fff" stopOpacity=".35" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
      </defs>
      <rect x="4" y="4" width="192" height="192" rx="34" fill={`url(#bg-${initials})`} />
      <rect x="4" y="4" width="192" height="192" rx="34" fill={`url(#gl-${initials})`} />
      {/* helmet + shoulders silhouette */}
      <g fill={`url(#sil-${initials})`}>
        <path d="M100 38c-24 0-40 16-41 38-1 9 1 17 5 24h72c4-7 6-15 5-24-1-22-17-38-41-38z" />
        <rect x="56" y="76" width="88" height="10" rx="5" opacity=".9" />
        <path d="M70 104h60v6l-8 12H78l-8-12z" opacity=".85" />
        <path d="M30 196c2-38 24-62 52-68l18 14 18-14c28 6 50 30 52 68z" />
      </g>
      <g stroke="#fff" strokeOpacity=".25" strokeWidth="2">{[0, 1, 2, 3].map(i => <line key={i} x1={76 + i * 16} y1="86" x2={76 + i * 16} y2="100" />)}</g>
      <text x="100" y="178" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="800" fontSize="34" fill="#fff" opacity=".92">{initials}</text>
    </svg>
  );
}

export function Btn({ children, variant = 'gold', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'gold' | 'ghost' | 'purple' | 'danger' }) {
  const v = {
    gold: 'bg-gradient-to-b from-gold-300 via-gold-400 to-gold-600 text-violet-950 shadow-gold hover:brightness-110',
    purple: 'bg-gradient-to-b from-neon to-violet-700 text-white shadow-neon hover:brightness-110',
    ghost: 'bg-white/5 text-violet-100 ring-1 ring-white/15 hover:bg-white/10',
    danger: 'bg-rose-600/90 text-white hover:bg-rose-500',
  }[variant];
  return <button {...p} className={cx('min-h-11 rounded-xl px-4 font-display text-lg font-bold uppercase tracking-wide transition active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40', v, className)}>{children}</button>;
}

export function Panel({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('panel p-3', className)}>
      {title && <header className="mb-2 flex items-center justify-between gap-2"><h3 className="font-display text-sm font-bold uppercase tracking-[.18em] text-gold-300">{title}</h3>{right}</header>}
      {children}
    </section>
  );
}

export function Chip({ children, tone = 'violet' }: { children: ReactNode; tone?: 'violet' | 'gold' | 'green' | 'red' | 'gray' }) {
  const t = { violet: 'bg-neon/20 text-violet-100 ring-neon/40', gold: 'bg-gold-400/15 text-gold-300 ring-gold-400/40', green: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30', red: 'bg-rose-500/15 text-rose-300 ring-rose-400/30', gray: 'bg-white/5 text-white/60 ring-white/10' }[tone];
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', t)}>{children}</span>;
}

export const Money = ({ lakh, className }: { lakh: number | null | undefined; className?: string }) => <span className={cx('num', className)}>{formatLakh(lakh)}</span>;

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="rounded-lg bg-white/[.04] px-2 py-1.5 ring-1 ring-white/10"><div className="text-[10px] uppercase tracking-wider text-violet-200/60">{label}</div><div className="num font-display text-xl font-bold leading-tight">{value}</div>{sub && <div className="text-[10px] text-violet-200/50">{sub}</div>}</div>;
}

export function Meter({ value, max = 100, color = '#f8cf55' }: { value: number; max?: number; color?: string }) {
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full transition-all" style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: color }} /></div>;
}

export function Wordmark({ small = false }: { small?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <img src="/icon.svg" alt="" width={small ? 28 : 36} height={small ? 28 : 36} />
      <span className="leading-none">
        <span className={cx('block font-display font-extrabold uppercase tracking-[.12em] gold-text', small ? 'text-lg' : 'text-2xl')}>Auction Arena</span>
        {!small && <span className="block font-display text-[11px] font-semibold uppercase tracking-[.42em] text-violet-200/70">IPL 2026 Simulator</span>}
      </span>
    </span>
  );
}

const NAV = [
  { href: '/', label: 'Home', icon: 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z' },
  { href: '/play', label: 'Play', icon: 'M7 4l13 8-13 8z' },
  { href: '/join', label: 'Join', icon: 'M16 11a4 4 0 10-8 0 4 4 0 008 0zM3 21a9 9 0 0118 0' },
  { href: '/players', label: 'Players', icon: 'M4 5h16v14H4zM8 9h8M8 13h8M8 17h5' },
  { href: '/franchise', label: 'Franchises', icon: 'M12 3l8 4v6c0 5-4 8-8 9-4-1-8-4-8-9V7z' },
  { href: '/history', label: 'History', icon: 'M12 7v5l3 3M21 12a9 9 0 11-3-6.7' },
  { href: '/settings', label: 'Settings', icon: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v0l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4z' },
];

export function AppNav() {
  const path = usePathname();
  const active = (h: string) => (h === '/' ? path === '/' : path.startsWith(h));
  if (/^\/room\/[^/]+\/?$/.test(path)) return null; // the auction hall is full-screen
  return (
    <>
      <nav className="sticky top-0 z-40 hidden border-b border-white/10 bg-night/80 backdrop-blur md:block">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-2.5">
          <Link href="/"><Wordmark small /></Link>
          <div className="flex gap-1">{NAV.slice(1).map(n => <Link key={n.href} href={n.href} className={cx('rounded-lg px-3 py-1.5 font-display text-sm font-semibold uppercase tracking-wider transition', active(n.href) ? 'bg-neon/25 text-gold-300' : 'text-violet-100/80 hover:bg-white/5')}>{n.label}</Link>)}</div>
        </div>
      </nav>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-night/90 backdrop-blur md:hidden" style={{ paddingBottom: 'var(--safe-b)' }}>
        <div className="grid grid-cols-6">{NAV.filter(n => n.href !== '/history').map(n => (
          <Link key={n.href} href={n.href} className={cx('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold uppercase tracking-wide', active(n.href) ? 'text-gold-300' : 'text-violet-200/70')}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={n.icon} /></svg>{n.label}
          </Link>))}</div>
      </nav>
    </>
  );
}
