import { fileURLToPath } from 'node:url';
import { ActionRunner } from './actions/action-runner.ts';
import { AiClient } from './ai/ai-client.ts';
import { ModelPool } from './ai/model-pool.ts';
import { CaseDesk } from './cases/case-desk.ts';
import { CityClient } from './city/client.ts';
import { loadConfig } from './config.ts';
import { DocumentLibrary } from './documents/library.ts';
import { RuleCards } from './documents/rule-cards.ts';
import { NewsDesk } from './events/news-desk.ts';
import { EventProcessor } from './events/processor.ts';
import { AccountStore } from './portal/account-store.ts';
import { portal } from './portal/portal.ts';
import { site } from './portal/site.ts';
import { RunContexts } from './runs/run-context.ts';
import { buildServer } from './server.ts';
import { CaseStore } from './store/case-store.ts';
import { CorrectionStore } from './store/correction-store.ts';
import { openDatabase } from './store/database.ts';
import { EventStore } from './store/event-store.ts';
import { FreezeStore } from './store/freeze-store.ts';

const PREPARE_AGAIN_MS = 30_000;

const config = loadConfig();
const db = await openDatabase(config.databaseUrl, fileURLToPath(new URL('../../.data/postgres', import.meta.url)));
const city = new CityClient(config.cityUrl, config.cityKey);
const ai = new AiClient(db, new ModelPool({ gemini: config.geminiKeys, claude: config.claudeKeys, groq: config.groqKeys }));
const events = new EventStore(db, config.cityUrl);
const cases = new CaseStore(db);
const freezes = new FreezeStore(db);
const corrections = new CorrectionStore(db);
const actions = new ActionRunner(db, city);
const library = new DocumentLibrary(db, city, ai);
const rules = new RuleCards(db, library, ai);
const contexts = new RunContexts(city, events);
const desk = new CaseDesk({ corrections, cases, freezes, actions, city, ai, library, rules }, contexts);
const processor = new EventProcessor(events, city, desk, new NewsDesk({ actions, cases, freezes, library, rules, contexts }));

const server = buildServer({
  cityKey: config.cityKey,
  saveEvent: (event) => events.save(event),
  wake: (run) => processor.wake(run),
});
const accounts = new AccountStore(db);
if (config.admin) await accounts.saveAdmin(config.admin.email, config.admin.password);
await server.register(portal(db, accounts, corrections, config.isOnline, (bank) => rules.forBank(bank, null, new Date())), { prefix: '/api' });
await site(server);
await server.listen({ port: config.port, host: '0.0.0.0' });
console.log(`Listening on port ${config.port}, database: ${config.databaseUrl ? 'Postgres' : 'local folder'}`);

void prepareDocuments();
await processor.recover();
processor.keepCatchingUp();

/** Without the bank documents no freeze is possible, so we try until the city and the AI answer. */
async function prepareDocuments(): Promise<void> {
  for (;;) {
    try {
      await library.prepare();
      await rules.prepareAll();
      return console.log('Bank documents and rule cards are ready');
    } catch (error) {
      console.error('Could not prepare the bank documents, trying again:', (error as Error).message);
      await new Promise((resolve) => setTimeout(resolve, PREPARE_AGAIN_MS));
    }
  }
}

// One forgotten error must not stop every case that is being worked on.
process.on('unhandledRejection', (error) => console.error('Unexpected error:', error instanceof Error ? error.message : error));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
