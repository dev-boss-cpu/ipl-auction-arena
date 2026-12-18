'use client';
import { useState } from 'react';
import { SERVER } from '@/lib/api';
import { Btn, Panel } from '@/components/ui';

export default function Admin() {
  const [token, setToken] = useState(''); const [file, setFile] = useState('player_meta'); const [content, setContent] = useState(''); const [photos, setPhotos] = useState('{\n  "virat-kohli": "https://example.com/licensed/kohli.jpg"\n}'); const [log, setLog] = useState('');
  const post = async (path: string, body: unknown) => { setLog('Working…'); const r = await fetch(`${SERVER}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': token }, body: JSON.stringify(body) }); setLog(JSON.stringify(await r.json(), null, 2)); };
  return (
    <div className="stage-bg min-h-[100dvh] pb-28"><div className="mx-auto max-w-3xl space-y-3 px-3 py-6">
      <h1 className="font-display text-5xl font-extrabold uppercase gold-text">Data admin</h1>
      <p className="text-sm text-violet-200/70">Requires the server&apos;s <code>ADMIN_TOKEN</code>. Imports replace a source file, re-run the Cricsheet ingestion and hot-reload the database. A failed ingestion restores the previous file.</p>
      <Panel title="Admin token"><input type="password" value={token} onChange={e => setToken(e.target.value)} className="min-h-11 w-full rounded-xl bg-violet-950/80 px-3 ring-1 ring-neon/40" /></Panel>
      <Panel title="Import source data (CSV / JSON / PSV)">
        <select value={file} onChange={e => setFile(e.target.value)} className="mb-2 min-h-11 w-full rounded-xl bg-violet-950/80 px-2 ring-1 ring-neon/40"><option value="player_meta">Player metadata (player_meta.psv)</option><option value="auction_sold">Auction results — sold (CSV)</option><option value="auction_unsold">Auction results — unsold (CSV)</option><option value="retentions">Retention lists & purses (JSON)</option><option value="aliases">Cricsheet name aliases (JSON)</option></select>
        <textarea value={content} onChange={e => setContent(e.target.value)} rows={8} placeholder="Paste file contents…" className="w-full rounded-xl bg-violet-950/80 p-2 font-mono text-xs ring-1 ring-neon/40" />
        <div className="mt-2 flex gap-2"><Btn onClick={() => post('/api/admin/import', { file, content })}>Import & re-ingest</Btn><Btn variant="ghost" onClick={() => post('/api/admin/reingest', {})}>Re-run ingestion only</Btn></div>
      </Panel>
      <Panel title="Player photographs (licensed URLs only)"><textarea value={photos} onChange={e => setPhotos(e.target.value)} rows={5} className="w-full rounded-xl bg-violet-950/80 p-2 font-mono text-xs ring-1 ring-neon/40" /><Btn className="mt-2" onClick={() => { try { post('/api/admin/photos', JSON.parse(photos)); } catch { setLog('Invalid JSON'); } }}>Save photo map</Btn></Panel>
      {log && <pre className="whitespace-pre-wrap rounded-xl bg-black/40 p-3 text-xs">{log}</pre>}
    </div></div>
  );
}
