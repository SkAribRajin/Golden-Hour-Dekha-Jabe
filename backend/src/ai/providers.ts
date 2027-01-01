import type { Model } from './models.ts';

export interface AiFile {
  id: string;
  pdfBase64: string;
}

export interface AiRequest {
  system: string;
  input: string;
  jsonSchema: object;
  files: AiFile[];
}

export interface AiReply {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

/** A provider refused or failed. `status` is null when no answer came in time. */
export class ProviderError extends Error {
  readonly status: number | null;
  readonly dailyLimit: boolean;

  constructor(status: number | null, message: string, dailyLimit = false) {
    super(message);
    this.status = status;
    this.dailyLimit = dailyLimit;
  }
}

const CALLS = { gemini: callGemini, claude: callClaude, groq: callGroq };

export function callModel(model: Model, key: string, request: AiRequest, timeoutMs: number): Promise<AiReply> {
  return CALLS[model.provider](model, key, request, timeoutMs);
}

async function callGemini(model: Model, key: string, request: AiRequest, timeoutMs: number): Promise<AiReply> {
  const files = request.files.flatMap((file) => [
    { text: `File ${file.id}:` },
    { inlineData: { mimeType: 'application/pdf', data: file.pdfBase64 } },
  ]);
  const data = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${model.name}:generateContent`,
    { 'x-goog-api-key': key },
    {
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: 'user', parts: [{ text: request.input }, ...files] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: request.jsonSchema,
        thinkingConfig: { thinkingLevel: 'low' },
      },
    },
    timeoutMs,
  );
  const parts: { text?: string; thought?: boolean }[] = data.candidates?.[0]?.content?.parts ?? [];
  const usage = data.usageMetadata ?? {};
  return {
    text: parts.filter((part) => !part.thought).map((part) => part.text ?? '').join(''),
    inputTokens: usage.promptTokenCount ?? 0,
    outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
  };
}

/** Claude's thinking counts as output, so this leaves room for both. */
const CLAUDE_MAX_TOKENS = 6000;

async function callClaude(model: Model, key: string, request: AiRequest, timeoutMs: number): Promise<AiReply> {
  const files = request.files.flatMap((file) => [
    { type: 'text', text: `File ${file.id}:` },
    { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.pdfBase64 } },
  ]);
  const data = await post(
    'https://api.anthropic.com/v1/messages',
    { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    {
      model: model.name,
      max_tokens: CLAUDE_MAX_TOKENS,
      output_config: { effort: 'low' },
      system: withSchema(request),
      messages: [{ role: 'user', content: [...files, { type: 'text', text: request.input }] }],
    },
    timeoutMs,
  );
  if (data.stop_reason === 'refusal') throw new ProviderError(null, 'The model refused to answer');
  const parts: { type: string; text?: string }[] = data.content ?? [];
  const text = parts.filter((part) => part.type === 'text').map((part) => part.text ?? '').join('');
  return {
    // The JSON may come inside a code block.
    text: text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1),
    inputTokens: data.usage?.input_tokens ?? 0,
    outputTokens: data.usage?.output_tokens ?? 0,
  };
}

function withSchema(request: AiRequest): string {
  return `${request.system}\n\nAnswer only with JSON that fits this schema:\n${JSON.stringify(request.jsonSchema)}`;
}

async function callGroq(model: Model, key: string, request: AiRequest, timeoutMs: number): Promise<AiReply> {
  const data = await post(
    'https://api.groq.com/openai/v1/chat/completions',
    { authorization: `Bearer ${key}` },
    {
      model: model.name,
      messages: [
        { role: 'system', content: withSchema(request) },
        { role: 'user', content: request.input },
      ],
      response_format: { type: 'json_object' },
    },
    timeoutMs,
  );
  return {
    text: data.choices?.[0]?.message?.content ?? '',
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
  };
}

async function post(url: string, headers: Record<string, string>, body: object, timeoutMs: number): Promise<any> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    throw new ProviderError(null, `no answer: ${(error as Error).name}`);
  }
  if (!response.ok) {
    throw new ProviderError(response.status, text.replace(/\s+/g, ' ').slice(0, 200), /per.?day/i.test(text));
  }
  return JSON.parse(text);
}
