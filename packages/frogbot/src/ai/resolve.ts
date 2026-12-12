import type { RouterConfig, SanitizedAIConfig } from './types.js';

export function resolveModel(input: string, config: SanitizedAIConfig): string {
  const routerConfig = config.routers[input];
  if (routerConfig) return routerConfig.model;

  return input;
}

/** `ai.routers` as the gateway's model aliases: each slug mapped to its model ID. */
export function routerAliases(
  routers: Record<string, RouterConfig> | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(routers ?? {}).map(([slug, { model }]) => [slug, model]),
  );
}
