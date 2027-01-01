export type Provider = 'gemini' | 'groq';

export interface Model {
  name: string;
  provider: Provider;
  readsFiles: boolean;
  /** List price in US dollars for a million tokens. We use free plans, so this is what a paying bank would spend. */
  inputPrice: number;
  outputPrice: number;
}

const FLASH: Model = { name: 'gemini-3.8-flash', provider: 'gemini', readsFiles: true, inputPrice: 1.5, outputPrice: 7.5 };
const LITE: Model = { name: 'gemini-3.5-flash-lite', provider: 'gemini', readsFiles: true, inputPrice: 0.3, outputPrice: 2.5 };
const OLD_LITE: Model = { name: 'gemini-3.1-flash-lite', provider: 'gemini', readsFiles: true, inputPrice: 0.25, outputPrice: 1.5 };
const GROQ: Model = { name: 'openai/gpt-oss-120b', provider: 'groq', readsFiles: false, inputPrice: 0.15, outputPrice: 0.6 };

/**
 * Measured on 1 January 2027 with real judging requests: LITE and GROQ answered in 2 to 3 seconds with sound decisions,
 * and FLASH took 20 to 45. Stolen money moves in minutes, so FLASH is only the last resort.
 */
export const MODELS_BY_CARE = {
  quick: [LITE, OLD_LITE, GROQ, FLASH],
  careful: [LITE, GROQ, OLD_LITE, FLASH],
} as const satisfies Record<string, readonly Model[]>;

export type Care = keyof typeof MODELS_BY_CARE;
