import { fileURLToPath } from 'node:url';
import { AiClient } from './ai/ai-client.ts';
import { ModelPool } from './ai/model-pool.ts';
import { CaseDesk } from './cases/case-desk.ts';
import { CityClient } from './city/client.ts';
import { loadConfig } from './config.ts';
import { EventProcessor } from './events/processor.ts';
import { buildServer } from './server.ts';
import { CaseStore } from './store/case-store.ts';
import { openDatabase } from './store/database.ts';
import { EventStore } from './store/event-store.ts';

const config = loadConfig();
const db = await openDatabase(config.databaseUrl, fileURLToPath(new URL('../../.data/postgres', import.meta.url)));
const store = new EventStore(db, config.cityUrl);
const city = new CityClient(config.cityUrl, config.cityKey);
const ai = new AiClient(db, new ModelPool({ gemini: config.geminiKeys, groq: config.groqKeys }));
const processor = new EventProcessor(store, city, new CaseDesk(new CaseStore(db), city, ai));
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
