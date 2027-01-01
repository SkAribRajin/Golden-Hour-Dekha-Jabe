import { fileURLToPath } from 'node:url';
import { CityClient } from './city/client.ts';
import { loadConfig } from './config.ts';
import { EventProcessor } from './events/processor.ts';
import { buildServer } from './server.ts';
import { openDatabase } from './store/database.ts';
import { EventStore } from './store/event-store.ts';

const config = loadConfig();
const db = await openDatabase(config.databaseUrl, fileURLToPath(new URL('../../.data/postgres', import.meta.url)));
const store = new EventStore(db, config.cityUrl);
const processor = new EventProcessor(store, new CityClient(config.cityUrl, config.cityKey));
const server = buildServer({
  cityKey: config.cityKey,
  saveEvent: (event) => store.save(event),
  wake: (run) => processor.wake(run),
});

await server.listen({ port: config.port, host: '0.0.0.0' });
console.log(`Listening on port ${config.port}, database: ${config.databaseUrl ? 'Postgres' : 'local folder'}`);
await processor.recover();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await server.close();
    await db.close();
    process.exit(0);
  });
}
