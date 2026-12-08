import type { ProviderRegistry } from './registry.js';

/** Maps a model name a client sends (`claude-haiku-4-5`, `fast`) to a `provider/model` ID. */
export type ModelAliases = Readonly<Record<string, string>>;

export type ResolveModelAliasArgs = {
  model: string;
  aliases?: ModelAliases;
  registry?: ProviderRegistry;
};

/**
 * The `provider/model` ID a requested model name stands for: an alias wins, then a bare
 * `claude-*` name goes to `anthropic` when that provider is configured. Anything else is
 * returned unchanged.
 */
export function resolveModelAlias({ model, aliases, registry }: ResolveModelAliasArgs): string {
  const alias = aliases && Object.hasOwn(aliases, model) ? aliases[model] : undefined;
  if (alias) return alias;

  if (
    !model.includes('/') &&
    model.startsWith('claude-') &&
    registry &&
    Object.hasOwn(registry, 'anthropic') &&
    registry.anthropic != null
  ) {
    return `anthropic/${model}`;
  }

  return model;
}
