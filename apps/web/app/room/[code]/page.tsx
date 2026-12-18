'use client';
import { use } from 'react';
import { useRoom } from '@/lib/useRoom';
import { usePlayers } from '@/lib/players';
import { Arena } from '@/components/arena/Arena';
import { Lobby } from '@/components/Lobby';
import { Results } from '@/components/Results';
import { Btn } from '@/components/ui';

export default function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const room = useRoom(code.toUpperCase());
  const { db, error: dbErr } = usePlayers();
  if (room.error && !room.state) return <Center><p className="text-lg">{room.error}</p><a href="/join"><Btn className="mt-4">Back to join</Btn></a></Center>;
  if (dbErr && !db) return <Center><p>Could not load the player database: {dbErr}</p></Center>;
  if (!room.state || !db) return <Center><div className="font-display text-2xl font-bold uppercase tracking-[.3em] gold-text animate-pulse">Entering the auction hall…</div></Center>;
  if (room.state.status === 'lobby') return <Lobby room={room} db={db} />;
  if (room.state.status === 'complete') return <Results room={room} db={db} />;
  return <Arena room={room} db={db} />;
}
function Center({ children }: { children: React.ReactNode }) { return <div className="stage-bg grid min-h-[100dvh] place-items-center p-6 text-center"><div>{children}</div></div>; }
