import { createApp } from './app';
import { loadData } from './data';

const port = Number(process.env.PORT ?? 4000);
loadData();
const a = await createApp();
await a.listen(port);
console.log(`IPL Auction Arena server on :${port} (store: ${a.store.kind})`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { await a.close(); process.exit(0); });
