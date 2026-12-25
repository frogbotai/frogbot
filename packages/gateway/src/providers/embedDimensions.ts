import type { BeforeUpstreamHook } from '../hooks.js';

/**
 * Moves an embeddings request's neutral `dimensions` into `providerOptions[namespace]`, under the
 * provider's own option name. `options` returns `undefined` for a model that takes no dimensions.
 */
export function embedDimensions(
  namespace: string,
  options: (dimensions: number, model: string) => Record<string, unknown> | undefined,
): BeforeUpstreamHook {
  return ({ operation, model, providerOptions }) => {
    const unknown = providerOptions.unknown;
    if (operation !== 'embeddings' || typeof unknown?.dimensions !== 'number') return;

    const providerDimensions = options(unknown.dimensions, model);
    if (!providerDimensions) return;

    providerOptions[namespace] = { ...providerOptions[namespace], ...providerDimensions };

    delete unknown.dimensions;
  };
}
