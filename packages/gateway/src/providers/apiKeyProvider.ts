type ApiKeyConfig<TSettings> = Omit<TSettings, 'apiKey' | 'fetch'> & { apiKey?: string };

export function apiKeyProvider<TSettings extends object, TInstance>(
  create: (settings?: TSettings) => TInstance,
  apiKeyVar: string,
  baseURLVar?: string,
) {
  return {
    credentials: [{ apiKey: apiKeyVar }],
    envVars: baseURLVar ? [apiKeyVar, baseURLVar] : [apiKeyVar],
    fromEnv: (env: NodeJS.ProcessEnv) => {
      const apiKey = env[apiKeyVar];
      if (!apiKey) return undefined;

      const baseURL = baseURLVar && env[baseURLVar];

      return { apiKey, ...(baseURL && { baseURL }) };
    },
    build: create as (config: ApiKeyConfig<TSettings>) => TInstance,
  };
}
