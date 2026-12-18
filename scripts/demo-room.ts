/** Generates a completed demo auction (all-AI, custom mode) into the file store for screenshots / demos. */
import { RoomRuntime } from '../apps/server/src/room';
import { FileStore } from '../apps/server/src/store';
import { loadData } from '../apps/server/src/data';
import { FakeClock } from '../tests/helpers';
const dir = process.argv[2] ?? '.arena-data'; const code = process.argv[3] ?? 'DEMO26';
const store = new FileStore(dir); await store.init();
const clock = new FakeClock(); const d = loadData();
const room = await RoomRuntime.create({ store, clock, data: d, onChange: () => {} }, { code, name: 'Demo league', hostId: 'u_demo', hostName: 'Demo', config: { mode: 'custom', aiDifficulty: 'expert' } });
room.start('u_demo'); clock.runUntil(() => room.state.status === 'complete', 1e9); await room.flush();
console.log(code, room.state.stats);
