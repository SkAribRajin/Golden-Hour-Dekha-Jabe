/** Settings from the environment. Missing required settings stop the server at once. */
export interface Config {
  port: number;
  cityUrl: string;
  cityKey: string;
  databaseUrl: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT || 9000),
    cityUrl: required(env, 'CITY_URL').replace(/\/+$/, ''),
    cityKey: required(env, 'CITY_KEY'),
    databaseUrl: env.DATABASE_URL || null,
  };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Setting ${name} is missing. Add it to .env or the host's settings.`);
  return value;
}
