import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createApp } from '../../packages/gateway/src/app.js';
import { cohereProvider } from '../../packages/gateway/src/providers/cohere/index.js';
import { openaiProvider } from '../../packages/gateway/src/providers/openai/index.js';
import { postJson } from '../__helpers/gateway/post-json.js';
import {
  createProviderFixtureFetch,
  shouldUpdateFixtures,
} from '../__helpers/gateway/provider-http-fixtures.js';

const FIXTURES_DIR = join(import.meta.dirname, '__fixtures__');

function loadJsonFixture<T>(scenario: string, filename: string): T {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, scenario, filename), 'utf-8')) as T;
}

function makeOpenAIHttpFixtureApp(scenario: string) {
  const openai = openaiProvider.build({
    apiKey: 'sk-test-golden',
    fetch: createProviderFixtureFetch({
      fixturePath: join(FIXTURES_DIR, scenario, 'provider-http.json'),
      update: shouldUpdateFixtures(),
    }),
  } as never);

  return createApp({ registry: { openai } });
}

function makeCohereHttpFixtureApp(scenario: string) {
  const cohere = cohereProvider.build({
    apiKey: 'co-test-golden',
    fetch: createProviderFixtureFetch({
      fixturePath: join(FIXTURES_DIR, scenario, 'provider-http.json'),
      update: shouldUpdateFixtures(),
    }),
  } as never);

  return createApp({ registry: { cohere } });
}

const embeddingFixtureProviders = ['openai-embedding', 'cohere-embedding', 'voyage-embedding'];
const imageFixtureProviders = ['openai-image', 'replicate-image', 'fal-image'];
const m4FixtureProviders = {
  video: ['replicate-video', 'fal-video'],
  speech: ['openai-speech', 'elevenlabs-speech'],
  transcription: ['openai-transcription', 'deepgram-transcription'],
  rerank: ['cohere-rerank', 'voyage-rerank'],
};

describe('gateway M3 golden fixture coverage', () => {
  it('has embedding golden fixtures for OpenAI, Cohere, and Voyage', () => {
    for (const scenario of embeddingFixtureProviders) {
      expect(existsSync(join(FIXTURES_DIR, scenario, 'request.json'))).toBe(true);
      expect(existsSync(join(FIXTURES_DIR, scenario, 'expected-response.json'))).toBe(true);
    }
  });

  it('has image golden fixtures for OpenAI, Replicate, and Fal', () => {
    for (const scenario of imageFixtureProviders) {
      expect(existsSync(join(FIXTURES_DIR, scenario, 'request.json'))).toBe(true);
      expect(existsSync(join(FIXTURES_DIR, scenario, 'expected-response.json'))).toBe(true);
    }
  });
});

describe('gateway M4 golden fixture coverage', () => {
  for (const [modality, scenarios] of Object.entries(m4FixtureProviders)) {
    it(`has ${modality} golden fixtures for at least two providers`, () => {
      for (const scenario of scenarios) {
        expect(existsSync(join(FIXTURES_DIR, scenario, 'request.json'))).toBe(true);
        expect(existsSync(join(FIXTURES_DIR, scenario, 'expected-response.json'))).toBe(true);
      }
    });
  }

  it('has a public-domain tiny audio transcription fixture', () => {
    expect(existsSync(join(FIXTURES_DIR, 'audio', 'public-domain-tiny.wav'))).toBe(true);
    expect(existsSync(join(FIXTURES_DIR, 'audio', 'LICENSE.txt'))).toBe(true);
  });
});

describe('gateway provider HTTP golden replay', () => {
  it('replays OpenAI embeddings through the real provider package', async () => {
    const scenario = 'openai-embedding';
    const app = makeOpenAIHttpFixtureApp(scenario);
    const { status, body } = await postJson(
      app,
      '/v1/embeddings',
      loadJsonFixture(scenario, 'request.json'),
    );

    expect(status).toBe(200);
    expect(body).toEqual(loadJsonFixture(scenario, 'expected-response.json'));
  });

  it('replays OpenAI images through the real provider package', async () => {
    const scenario = 'openai-image';
    const app = makeOpenAIHttpFixtureApp(scenario);
    const { status, body } = await postJson(
      app,
      '/v1/images/generations',
      loadJsonFixture(scenario, 'request.json'),
    );

    expect(status).toBe(200);
    expect(body).toMatchObject(
      loadJsonFixture<Record<string, unknown>>(scenario, 'expected-response.json'),
    );
  });

  it('replays OpenAI speech through the real provider package', async () => {
    const scenario = 'openai-speech';
    const app = makeOpenAIHttpFixtureApp(scenario);
    const res = await app.request('/v1/audio/speech', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(loadJsonFixture(scenario, 'request.json')),
    });

    const expected = loadJsonFixture<{ contentType: string; bytes: number[] }>(
      scenario,
      'expected-response.json',
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(expected.contentType);
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual(expected.bytes);
  });

  it('replays OpenAI transcriptions through the real provider package', async () => {
    const scenario = 'openai-transcription';
    const app = makeOpenAIHttpFixtureApp(scenario);
    const request = loadJsonFixture<{ model: string; response_format: string }>(
      scenario,
      'request.json',
    );

    const form = new FormData();
    form.set('model', request.model);
    form.set('response_format', request.response_format);

    form.set(
      'file',
      new File([readFileSync(join(FIXTURES_DIR, 'audio', 'public-domain-tiny.wav'))], 'tiny.wav', {
        type: 'audio/wav',
      }),
    );

    const res = await app.request('/v1/audio/transcriptions', { method: 'POST', body: form });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(loadJsonFixture(scenario, 'expected-response.json'));
  });

  it('replays Cohere rerank through the real provider package', async () => {
    const scenario = 'cohere-rerank';
    const app = makeCohereHttpFixtureApp(scenario);
    const { status, body } = await postJson(
      app,
      '/v1/rerank',
      loadJsonFixture(scenario, 'request.json'),
    );

    expect(status).toBe(200);
    expect(body).toEqual(loadJsonFixture(scenario, 'expected-response.json'));
  });
});
