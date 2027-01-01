import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Database } from '../store/database.ts';
import { redactPhones } from '../privacy/redact.ts';
import type { ModelPool, Slot } from './model-pool.ts';
import type { Care } from './models.ts';
import { callModel, ProviderError, type AiFile, type AiReply, type AiRequest } from './providers.ts';

const ATTEMPT_TIMEOUT_MS = 12_000;
const TOTAL_BUDGET_MS = 45_000;
const MAX_ATTEMPTS = 8;

/** Every model failed, or none gave an answer we can trust. The caller must have a safe plan without AI. */
export class AiUnavailableError extends Error {}

export interface Question<T> {
  task: string;
  care: Care;
  system: string;
  input: object;
  answer: z.ZodType<T>;
  /** Checks the answer against our facts. Returns the problems found. */
  findProblems?: (answer: T) => string[];
  files?: AiFile[];
  /** `null` when the question belongs to no run, such as reading a bank document. */
  runId: number | null;
  messageId: string | null;
}

/** The only door to the AI: redacts, calls, checks the format and the facts, retries, and records the cost. */
export class AiClient {
  private readonly db: Database;
  private readonly pool: ModelPool;

  constructor(db: Database, pool: ModelPool) {
    this.db = db;
    this.pool = pool;
  }

  async ask<T>(question: Question<T>): Promise<T> {
    const request: AiRequest = {
      system: question.system,
      input: JSON.stringify(redactPhones(question.input), null, 1),
      jsonSchema: z.toJSONSchema(question.answer),
      files: question.files ?? [],
    };
    const hash = hashOf(request);
    const saved = await this.savedAnswer(question, hash);
    if (saved) return saved;

    const deadline = Date.now() + TOTAL_BUDGET_MS;
    let problems: string[] = [];
    let wrongAnswers = 0;
    for (let attempt = 0; attempt < MAX_ATTEMPTS && Date.now() < deadline && wrongAnswers < 3; attempt++) {
      const slot = this.pool.next(question.care, request.files.length > 0);
      if (!slot) break;
      const reply = await this.tryOnce(question, slot, withCorrections(request, problems));
      if (!reply) continue;
      const checked = check(question, reply.text);
      await this.record(question, slot, reply, checked.problems, checked.answer ? hash : null);
      if (checked.answer) return checked.answer;
      problems = checked.problems;
      wrongAnswers++;
    }
    throw new AiUnavailableError(problems.length ? `Answer failed our checks: ${problems.join('; ')}` : 'No AI model answered');
  }

  private async tryOnce<T>(question: Question<T>, slot: Slot, request: AiRequest): Promise<(AiReply & { ms: number }) | null> {
    const started = Date.now();
    try {
      const reply = await callModel(slot.model, slot.key, request, ATTEMPT_TIMEOUT_MS);
      return { ...reply, ms: Date.now() - started };
    } catch (error) {
      const failure = error instanceof ProviderError ? error : new ProviderError(null, String(error));
      this.pool.rest(slot, failure);
      await this.record(question, slot, { text: '', inputTokens: 0, outputTokens: 0, ms: Date.now() - started }, [failure.message], null);
      return null;
    }
  }

  /** After a restart the same question comes again. A saved answer costs nothing. */
  private async savedAnswer<T>(question: Question<T>, hash: string): Promise<T | null> {
    const rows = await this.db.query(
      'SELECT answer FROM ai_calls WHERE run_id IS NOT DISTINCT FROM $1 AND message_id IS NOT DISTINCT FROM $2 AND request_hash = $3 LIMIT 1',
      [question.runId, question.messageId, hash]);
    return rows[0] ? check(question, rows[0].answer).answer : null;
  }

  private async record<T>(
    question: Question<T>, slot: Slot, reply: AiReply & { ms: number }, problems: string[], hash: string | null,
  ): Promise<void> {
    const { model, keyNumber } = slot;
    const cost = (reply.inputTokens * model.inputPrice + reply.outputTokens * model.outputPrice) / 1_000_000;
    await this.db.query(
      `INSERT INTO ai_calls (run_id, message_id, task, model, key_number, input_tokens, output_tokens, cost_usd, ms, request_hash, answer, problems)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [question.runId, question.messageId, question.task, model.name, keyNumber, reply.inputTokens, reply.outputTokens,
        cost, reply.ms, hash, redactPhones(reply.text), JSON.stringify(redactPhones(problems))]);
  }
}

function check<T>(question: Question<T>, text: string): { answer: T | null; problems: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { answer: null, problems: ['The answer was not valid JSON'] };
  }
  const parsed = question.answer.safeParse(json);
  if (!parsed.success) {
    return { answer: null, problems: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) };
  }
  const problems = question.findProblems?.(parsed.data) ?? [];
  return { answer: problems.length ? null : parsed.data, problems };
}

function withCorrections(request: AiRequest, problems: string[]): AiRequest {
  if (problems.length === 0) return request;
  return { ...request, input: `${request.input}\n\nYour last answer had these problems. Correct them:\n- ${problems.join('\n- ')}` };
}

function hashOf(request: AiRequest): string {
  const { files, ...words } = request;
  return createHash('sha256').update(JSON.stringify([words, files.map((file) => file.id)])).digest('hex');
}
