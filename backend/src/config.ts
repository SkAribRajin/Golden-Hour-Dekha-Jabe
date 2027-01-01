/** Settings from the environment. Missing required settings stop the server at once. */
export interface Config {
  port: number;
  cityUrl: string;
  cityKey: string;
  databaseUrl: string | null;
  geminiKeys: string[];
  /** Paid, so it is used only when Gemini is busy. Without a key it is skipped. */
  claudeKeys: string[];
  groqKeys: string[];
  /** The portal's admin. Without both settings nobody can sign in as admin. */
  admin: { email: string; password: string } | null;
  /** Online the site uses https, so the session cookie is sent only over https. */
  isOnline: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT || 9000),
    cityUrl: required(env, 'CITY_URL').replace(/\/+$/, ''),
    cityKey: required(env, 'CITY_KEY'),
    databaseUrl: env.DATABASE_URL || null,
    geminiKeys: numbered(env, 'GEMINI_API_KEY_'),
    claudeKeys: numbered(env, 'ANTHROPIC_API_KEY'),
    groqKeys: numbered(env, 'GROQ_API_KEY_'),
    admin: env.ADMIN_EMAIL && env.ADMIN_PASSWORD ? { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD } : null,
    isOnline: env.NODE_ENV === 'production',
  };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Setting ${name} is missing. Add it to .env or the host's settings.`);
  return value;
}

/** All filled settings such as GEMINI_API_KEY_1, GEMINI_API_KEY_2, in order. */
function numbered(env: NodeJS.ProcessEnv, prefix: string): string[] {
  return Object.keys(env)
    .filter((name) => name.startsWith(prefix) && env[name])
    .sort()
    .map((name) => env[name]!);
}
