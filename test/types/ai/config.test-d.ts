import type { AgentConfig, AIConfig } from 'frogbot';

const config = {
  providers: { openai: true },
  routers: { judge: { model: 'openai/gpt-6-luna' } },
  defaultModel: 'judge',
} satisfies AIConfig;

void config;

const withTranscriptionModel = {
  providers: { openai: true },
  transcriptionModel: 'openai/gpt-4o-mini-transcribe',
} satisfies AIConfig;

void withTranscriptionModel;

const withUnknownTranscriptionModel: AIConfig = {
  providers: { openai: true },
  // @ts-expect-error `transcriptionModel` accepts configured model IDs only.
  transcriptionModel: 'future/model',
};

void withUnknownTranscriptionModel;

const withSpeechModel = {
  providers: { mistral: true },
  speechModel: 'groq/canopylabs/orpheus-v1-english',
  speechVoice: 'nova',
} satisfies AIConfig;

void withSpeechModel;

const withUnknownSpeechModel: AIConfig = {
  providers: { mistral: true },
  // @ts-expect-error `speechModel` accepts configured model IDs only.
  speechModel: 'future/model',
};

void withUnknownSpeechModel;

const withDefaultRouter: AIConfig = {
  providers: { openai: true },
  routers: { judge: { model: 'openai/gpt-6-luna' } },
  // @ts-expect-error `defaultRouter` was removed; use `defaultModel`.
  defaultRouter: 'judge',
};

void withDefaultRouter;

const withPdfInput = {
  providers: {
    local: {
      type: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      models: [
        {
          id: 'reader',
          mode: 'chat',
          modalities: { input: ['text', 'image', 'pdf'], output: ['text'] },
        },
      ],
    },
  },
} satisfies AIConfig;

void withPdfInput;

const withFileInput: AIConfig = {
  providers: {
    local: {
      type: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      models: [
        {
          id: 'reader',
          mode: 'chat',
          // @ts-expect-error `'file'` was renamed to `'pdf'`.
          modalities: { input: ['text', 'file'], output: ['text'] },
        },
      ],
    },
  },
};

void withFileInput;

const allowlistFromEnv = {
  providers: { anthropic: { models: ['claude-opus-5-5', 'claude-sonnet-5-5'] } },
} satisfies AIConfig;

void allowlistFromEnv;

declare module 'frogbot' {
  export interface GeneratedTypes {
    agents: { engineer: unknown; developer: unknown };
  }
}

const coordinators: AgentConfig['coordinator'][] = [
  ['developer'],
  { agents: ['developer'], maxActive: 2, maxWakes: 3 },
  // @ts-expect-error `developre` isn't one of the app's agents.
  ['developre'],
  // @ts-expect-error The object form checks the same slugs.
  { agents: ['developre'] },
  // @ts-expect-error A coordinator names the agents it may start.
  true,
];

void coordinators;
