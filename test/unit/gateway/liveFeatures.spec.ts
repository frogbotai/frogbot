import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  catalogFeatures,
  liveFeatures,
  type LiveProviderEntry,
  sweepModels,
} from '../../gateway/live/matrix.js';
import { effortValues, highestEffort, thinkingFor } from '../../gateway/live/reasoning.js';
import { liveMode } from '../../live/live.js';

const BEDROCK: LiveProviderEntry = {
  label: 'bedrock',
  provider: 'bedrock',
  keys: ['AWS_BEARER_TOKEN_BEDROCK'],
  text: { model: 'us.anthropic.claude-haiku-5-5' },
};

describe('live features', () => {
  it('derives a Claude model’s features from the catalog', () => {
    expect([...liveFeatures(BEDROCK)].sort()).toEqual(
      ['cache', 'json', 'pdf', 'reasoning', 'thinking', 'tools', 'vision'].sort(),
    );
  });

  it('gives thinking only to Claude models', () => {
    expect(catalogFeatures('google/gemini-3.8-flash')).toContain('reasoning');
    expect(catalogFeatures('google/gemini-3.8-flash')).toContain('audio');
    expect(catalogFeatures('google/gemini-3.8-flash')).not.toContain('thinking');
  });

  it('drops a skipped feature', () => {
    const entry = { ...BEDROCK, text: { model: BEDROCK.text!.model, skip: { pdf: 'flaky' } } };

    expect(liveFeatures(entry).has('pdf')).toBe(false);
    expect(liveFeatures(entry).has('vision')).toBe(true);
  });

  it('throws for a model missing from the catalog', () => {
    const entry = { ...BEDROCK, text: { model: 'no-such-model' } };

    expect(() => liveFeatures(entry)).toThrow('bedrock/no-such-model is not in the model catalog');
  });

  it('uses the hand list for an uncataloged provider', () => {
    const entry: LiveProviderEntry = {
      label: 'deepseek',
      provider: 'deepseek',
      keys: [],
      text: { model: 'deepseek-chat', uncataloged: 'none', features: ['tools', 'json'] },
    };

    expect([...liveFeatures(entry)]).toEqual(['tools', 'json']);
  });
});

describe('effort values', () => {
  it('reads the catalog effort option', () => {
    expect(effortValues('bedrock/us.anthropic.claude-haiku-5-5')).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
  });

  it('falls back to the gateway ladder for a budget-only model', () => {
    expect(effortValues('anthropic/claude-haiku-4-5')).toEqual(['low', 'medium', 'high']);
  });

  it('adds none for an on/off model, so the Off path runs', () => {
    expect(effortValues('google/gemma-4-26b-a4b-it')).toEqual(['none', 'low', 'medium', 'high']);
  });

  it('picks the strongest effort, never none', () => {
    expect(highestEffort(['none', 'low', 'medium', 'high', 'xhigh', 'max'])).toBe('max');
    expect(highestEffort(['none', 'high'])).toBe('high');
  });

  it('thinks adaptively only with an effort option', () => {
    expect(thinkingFor('anthropic/claude-sonnet-5')).toMatchObject({ type: 'adaptive' });
    expect(thinkingFor('anthropic/claude-haiku-4-5')).toMatchObject({ type: 'enabled' });
  });
});

describe('reasoning sweep', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('keeps Bedrock to us. and unprefixed ids and leaves out openrouter', () => {
    vi.stubEnv('E2E_PROVIDERS', 'bedrock,openrouter');

    const sweep = sweepModels();
    const models = sweep.flatMap((group) => group.models.map((model) => model.model));

    expect(sweep.map((group) => group.entry.label)).toEqual(['bedrock']);
    expect(models).toContain('bedrock/us.anthropic.claude-haiku-5-5');
    expect(models.some((model) => /^bedrock\/(global|eu|apac|jp|au)\./.test(model))).toBe(false);
  });
});

describe('liveMode', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('skips a suite with a missing key', () => {
    vi.stubEnv('RUN_E2E', '1');
    vi.stubEnv('LIVE_TEST_KEY', '');

    expect(liveMode(['LIVE_TEST_KEY'])).toEqual({ mode: 'skip', missing: ['LIVE_TEST_KEY'] });
  });

  it('fails a suite with a missing key under E2E_REQUIRE_KEYS=1', () => {
    vi.stubEnv('RUN_E2E', '1');
    vi.stubEnv('E2E_REQUIRE_KEYS', '1');
    vi.stubEnv('LIVE_TEST_KEY', '');

    expect(liveMode(['LIVE_TEST_KEY'])).toEqual({ mode: 'fail', missing: ['LIVE_TEST_KEY'] });
  });

  it('runs a suite whose keys are set', () => {
    vi.stubEnv('RUN_E2E', '1');
    vi.stubEnv('E2E_REQUIRE_KEYS', '1');
    vi.stubEnv('LIVE_TEST_KEY', 'set');

    expect(liveMode(['LIVE_TEST_KEY']).mode).toBe('run');
  });

  it('skips everything without RUN_E2E', () => {
    vi.stubEnv('RUN_E2E', '');
    vi.stubEnv('E2E_REQUIRE_KEYS', '1');

    expect(liveMode(['LIVE_TEST_KEY']).mode).toBe('skip');
  });
});
