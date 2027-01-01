export type Provider = 'gemini' | 'claude' | 'groq';

export interface Model {
  name: string;
  provider: Provider;
  readsFiles: boolean;
  /** List price in US dollars for a million tokens. Gemini and Groq run on free plans, so this is what a paying bank would spend. */
  inputPrice: number;
  outputPrice: number;
}

const LITE: Model = { name: 'gemini-3.5-flash-lite', provider: 'gemini', readsFiles: true, inputPrice: 0.3, outputPrice: 2.5 };
const OLD_LITE: Model = { name: 'gemini-3.1-flash-lite', provider: 'gemini', readsFiles: true, inputPrice: 0.25, outputPrice: 1.5 };
const HAIKU: Model = { name: 'claude-haiku-5-5', provider: 'claude', readsFiles: true, inputPrice: 0.1, outputPrice: 0.5 };
const GROQ: Model = { name: 'openai/gpt-oss-120b', provider: 'groq', readsFiles: false, inputPrice: 0.15, outputPrice: 0.6 };

/**
 * Measured on 1 January 2027 with real judging requests: LITE and GROQ answered in 2 to 3 seconds with sound decisions,
 * and gemini-3.8-flash took 20 to 45. Stolen money moves in minutes, so we don't use that one.
 * HAIKU is the first backup: it runs at another company and, unlike GROQ, reads scanned files.
 */
export const MODELS_BY_CARE = {
  quick: [LITE, HAIKU, OLD_LITE, GROQ],
  careful: [LITE, HAIKU, GROQ, OLD_LITE],
} as const satisfies Record<string, readonly Model[]>;

export type Care = keyof typeof MODELS_BY_CARE;
