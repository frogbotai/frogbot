import { Hono } from 'hono';

import { openAIErrorHandler } from '../../errors/errorHandler.js';
import type { ModelCatalog, ModelCatalogEntry } from '../../providers/catalog.js';
import {
  canonicalizeModelId,
  type ProviderModelAllowlists,
  type ProviderRegistry,
} from '../../providers/registry.js';

export type ModelsRouteContext = {
  registry: ProviderRegistry;
  catalog?: ModelCatalog;
  allowlists?: ProviderModelAllowlists;
};

type OpenAIModelObject = {
  id: string;
  object: 'model';
  created: number;
  owned_by: string;
};

function toOpenAIModelObject(entry: ModelCatalogEntry): OpenAIModelObject {
  return {
    id: entry.id,
    object: 'model',
    created: entry.created ? Math.floor(Date.parse(entry.created) / 1000) : 0,
    owned_by: entry.providers[0] ?? 'unknown',
  };
}

export function modelsRoute(ctx: ModelsRouteContext) {
  const app = new Hono();

  app.get('/models', (c) => {
    const isConfigured = (name: string) => ctx.registry[name as keyof ProviderRegistry] != null;
    const isAvailable = (entry: ModelCatalogEntry) =>
      entry.providers.some((provider) => {
        if (!isConfigured(provider)) return false;
        const allowlist = ctx.allowlists?.get(provider);

        return !allowlist || allowlist.has(canonicalizeModelId(entry.id));
      });

    const data = Array.from(ctx.catalog?.values() ?? [])
      .filter(isAvailable)
      .map(toOpenAIModelObject);

    return c.json({ object: 'list' as const, data });
  });

  app.onError(openAIErrorHandler);

  return app;
}
