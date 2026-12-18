import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { DEFAULT_MODEL_CATALOG } from '../../../packages/gateway/src/providers/catalog.data.js';
import { providers } from '../../../packages/gateway/src/providers/registry.js';
import {
  catalogId,
  LIVE_EXCLUDED,
  LIVE_MATRIX,
  liveFeatures,
  providerCataloged,
} from '../../gateway/live/matrix.js';

function chatProviders(): string[] {
  const found = new Set<string>();

  for (const model of DEFAULT_MODEL_CATALOG.values()) {
    const provider = model.id.split('/')[0];

    if (
      model.status !== 'deprecated' &&
      model.operations.includes('chat.completions') &&
      Object.hasOwn(providers, provider)
    ) {
      found.add(provider);
    }
  }

  return [...found].sort();
}

describe('live matrix coverage', () => {
  it('tests or excludes every provider with a catalog chat model', () => {
    const covered = new Set<string>(
      LIVE_MATRIX.filter((entry) => entry.text).map((entry) => entry.provider ?? entry.label),
    );

    const untested = chatProviders().filter(
      (provider) => !covered.has(provider) && !Object.hasOwn(LIVE_EXCLUDED, provider),
    );

    expect(untested, 'add a LIVE_MATRIX entry or a LIVE_EXCLUDED reason').toEqual([]);
  });

  it('excludes only providers that have no text entry', () => {
    const tested = new Set<string>(
      LIVE_MATRIX.filter((entry) => entry.text).map((entry) => entry.provider ?? entry.label),
    );

    expect(Object.keys(LIVE_EXCLUDED).filter((provider) => tested.has(provider))).toEqual([]);
  });

  it('resolves every text model and reasoning model in the catalog', () => {
    for (const entry of LIVE_MATRIX) {
      if (!entry.text) continue;

      expect(() => liveFeatures(entry), entry.label).not.toThrow();

      for (const model of entry.reasoningModels ?? []) {
        expect(DEFAULT_MODEL_CATALOG.has(catalogId(entry, model)), model).toBe(true);
      }
    }
  });

  it('hand-lists features only for providers the catalog lacks', () => {
    for (const entry of LIVE_MATRIX) {
      const text = entry.text;

      if (!text) continue;

      const handListed = text.uncataloged !== undefined || text.features !== undefined;

      expect(handListed, `${entry.label}: uncataloged and features go together`).toBe(
        text.uncataloged !== undefined && text.features !== undefined,
      );

      if (handListed) {
        expect(providerCataloged(entry.provider ?? entry.label), entry.label).toBe(false);
      }
    }
  });

  it('passes every matrix key to the live workflow', () => {
    const workflow = readFileSync(
      new URL('../../../.github/workflows/live.yml', import.meta.url),
      'utf8',
    );

    const keys = [...new Set(LIVE_MATRIX.flatMap((entry) => entry.keys))];

    expect(keys.filter((key) => !workflow.includes(`secrets.${key} }}`))).toEqual([]);
  });
});
