import { defineModelCatalog, type ModelCatalog, presetFor } from './catalog.js';

const model = presetFor<string>();

export const DEFAULT_MODEL_CATALOG: ModelCatalog = defineModelCatalog(
  model('anthropic/claude-fable-5', {
    name: 'Claude Fable 5',
    created: '2026-06-07',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-fable-5-1', {
    name: 'Claude Fable 5.1',
    created: '2026-09-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 0.25,
      cache_write: 12.5,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-fable-5-2', {
    name: 'Claude Fable 5.2',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.2,
      cache_write: 10,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-haiku-4-5', {
    name: 'Claude Haiku 4.5 (latest)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
      cache_write: 1.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-haiku-4-5-20251001', {
    name: 'Claude Haiku 4.5',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
      cache_write: 1.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-haiku-5-5', {
    name: 'Claude Haiku 5.5',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-4-5', {
    name: 'Claude Opus 4.5 (latest)',
    created: '2025-11-24',
    knowledge: '2025-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-4-5-20251101', {
    name: 'Claude Opus 4.5',
    created: '2025-11-24',
    knowledge: '2025-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-4-6', {
    name: 'Claude Opus 4.6',
    created: '2026-02-04',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-4-7', {
    name: 'Claude Opus 4.7',
    created: '2026-04-14',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-4-8', {
    name: 'Claude Opus 4.8',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-5', {
    name: 'Claude Opus 5',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-5-5', {
    name: 'Claude Opus 5.5',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-opus-5-6', {
    name: 'Claude Opus 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-sonnet-4-6', {
    name: 'Claude Sonnet 4.6',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-sonnet-5', {
    name: 'Claude Sonnet 5',
    created: '2026-06-29',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['anthropic'],
  }),
  model('anthropic/claude-sonnet-5-6', {
    name: 'Claude Sonnet 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['anthropic'],
  }),
  model('bedrock/amazon.nova-lite-v1:0', {
    name: 'Nova Lite',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.06,
      output: 0.24,
      cache_read: 0.015,
      cache_write: 0,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/amazon.nova-micro-v1:0', {
    name: 'Nova Micro',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 10000,
    },
    cost: {
      input: 0.035,
      output: 0.14,
      cache_read: 0.00875,
      cache_write: 0,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/amazon.nova-pro-v1:0', {
    name: 'Nova Pro',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.8,
      output: 3.2,
      cache_read: 0.2,
      cache_write: 0,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-fable-5', {
    name: 'Claude Fable 5',
    created: '2026-06-09',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 11,
      output: 55,
      cache_read: 1.1,
      cache_write: 13.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-fable-5-1', {
    name: 'Claude Fable 5.1',
    created: '2026-09-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 11,
      output: 55,
      cache_read: 0.275,
      cache_write: 13.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-fable-5-2', {
    name: 'Claude Fable 5.2',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8.8,
      output: 44,
      cache_read: 0.22,
      cache_write: 11,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-haiku-4-5-20251001-v1:0', {
    name: 'Claude Haiku 4.5',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.11,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-opus-4-1-20250805-v1:0', {
    name: 'Claude Opus 4.1',
    created: '2025-08-05',
    knowledge: '2025-03-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 32000,
    },
    cost: {
      input: 15,
      output: 75,
      cache_read: 1.5,
      cache_write: 18.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-opus-4-5-20251101-v1:0', {
    name: 'Claude Opus 4.5',
    created: '2025-11-24',
    knowledge: '2025-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-opus-4-6-v1', {
    name: 'Claude Opus 4.6',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-opus-4-7', {
    name: 'Claude Opus 4.7',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-opus-4-8', {
    name: 'Claude Opus 4.8',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-opus-5', {
    name: 'Claude Opus 5',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-opus-5-5', {
    name: 'Claude Opus 5.5',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-sonnet-4-5-20250929-v1:0', {
    name: 'Claude Sonnet 4.5',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-sonnet-4-6', {
    name: 'Claude Sonnet 4.6',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-sonnet-5', {
    name: 'Claude Sonnet 5',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/anthropic.claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/apac.amazon.nova-lite-v1:0', {
    name: 'Nova Lite (APAC)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.063,
      output: 0.252,
      cache_read: 0.01575,
      cache_write: 0.063,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/apac.amazon.nova-micro-v1:0', {
    name: 'Nova Micro (APAC)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 10000,
    },
    cost: {
      input: 0.037,
      output: 0.148,
      cache_read: 0.00925,
      cache_write: 0.037,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/apac.amazon.nova-pro-v1:0', {
    name: 'Nova Pro (APAC)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.84,
      output: 3.36,
      cache_read: 0.21,
      cache_write: 0.84,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-haiku-4-5-20251001-v1:0', {
    name: 'Claude Haiku 4.5 (AU)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.11,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5 (AU)',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-opus-4-6-v1', {
    name: 'AU Anthropic Claude Opus 4.6',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-opus-4-7', {
    name: 'Claude Opus 4.7 (AU)',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-opus-4-8', {
    name: 'Claude Opus 4.8 (AU)',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-opus-5', {
    name: 'Claude Opus 5 (AU)',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-opus-5-5', {
    name: 'Claude Opus 5.5 (AU)',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-sonnet-4-5-20250929-v1:0', {
    name: 'Claude Sonnet 4.5 (AU)',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-sonnet-4-6', {
    name: 'AU Anthropic Claude Sonnet 4.6',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-sonnet-5', {
    name: 'Claude Sonnet 5 (AU)',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/au.anthropic.claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5 (AU)',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/ca.amazon.nova-lite-v1:0', {
    name: 'Nova Lite (CA)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.064,
      output: 0.256,
      cache_read: 0.016,
      cache_write: 0.064,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/ca.anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5 (Canada)',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/ca.anthropic.claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5 (Canada)',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/deepseek.r1-v1:0', {
    name: 'DeepSeek-R1',
    created: '2025-01-20',
    knowledge: '2024-07',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 32768,
    },
    cost: {
      input: 1.35,
      output: 5.4,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/deepseek.v3-v1:0', {
    name: 'DeepSeek-V3.1',
    created: '2025-08-21',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 163840,
      output: 81920,
    },
    cost: {
      input: 0.58,
      output: 1.68,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/deepseek.v3.2', {
    name: 'DeepSeek V3.2',
    created: '2025-12-01',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 163840,
      output: 81920,
    },
    cost: {
      input: 0.62,
      output: 1.85,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.amazon.nova-2-lite-v1:0', {
    name: 'Nova 2 Lite (EU)',
    created: '2025-12-02',
    knowledge: '2025-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.374,
      output: 3.157,
      cache_read: 0.0935,
      cache_write: 0.374,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.amazon.nova-lite-v1:0', {
    name: 'Nova Lite (EU)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.069,
      output: 0.276,
      cache_read: 0.01725,
      cache_write: 0.069,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.amazon.nova-micro-v1:0', {
    name: 'Nova Micro (EU)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 10000,
    },
    cost: {
      input: 0.04,
      output: 0.16,
      cache_read: 0.01,
      cache_write: 0.04,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.amazon.nova-pro-v1:0', {
    name: 'Nova Pro (EU)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.92,
      output: 3.68,
      cache_read: 0.23,
      cache_write: 0.92,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-fable-5-2', {
    name: 'Claude Fable 5.2 (EU)',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8.8,
      output: 44,
      cache_read: 0.22,
      cache_write: 11,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-haiku-4-5-20251001-v1:0', {
    name: 'Claude Haiku 4.5 (EU)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.11,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5 (EU)',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-opus-4-5-20251101-v1:0', {
    name: 'Claude Opus 4.5 (EU)',
    created: '2025-11-24',
    knowledge: '2025-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-opus-4-6-v1', {
    name: 'Claude Opus 4.6 (EU)',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-opus-4-7', {
    name: 'Claude Opus 4.7 (EU)',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-opus-4-8', {
    name: 'Claude Opus 4.8 (EU)',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-opus-5', {
    name: 'Claude Opus 5 (EU)',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-opus-5-5', {
    name: 'Claude Opus 5.5 (EU)',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-sonnet-4-5-20250929-v1:0', {
    name: 'Claude Sonnet 4.5 (EU)',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-sonnet-4-6', {
    name: 'Claude Sonnet 4.6 (EU)',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-sonnet-5', {
    name: 'Claude Sonnet 5 (EU)',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.anthropic.claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5 (EU)',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/eu.mistral.pixtral-large-2502-v1:0', {
    name: 'Pixtral Large (25.02) (EU)',
    created: '2025-04-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.amazon.ergo-1.0', {
    name: 'Ergo 1.0 (Global)',
    created: '2026-12-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1,
      output: 3,
      cache_read: 0.03,
      cache_write: 1.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.amazon.nova-2-lite-v1:0', {
    name: 'Nova 2 Lite',
    created: '2024-12-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.33,
      output: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-fable-5', {
    name: 'Claude Fable 5 (Global)',
    created: '2026-06-09',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-fable-5-1', {
    name: 'Claude Fable 5.1 (Global)',
    created: '2026-09-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 0.25,
      cache_write: 12.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-fable-5-2', {
    name: 'Claude Fable 5.2 (Global)',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.2,
      cache_write: 10,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-haiku-4-5-20251001-v1:0', {
    name: 'Claude Haiku 4.5 (Global)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
      cache_write: 1.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5 (Global)',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-opus-4-5-20251101-v1:0', {
    name: 'Claude Opus 4.5 (Global)',
    created: '2025-11-24',
    knowledge: '2025-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-opus-4-6-v1', {
    name: 'Claude Opus 4.6 (Global)',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-opus-4-7', {
    name: 'Claude Opus 4.7 (Global)',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-opus-4-8', {
    name: 'Claude Opus 4.8 (Global)',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-opus-5', {
    name: 'Claude Opus 5 (Global)',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-opus-5-5', {
    name: 'Claude Opus 5.5 (Global)',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-opus-5-6', {
    name: 'Claude Opus 5.6 (Global)',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-sonnet-4-5-20250929-v1:0', {
    name: 'Claude Sonnet 4.5 (Global)',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-sonnet-4-6', {
    name: 'Claude Sonnet 4.6 (Global)',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-sonnet-5', {
    name: 'Claude Sonnet 5 (Global)',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5 (Global)',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.anthropic.claude-sonnet-5-6', {
    name: 'Claude Sonnet 5.6 (Global)',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.moonshotai.kimi-k3', {
    name: 'Kimi K3 (Global)',
    created: '2026-07-16',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 128000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.moonshotai.kimi-k3.1', {
    name: 'Kimi K3.1 Pro Highspeed (Global)',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-5.6-luna', {
    name: 'GPT-5.6 Luna (Global)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.2,
      cache_read: 0.02,
      cache_write: 0.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-5.6-sol', {
    name: 'GPT-5.6 Sol (Global)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-5.6-terra', {
    name: 'GPT-5.6 Terra (Global)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6-astra', {
    name: 'GPT-6 Astra (Global)',
    created: '2026-09-04',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6-luna', {
    name: 'GPT-6 Luna (Global)',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6-sol', {
    name: 'GPT-6 Sol (Global)',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6.1-sol', {
    name: 'GPT-6.1 Sol (Global)',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6.1-terra', {
    name: 'GPT-6.1 Terra (Global)',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.05,
      cache_write: 1.25,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6.2-astra', {
    name: 'GPT-6.2 Astra (Global)',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6.2-sol', {
    name: 'GPT-6.2 Sol (Global)',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.openai.gpt-6.3-astra', {
    name: 'GPT-6.3 Astra (Global)',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.xai.grok-4.6', {
    name: 'Grok 4.6 (Global)',
    created: '2026-08-12',
    knowledge: '2026-02-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.xai.grok-4.7', {
    name: 'Grok 4.7 (Global)',
    created: '2026-09-21',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 524288,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.zai.glm-5.3', {
    name: 'GLM-5.3 (Global)',
    created: '2026-08-14',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 1.68,
      output: 5.28,
      cache_read: 0.312,
      cache_write: 2.1,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/global.zai.glm-5.4', {
    name: 'GLM-5.4 (Global)',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
      cache_write: 1.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/google.gemma-3-12b-it', {
    name: 'Gemma 3 12B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.09,
      output: 0.29,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/google.gemma-3-27b-it', {
    name: 'Gemma 3 27B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.23,
      output: 0.38,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/google.gemma-3-4b-it', {
    name: 'Gemma 3 4B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 4096,
    },
    cost: {
      input: 0.04,
      output: 0.08,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/google.gemma-4-26b-a4b', {
    name: 'Gemma 4 26B A4B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.13,
      output: 0.4,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/google.gemma-4-31b', {
    name: 'Gemma 4 31B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.14,
      output: 0.4,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/google.gemma-4-e2b', {
    name: 'Gemma 4 E2B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.04,
      output: 0.08,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.anthropic.claude-haiku-4-5-20251001-v1:0', {
    name: 'Claude Haiku 4.5 (India)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.11,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5 (India)',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.anthropic.claude-opus-5', {
    name: 'Claude Opus 5 (India)',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.anthropic.claude-sonnet-5', {
    name: 'Claude Sonnet 5 (India)',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.anthropic.claude-sonnet-5-6', {
    name: 'Claude Sonnet 5.6 (India)',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.moonshotai.kimi-k3', {
    name: 'Kimi K3 (India)',
    created: '2026-07-16',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 128000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.moonshotai.kimi-k3.1', {
    name: 'Kimi K3.1 Pro Highspeed (India)',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.openai.gpt-5.6-luna', {
    name: 'GPT-5.6 Luna (India)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.22,
      output: 1.32,
      cache_read: 0.022,
      cache_write: 0.275,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/in.openai.gpt-5.6-terra', {
    name: 'GPT-5.6 Terra (India)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 13.2,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.amazon.nova-2-lite-v1:0', {
    name: 'Nova 2 Lite (JP)',
    created: '2025-12-02',
    knowledge: '2025-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.396,
      output: 3.311,
      cache_read: 0.099,
      cache_write: 0.396,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-haiku-4-5-20251001-v1:0', {
    name: 'Claude Haiku 4.5 (JP)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.11,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5 (JP)',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-opus-4-7', {
    name: 'Claude Opus 4.7 (JP)',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-opus-4-8', {
    name: 'Claude Opus 4.8 (JP)',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-opus-5-5', {
    name: 'Claude Opus 5.5 (JP)',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-sonnet-4-5-20250929-v1:0', {
    name: 'Claude Sonnet 4.5 (JP)',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-sonnet-4-6', {
    name: 'Claude Sonnet 4.6 (JP)',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/jp.anthropic.claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5 (JP)',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/meta.llama3-1-70b-instruct-v1:0', {
    name: 'Llama 3.1 70B Instruct',
    created: '2024-07-23',
    knowledge: '2023-12',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.72,
      output: 0.72,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/meta.llama4-maverick-17b-instruct-v1:0', {
    name: 'Llama 4 Maverick 17B Instruct',
    created: '2025-04-05',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 8192,
    },
    cost: {
      input: 0.24,
      output: 0.97,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/meta.llama4-scout-17b-instruct-v1:0', {
    name: 'Llama 4 Scout 17B Instruct',
    created: '2025-04-05',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 10000000,
      output: 8192,
    },
    cost: {
      input: 0.17,
      output: 0.66,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/minimax.minimax-m2', {
    name: 'MiniMax-M2',
    created: '2025-10-27',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 204608,
      output: 128000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/minimax.minimax-m2.1', {
    name: 'MiniMax-M2.1',
    created: '2025-12-23',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 196608,
      output: 131072,
    },
    cost: {
      input: 0.3,
      output: 1.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/minimax.minimax-m2.5', {
    name: 'MiniMax-M2.5',
    created: '2026-02-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 196608,
      output: 98304,
    },
    cost: {
      input: 0.3,
      output: 1.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.devstral-2-123b', {
    name: 'Devstral 2 123B',
    created: '2025-12-09',
    knowledge: '2025-12',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 8192,
    },
    cost: {
      input: 0.4,
      output: 2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.magistral-small-2509', {
    name: 'Magistral Small 1.2',
    created: '2025-09-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 40000,
    },
    cost: {
      input: 0.5,
      output: 1.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.ministral-3-14b-instruct', {
    name: 'Ministral 14B 3.0',
    created: '2025-12-02',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.2,
      output: 0.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.ministral-3-3b-instruct', {
    name: 'Ministral 3 3B',
    created: '2025-12-02',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 8192,
    },
    cost: {
      input: 0.1,
      output: 0.1,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.ministral-3-8b-instruct', {
    name: 'Ministral 3 8B',
    created: '2025-12-02',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.15,
      output: 0.15,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.mistral-large-3-675b-instruct', {
    name: 'Mistral Large 3',
    created: '2025-12-02',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 8192,
    },
    cost: {
      input: 0.5,
      output: 1.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.pixtral-large-2502-v1:0', {
    name: 'Pixtral Large (25.02)',
    created: '2025-04-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.voxtral-mini-3b-2507', {
    name: 'Voxtral Mini 3B 2507',
    created: '2025-07-15',
    status: 'deprecated',
    modalities: {
      input: ['text', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 4096,
    },
    cost: {
      input: 0.04,
      output: 0.04,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/mistral.voxtral-small-24b-2507', {
    name: 'Voxtral Small 24B 2507',
    created: '2025-07-15',
    status: 'deprecated',
    modalities: {
      input: ['text', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 8192,
    },
    cost: {
      input: 0.1,
      output: 0.3,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/moonshot.kimi-k2-thinking', {
    name: 'Kimi K2 Thinking',
    created: '2025-11-06',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16000,
    },
    cost: {
      input: 0.6,
      output: 2.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/moonshotai.kimi-k2.5', {
    name: 'Kimi K2.5',
    created: '2026-01-27',
    knowledge: '2025-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.6,
      output: 3,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/nvidia.nemotron-nano-12b-v2', {
    name: 'NVIDIA Nemotron Nano 12B v2 VL BF16',
    created: '2025-10-28',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.2,
      output: 0.6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/nvidia.nemotron-nano-3-30b', {
    name: 'NVIDIA Nemotron Nano 3 30B',
    created: '2025-12-15',
    knowledge: '2025-06-25',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 262144,
      output: 8192,
    },
    cost: {
      input: 0.06,
      output: 0.24,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/nvidia.nemotron-nano-9b-v2', {
    name: 'NVIDIA Nemotron Nano 9B v2',
    created: '2025-08-18',
    knowledge: '2024-09',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.06,
      output: 0.23,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/nvidia.nemotron-super-3-120b', {
    name: 'NVIDIA Nemotron 3 Super 120B A12B',
    created: '2026-03-11',
    knowledge: '2025-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.65,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-5.4', {
    name: 'GPT-5.4',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.75,
      output: 16.5,
      cache_read: 0.275,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-5.5', {
    name: 'GPT-5.5',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 33,
      cache_read: 0.55,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-5.6-luna', {
    name: 'GPT-5.6 Luna',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.22,
      output: 1.32,
      cache_read: 0.022,
      cache_write: 0.275,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-5.6-sol', {
    name: 'GPT-5.6 Sol',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 33,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-5.6-terra', {
    name: 'GPT-5.6 Terra',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 13.2,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6-astra', {
    name: 'GPT-6 Astra',
    created: '2026-09-04',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 11,
      output: 55,
      cache_read: 1.1,
      cache_write: 13.75,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6-luna', {
    name: 'GPT-6 Luna',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6-sol', {
    name: 'GPT-6 Sol',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6.1-sol', {
    name: 'GPT-6.1 Sol',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6.1-terra', {
    name: 'GPT-6.1 Terra',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.055,
      cache_write: 1.375,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6.2-astra', {
    name: 'GPT-6.2 Astra',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8.8,
      output: 44,
      cache_read: 0.44,
      cache_write: 11,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6.2-sol', {
    name: 'GPT-6.2 Sol',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-6.3-astra', {
    name: 'GPT-6.3 Astra',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8.8,
      output: 44,
      cache_read: 0.44,
      cache_write: 11,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-oss-120b', {
    name: 'gpt-oss-120b',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-oss-120b-1:0', {
    name: 'gpt-oss-120b',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 128000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-oss-20b', {
    name: 'gpt-oss-20b',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.07,
      output: 0.3,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-oss-20b-1:0', {
    name: 'gpt-oss-20b',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 128000,
    },
    cost: {
      input: 0.07,
      output: 0.3,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-oss-safeguard-120b', {
    name: 'GPT OSS Safeguard 120B',
    created: '2025-10-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/openai.gpt-oss-safeguard-20b', {
    name: 'GPT OSS Safeguard 20B',
    created: '2025-10-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.07,
      output: 0.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/qwen.qwen3-235b-a22b-2507-v1:0', {
    name: 'Qwen3 235B-A22B Instruct 2507',
    created: '2025-07-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.22,
      output: 0.88,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/qwen.qwen3-32b-v1:0', {
    name: 'Qwen3 32B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 32768,
      output: 16384,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/qwen.qwen3-coder-30b-a3b-v1:0', {
    name: 'Qwen3-Coder 30B-A3B Instruct',
    created: '2025-07-31',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/qwen.qwen3-coder-480b-a35b-v1:0', {
    name: 'Qwen3-Coder 480B-A35B Instruct',
    created: '2025-07-23',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.45,
      output: 1.8,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/qwen.qwen3-coder-next', {
    name: 'Qwen3 Coder Next',
    created: '2026-02-03',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.5,
      output: 1.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/qwen.qwen3-next-80b-a3b', {
    name: 'Qwen3-Next 80B-A3B Instruct',
    created: '2025-09-11',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262000,
    },
    cost: {
      input: 0.15,
      output: 1.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/qwen.qwen3-vl-235b-a22b', {
    name: 'Qwen3 VL 235B A22B Instruct',
    created: '2025-09-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262000,
    },
    cost: {
      input: 0.53,
      output: 2.66,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/transcribe', {
    name: 'Amazon Transcribe',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['audio.transcriptions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 0,
      output: 0,
    },
    cost: {
      input: 0,
      output: 0,
      audio_minute: 0.024,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us-gov.openai.gpt-oss-120b-1:0', {
    name: 'gpt-oss-120b (GovCloud)',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.18,
      output: 0.72,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us-gov.openai.gpt-oss-20b-1:0', {
    name: 'gpt-oss-20b (GovCloud)',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.084,
      output: 0.36,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.amazon.ergo-1.0', {
    name: 'Ergo 1.0 (US)',
    created: '2026-12-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.1,
      output: 3.3,
      cache_read: 0.033,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.amazon.nova-2-lite-v1:0', {
    name: 'Nova 2 Lite (US)',
    created: '2025-12-02',
    knowledge: '2025-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.33,
      output: 2.75,
      cache_read: 0.0825,
      cache_write: 0,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.amazon.nova-lite-v1:0', {
    name: 'Nova Lite (US)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.06,
      output: 0.24,
      cache_read: 0.015,
      cache_write: 0,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.amazon.nova-micro-v1:0', {
    name: 'Nova Micro (US)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 10000,
    },
    cost: {
      input: 0.035,
      output: 0.14,
      cache_read: 0.00875,
      cache_write: 0,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.amazon.nova-pro-v1:0', {
    name: 'Nova Pro (US)',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 10000,
    },
    cost: {
      input: 0.8,
      output: 3.2,
      cache_read: 0.2,
      cache_write: 0,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-fable-5', {
    name: 'Claude Fable 5 (US)',
    created: '2026-06-09',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 11,
      output: 55,
      cache_read: 1.1,
      cache_write: 13.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-fable-5-1', {
    name: 'Claude Fable 5.1 (US)',
    created: '2026-09-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 11,
      output: 55,
      cache_read: 0.275,
      cache_write: 13.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-fable-5-2', {
    name: 'Claude Fable 5.2 (US)',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8.8,
      output: 44,
      cache_read: 0.22,
      cache_write: 11,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0', {
    name: 'Claude Haiku 4.5 (US)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.11,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-haiku-5-5', {
    name: 'Claude Haiku 5.5 (US)',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-4-1-20250805-v1:0', {
    name: 'Claude Opus 4.1 (US)',
    created: '2025-08-05',
    knowledge: '2025-03-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 32000,
    },
    cost: {
      input: 15,
      output: 75,
      cache_read: 1.5,
      cache_write: 18.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-4-5-20251101-v1:0', {
    name: 'Claude Opus 4.5 (US)',
    created: '2025-11-24',
    knowledge: '2025-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-4-6-v1', {
    name: 'Claude Opus 4.6 (US)',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-4-7', {
    name: 'Claude Opus 4.7 (US)',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-4-8', {
    name: 'Claude Opus 4.8 (US)',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-5', {
    name: 'Claude Opus 5 (US)',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 27.5,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-5-5', {
    name: 'Claude Opus 5.5 (US)',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-opus-5-6', {
    name: 'Claude Opus 5.6 (US)',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-sonnet-4-5-20250929-v1:0', {
    name: 'Claude Sonnet 4.5 (US)',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-sonnet-4-6', {
    name: 'Claude Sonnet 4.6 (US)',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-sonnet-5', {
    name: 'Claude Sonnet 5 (US)',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5 (US)',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.anthropic.claude-sonnet-5-6', {
    name: 'Claude Sonnet 5.6 (US)',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.deepseek.r1-v1:0', {
    name: 'DeepSeek-R1 (US)',
    created: '2025-01-20',
    knowledge: '2024-07',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 32768,
    },
    cost: {
      input: 1.35,
      output: 5.4,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.meta.llama3-1-70b-instruct-v1:0', {
    name: 'Llama 3.1 70B Instruct (US)',
    created: '2024-07-23',
    knowledge: '2023-12',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.72,
      output: 0.72,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.meta.llama3-1-8b-instruct-v1:0', {
    name: 'Llama 3.1 8B Instruct',
    created: '2024-07-23',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.22,
      output: 0.22,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.meta.llama3-3-70b-instruct-v1:0', {
    name: 'Llama 3.3 70B Instruct',
    created: '2024-12-06',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.72,
      output: 0.72,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.meta.llama4-maverick-17b-instruct-v1:0', {
    name: 'Llama 4 Maverick 17B Instruct (US)',
    created: '2025-04-05',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 8192,
    },
    cost: {
      input: 0.24,
      output: 0.97,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.meta.llama4-scout-17b-instruct-v1:0', {
    name: 'Llama 4 Scout 17B Instruct (US)',
    created: '2025-04-05',
    knowledge: '2024-08',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 10000000,
      output: 8192,
    },
    cost: {
      input: 0.17,
      output: 0.66,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.mistral.pixtral-large-2502-v1:0', {
    name: 'Pixtral Large (25.02) (US)',
    created: '2025-04-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.moonshotai.kimi-k3', {
    name: 'Kimi K3 (US)',
    created: '2026-07-16',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 128000,
    },
    cost: {
      input: 3.3,
      output: 16.5,
      cache_read: 0.33,
      cache_write: 4.125,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.moonshotai.kimi-k3.1', {
    name: 'Kimi K3.1 Pro Highspeed (US)',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 4.4,
      output: 22,
      cache_read: 0.22,
      cache_write: 5.5,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-5.4', {
    name: 'GPT-5.4 (US)',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.75,
      output: 16.5,
      cache_read: 0.275,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-5.5', {
    name: 'GPT-5.5 (US)',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 33,
      cache_read: 0.55,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-5.6-luna', {
    name: 'GPT-5.6 Luna (US)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.22,
      output: 1.32,
      cache_read: 0.022,
      cache_write: 0.275,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-5.6-sol', {
    name: 'GPT-5.6 Sol (US)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5.5,
      output: 33,
      cache_read: 0.55,
      cache_write: 6.875,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-5.6-terra', {
    name: 'GPT-5.6 Terra (US)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 13.2,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6-astra', {
    name: 'GPT-6 Astra (US)',
    created: '2026-09-04',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 11,
      output: 55,
      cache_read: 1.1,
      cache_write: 13.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6-luna', {
    name: 'GPT-6 Luna (US)',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.11,
      output: 0.55,
      cache_read: 0.011,
      cache_write: 0.1375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6-sol', {
    name: 'GPT-6 Sol (US)',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.22,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6.1-sol', {
    name: 'GPT-6.1 Sol (US)',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6.1-terra', {
    name: 'GPT-6.1 Terra (US)',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1.1,
      output: 5.5,
      cache_read: 0.055,
      cache_write: 1.375,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6.2-astra', {
    name: 'GPT-6.2 Astra (US)',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8.8,
      output: 44,
      cache_read: 0.44,
      cache_write: 11,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6.2-sol', {
    name: 'GPT-6.2 Sol (US)',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.2,
      output: 11,
      cache_read: 0.11,
      cache_write: 2.75,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.openai.gpt-6.3-astra', {
    name: 'GPT-6.3 Astra (US)',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8.8,
      output: 44,
      cache_read: 0.44,
      cache_write: 11,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.writer.palmyra-x4-v1:0', {
    name: 'Palmyra X4 (US)',
    created: '2024-10-09',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 122880,
      output: 8192,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.writer.palmyra-x5-v1:0', {
    name: 'Palmyra X5 (US)',
    created: '2025-04-28',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 1040000,
      output: 8192,
    },
    cost: {
      input: 0.6,
      output: 6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.xai.grok-4.6', {
    name: 'Grok 4.6 (US)',
    created: '2026-08-12',
    knowledge: '2026-02-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2.2,
      output: 6.6,
      cache_read: 0.55,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.xai.grok-4.7', {
    name: 'Grok 4.7 (US)',
    created: '2026-09-21',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 524288,
    },
    cost: {
      input: 2.2,
      output: 6.6,
      cache_read: 0.55,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.zai.glm-5.3', {
    name: 'GLM-5.3 (US)',
    created: '2026-08-14',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 1.848,
      output: 5.808,
      cache_read: 0.3432,
      cache_write: 2.31,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/us.zai.glm-5.4', {
    name: 'GLM-5.4 (US)',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.54,
      output: 4.84,
      cache_read: 0.286,
      cache_write: 1.925,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/writer.palmyra-vision-7b', {
    name: 'Palmyra Vision 7B',
    created: '2026-03-26',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 4096,
      output: 4096,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/writer.palmyra-x4-v1:0', {
    name: 'Palmyra X4',
    created: '2024-10-09',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 122880,
      output: 8192,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/writer.palmyra-x5-v1:0', {
    name: 'Palmyra X5',
    created: '2025-04-28',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 1040000,
      output: 8192,
    },
    cost: {
      input: 0.6,
      output: 6,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/xai.grok-4.3', {
    name: 'Grok 4.3',
    created: '2026-04-17',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/xai.grok-4.6', {
    name: 'Grok 4.6',
    created: '2026-08-12',
    knowledge: '2026-02-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2.2,
      output: 6.6,
      cache_read: 0.55,
    },
    sdk: {
      npm: '@ai-sdk/amazon-bedrock/mantle',
      api: 'https://bedrock-mantle.${AWS_REGION}.api.aws/openai/v1',
      shape: 'responses',
    },
    providers: ['bedrock'],
  }),
  model('bedrock/zai.glm-4.7', {
    name: 'GLM-4.7',
    created: '2025-12-22',
    knowledge: '2025-04',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 0.6,
      output: 2.2,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/zai.glm-4.7-flash', {
    name: 'GLM-4.7-Flash',
    created: '2026-01-19',
    knowledge: '2025-04',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 0.07,
      output: 0.4,
    },
    providers: ['bedrock'],
  }),
  model('bedrock/zai.glm-5', {
    name: 'GLM-5',
    created: '2026-02-12',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 1,
      output: 3.2,
    },
    providers: ['bedrock'],
  }),
  model('cerebras/gpt-oss-120b', {
    name: 'GPT OSS 120B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 40960,
    },
    cost: {
      input: 0.35,
      output: 0.75,
      cache_read: 0.35,
    },
    providers: ['cerebras'],
  }),
  model('cerebras/inkling-2-small', {
    name: 'Inkling 2 Small',
    created: '2026-11-05',
    knowledge: '2026-09',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 40960,
    },
    cost: {
      input: 0.19,
      output: 1.5,
      cache_read: 0.19,
    },
    providers: ['cerebras'],
  }),
  model('cerebras/qwen-3.8-27b', {
    name: 'Qwen3.8 27B',
    created: '2026-08-14',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 40960,
    },
    cost: {
      input: 0.99,
      output: 1.49,
      cache_read: 0.99,
    },
    providers: ['cerebras'],
  }),
  model('cohere/c4ai-aya-expanse-32b', {
    name: 'Aya Expanse 32B',
    created: '2024-10-24',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 0.5,
      output: 1.5,
    },
    providers: ['cohere'],
  }),
  model('cohere/c4ai-aya-vision-32b', {
    name: 'Aya Vision 32B',
    created: '2025-03-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 16000,
      output: 4000,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-a-03-2025', {
    name: 'Command A',
    created: '2025-03-13',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 8000,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-a-plus-05-2026', {
    name: 'Command A Plus',
    created: '2026-05-20',
    knowledge: '2025-04-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'budget_tokens',
          min: 1,
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 64000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-a-reasoning-08-2025', {
    name: 'Command A Reasoning',
    created: '2025-08-21',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1,
        },
      ],
      streaming: true,
    },
    context: {
      input: 256000,
      output: 32000,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-a-translate-08-2025', {
    name: 'Command A Translate',
    created: '2025-08-28',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 8000,
      output: 8000,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-a-vision-07-2025', {
    name: 'Command A Vision',
    created: '2025-07-31',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8000,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-r-08-2024', {
    name: 'Command R',
    created: '2024-08-30',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-r-plus-08-2024', {
    name: 'Command R+',
    created: '2024-08-30',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-r7b-12-2024', {
    name: 'Command R7B',
    created: '2024-12-13',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 0.0375,
      output: 0.15,
    },
    providers: ['cohere'],
  }),
  model('cohere/command-r7b-arabic-02-2025', {
    name: 'Command R7B Arabic',
    created: '2025-02-27',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 0.0375,
      output: 0.15,
    },
    providers: ['cohere'],
  }),
  model('cohere/north-mini-code-1-0', {
    name: 'North Mini Code',
    created: '2026-06-09',
    knowledge: '2025-09-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 256000,
      output: 64000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://api.cohere.ai/compatibility/v1',
    },
    providers: ['cohere'],
  }),
  model('cohere/north-mini-code-1.0', {
    name: 'North Mini Code',
    created: '2026-06-09',
    knowledge: '2025-09-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 256000,
      output: 64000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://api.cohere.ai/compatibility/v1',
    },
    providers: ['cohere'],
  }),
  model('cohere/north-small-translate-09-2026', {
    name: 'North Small Translate',
    created: '2026-09-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 32768,
      output: 16000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['cohere'],
  }),
  model('cohere/north-small-translate-1.0', {
    name: 'North Small Translate',
    created: '2026-09-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 32768,
      output: 16000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['cohere'],
  }),
  model('cohere/tiny-aya-earth', {
    name: 'Tiny Aya Earth',
    created: '2026-02-17',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 8000,
      output: 8000,
    },
    providers: ['cohere'],
  }),
  model('cohere/tiny-aya-fire', {
    name: 'Tiny Aya Fire',
    created: '2026-02-17',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 8000,
      output: 8000,
    },
    providers: ['cohere'],
  }),
  model('cohere/tiny-aya-global', {
    name: 'Tiny Aya Global',
    created: '2026-02-17',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 8000,
      output: 8000,
    },
    providers: ['cohere'],
  }),
  model('cohere/tiny-aya-water', {
    name: 'Tiny Aya Water',
    created: '2026-02-17',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 8000,
      output: 8000,
    },
    providers: ['cohere'],
  }),
  model('deepinfra/anthropic/claude-fable-5', {
    name: 'Claude Fable 5',
    created: '2026-06-09',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/ByteDance/Seed-2.0-code', {
    name: 'Seed 2.0 Code',
    created: '2026-02-14',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 131072,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/ByteDance/Seed-2.0-pro', {
    name: 'Seed 2.0 Pro',
    created: '2026-02-14',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 131072,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-R1-0528', {
    name: 'DeepSeek-R1-0528',
    created: '2025-05-28',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 32768,
    },
    cost: {
      input: 0.5,
      output: 2.15,
      cache_read: 0.35,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V3', {
    name: 'DeepSeek-V3',
    created: '2024-12-26',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 8192,
    },
    cost: {
      input: 0.32,
      output: 0.89,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V3.1', {
    name: 'DeepSeek-V3.1',
    created: '2025-08-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 8192,
    },
    cost: {
      input: 0.25,
      output: 0.95,
      cache_read: 0.13,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V3.2', {
    name: 'DeepSeek-V3.2',
    created: '2025-12-01',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 64000,
    },
    cost: {
      input: 0.26,
      output: 0.38,
      cache_read: 0.13,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4-Flash', {
    name: 'DeepSeek V4 Flash',
    created: '2026-04-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.09,
      output: 0.18,
      cache_read: 0.018,
      cache_write: 0.1125,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4-Flash-0731', {
    name: 'DeepSeek V4 Flash 0731',
    created: '2026-07-31',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.06,
      output: 0.18,
      cache_read: 0.015,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4-Flash-Vision-Exp', {
    name: 'DeepSeek V4 Flash Vision Exp',
    created: '2026-08-21',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.2156,
      output: 0.6468,
      cache_read: 0.00686,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4-Pro', {
    name: 'DeepSeek V4 Pro',
    created: '2026-04-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 1.3,
      output: 2.6,
      cache_read: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4-Pro-0813', {
    name: 'DeepSeek V4 Pro 0813',
    created: '2026-08-13',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 1.3,
      output: 2.6,
      cache_read: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4.1-Flash', {
    name: 'DeepSeek V4.1 Flash',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.14,
      output: 0.42,
      cache_read: 0.0042,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4.1-Flash-1017', {
    name: 'DeepSeek V4.1 Flash 1017',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.098,
      output: 0.294,
      cache_read: 0.00294,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/deepseek-ai/DeepSeek-V4.1-Flash-1214', {
    name: 'DeepSeek V4.1 Flash 1214',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.098,
      output: 0.294,
      cache_read: 0.00294,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/google/gemma-3-12b-it', {
    name: 'Gemma 3 12B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.05,
      output: 0.15,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/google/gemma-3-27b-it', {
    name: 'Gemma 3 27B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.08,
      output: 0.16,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/google/gemma-3-4b-it', {
    name: 'Gemma 3 4B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.05,
      output: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/google/gemma-4-26B-A4B-it', {
    name: 'Gemma 4 26B A4B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.07,
      output: 0.34,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/google/gemma-4-31B-it', {
    name: 'Gemma 4 31B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.2,
      output: 0.4,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/google/gemma-4-31B-it-turbo', {
    name: 'Gemma 4 31B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.09,
      output: 0.34,
      cache_read: 0.05,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/google/gemma-4-31B-it-Ultra', {
    name: 'Gemma 4 31B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.27,
      output: 0.76,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/inclusionAI/Ling-3.2-flash', {
    name: 'Ling 3.2 Flash',
    created: '2026-11-05',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.06,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/inclusionAI/Ling-3.3-flash', {
    name: 'Ling 3.3 Flash',
    created: '2026-12-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.06,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/inclusionAI/LingSante-3.1-air-VL', {
    name: 'LingSante 3.1 Air VL',
    created: '2026-11-19',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.12,
      output: 0.36,
      cache_read: 0.024,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/meta-llama/Llama-3.3-70B-Instruct-Turbo', {
    name: 'Llama 3.3 70B Turbo',
    created: '2024-12-06',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.1,
      output: 0.32,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/meta-llama/Llama-4-Scout-17B-16E-Instruct', {
    name: 'Llama 4 Scout 17B',
    created: '2025-04-05',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 327680,
      output: 16384,
    },
    cost: {
      input: 0.1,
      output: 0.3,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/meta-llama/Llama-Guard-4-12B', {
    name: 'Llama Guard 4 12B',
    created: '2025-04-29',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 163840,
    },
    cost: {
      input: 0.18,
      output: 0.18,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo', {
    name: 'Llama-3.1-8B-Instruct',
    created: '2024-07-23',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 4096,
    },
    cost: {
      input: 0.02,
      output: 0.04,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/meta-models/Muse-Glimmer-1.5-30B', {
    name: 'Muse Glimmer 1.5',
    created: '2026-12-18',
    knowledge: '2026-02-28',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.04,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/meta-models/Muse-Glimmer-30B', {
    name: 'Muse Glimmer 30B',
    created: '2026-08-10',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.04,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/microsoft/phi-4', {
    name: 'Phi-4',
    created: '2024-12-12',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 16384,
      output: 16384,
    },
    cost: {
      input: 0.07,
      output: 0.14,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/MiniMaxAI/MiniMax-M3', {
    name: 'MiniMax-M3',
    created: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 131072,
    },
    cost: {
      input: 0.28,
      output: 1.1,
      cache_read: 0.056,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/mistralai/Mistral-Nemo-Instruct-2407', {
    name: 'Mistral Nemo',
    created: '2024-07-18',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 128000,
    },
    cost: {
      input: 0.029,
      output: 0.03,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/mistralai/Mistral-Small-24B-Instruct-2501', {
    name: 'Mistral Small 3',
    created: '2025-01-30',
    knowledge: '2023-10-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 16384,
    },
    cost: {
      input: 0.05,
      output: 0.08,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/mistralai/Mistral-Small-3.2-24B-Instruct-2506', {
    name: 'Mistral Small 3.2 24B',
    created: '2025-06-20',
    knowledge: '2023-10-31',
    modalities: {
      input: ['image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.075,
      output: 0.2,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/moonshotai/Kimi-K2.6', {
    name: 'Kimi K2.6',
    created: '2026-04-20',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.75,
      output: 3.5,
      cache_read: 0.15,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/moonshotai/Kimi-K3', {
    name: 'Kimi K3',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 2.85,
      output: 14.25,
      cache_read: 0.285,
      cache_write: 3.5625,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/moonshotai/Kimi-K3.1-Pro', {
    name: 'Kimi K3.1 Pro',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 1.9,
      output: 9.5,
      cache_read: 0.19,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/nvidia/NVIDIA-Nemotron-3-Super-120B-A12B', {
    name: 'Nemotron 3 Super 120B A12B',
    created: '2026-03-11',
    knowledge: '2025-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.075,
      output: 0.4,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B', {
    name: 'Nemotron 3 Ultra 550B A55B',
    created: '2026-06-04',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 128000,
    },
    cost: {
      input: 0.5,
      output: 2.2,
      cache_read: 0.1,
      cache_write: 0.625,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/nvidia/NVIDIA-Nemotron-3.5-Lightning', {
    name: 'Nemotron 3.5 Lightning 30B A3B',
    created: '2026-08-11',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.06,
      output: 0.16,
      cache_read: 0.03,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/nvidia/NVIDIA-Nemotron-3.5-Super-VL', {
    name: 'Nemotron 3.5 Super VL 120B A12B',
    created: '2026-10-15',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 8192,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.02,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/openai/gpt-oss-120b', {
    name: 'GPT OSS 120B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.037,
      output: 0.17,
      cache_read: 0.0185,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/openai/gpt-oss-120b-Ultra', {
    name: 'GPT OSS 120B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.2,
      output: 0.95,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/openai/gpt-oss-20b', {
    name: 'GPT OSS 20B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.03,
      output: 0.14,
      cache_read: 0.015,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen2.5-72B-Instruct', {
    name: 'Qwen2.5 72B Instruct',
    created: '2024-09-19',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 8192,
    },
    cost: {
      input: 0.36,
      output: 0.4,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-14B', {
    name: 'Qwen3 14B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 40960,
      output: 32768,
    },
    cost: {
      input: 0.12,
      output: 0.24,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-235B-A22B-Instruct-2507', {
    name: 'Qwen3 235B-A22B Instruct 2507',
    created: '2025-07-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.09,
      output: 0.55,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-30B-A3B', {
    name: 'Qwen3 30B A3B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 40960,
      output: 16384,
    },
    cost: {
      input: 0.12,
      output: 0.5,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-32B', {
    name: 'Qwen3 32B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 40960,
      output: 16384,
    },
    cost: {
      input: 0.08,
      output: 0.28,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-Coder-480B-A35B-Instruct-Turbo', {
    name: 'Qwen3 Coder 480B A35B Instruct Turbo',
    created: '2025-07-22',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 1,
      cache_read: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-Next-80B-A3B-Instruct', {
    name: 'Qwen3-Next 80B-A3B Instruct',
    created: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.09,
      output: 1.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-VL-235B-A22B-Instruct', {
    name: 'Qwen3 VL 235B A22B Instruct',
    created: '2025-09-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.2,
      output: 0.88,
      cache_read: 0.11,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3-VL-30B-A3B-Instruct', {
    name: 'Qwen3 VL 30B A3B Instruct',
    created: '2025-10-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.5-27B', {
    name: 'Qwen3.5 27B',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.26,
      output: 2.6,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.5-35B-A3B', {
    name: 'Qwen 3.5 35B A3B',
    created: '2026-02-23',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 81920,
    },
    cost: {
      input: 0.14,
      output: 1,
      cache_read: 0.05,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.5-397B-A17B', {
    name: 'Qwen 3.5 397B A17B',
    created: '2026-02-15',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 81920,
    },
    cost: {
      input: 0.45,
      output: 3,
      cache_read: 0.22,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.5-9B', {
    name: 'Qwen3.5 9B',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.1,
      output: 0.15,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.6-27B', {
    name: 'Qwen3.6 27B',
    created: '2026-04-22',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.32,
      output: 3.2,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.6-35B-A3B', {
    name: 'Qwen3.6 35B A3B',
    created: '2026-04-17',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.1,
      output: 0.95,
      cache_read: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.7-Max', {
    name: 'Qwen3.7 Max',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 131072,
    },
    cost: {
      input: 2.5,
      output: 7.5,
      cache_read: 0.5,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.8-27B', {
    name: 'Qwen3.8 27B',
    created: '2026-08-14',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 1.875,
      cache_read: 0.0375,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.8-Flash', {
    name: 'Qwen3.8 Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.113,
      output: 0.382,
      cache_read: 0.0141,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen3.8-Max', {
    name: 'Qwen3.8 Max',
    created: '2026-08-03',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 131072,
    },
    cost: {
      input: 1.65,
      output: 4.951,
      cache_read: 0.206,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen4-35B-A3B', {
    name: 'Qwen4 35B-A3B',
    created: '2026-12-04',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.06,
      output: 0.36,
      cache_read: 0.003,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/Qwen/Qwen4-Max', {
    name: 'Qwen4 Max',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 262144,
    },
    cost: {
      input: 1.413,
      output: 4.24,
      cache_read: 0.071,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/RadixArk/DaisyRose-27B', {
    name: 'DaisyRose-27B',
    created: '2026-11-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.2,
      output: 2.5,
      cache_read: 0.05,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/tencent/Hy4', {
    name: 'Hy4',
    created: '2026-11-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.834,
      output: 2.501,
      cache_read: 0.042,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/tencent/Hy4-flash', {
    name: 'Hy4 flash',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.07,
      output: 0.281,
      cache_read: 0.003,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/tencent/Hy4.1-flash', {
    name: 'Hy4.1 flash',
    created: '2026-12-24',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.056,
      output: 0.2248,
      cache_read: 0.0024,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/thinkingmachines/Inkling-2-Mini', {
    name: 'Inkling 2 Mini',
    created: '2026-11-20',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.075,
      output: 0.3,
      cache_read: 0.015,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/thinkingmachines/Inkling-2-Small', {
    name: 'Inkling 2 Small',
    created: '2026-11-05',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.3,
      output: 1,
      cache_read: 0.03,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/XiaomiMiMo/MiMo-V2.6-Flash', {
    name: 'MiMo-V2.6-Flash',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.14,
      output: 0.28,
      cache_read: 0.0028,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/XiaomiMiMo/MiMo-V2.6-Pro', {
    name: 'MiMo-V2.6-Pro',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.387,
      output: 0.783,
      cache_read: 0.00324,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/zai-org/GLM-4.6', {
    name: 'GLM-4.6',
    created: '2025-09-30',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 0.5,
      output: 2,
      cache_read: 0.1,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/zai-org/GLM-4.7', {
    name: 'GLM-4.7',
    created: '2025-12-22',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 0.4,
      output: 1.75,
      cache_read: 0.08,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/zai-org/GLM-5.2', {
    name: 'GLM-5.2',
    created: '2026-06-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.5625,
      output: 1.8,
      cache_read: 0.105,
      cache_write: 0.703125,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/zai-org/GLM-5.3', {
    name: 'GLM-5.3',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.5625,
      output: 2.5,
      cache_read: 0.125,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/zai-org/GLM-5.3-Flash', {
    name: 'GLM-5.3-Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['deepinfra'],
  }),
  model('deepinfra/zai-org/GLM-5.4', {
    name: 'GLM-5.4',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.19,
      output: 3.74,
      cache_read: 0.221,
    },
    providers: ['deepinfra'],
  }),
  model('fireworks/accounts/fireworks/models/deepseek-v4p1-flash', {
    name: 'DeepSeek V4.1 Flash',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/deepseek-v4p1-flash-1017', {
    name: 'DeepSeek V4.1 Flash 1017',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/deepseek-v4p1-flash-1214', {
    name: 'DeepSeek V4.1 Flash 1214',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.003,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/ember-1', {
    name: 'Ember-1',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/glm-5p3', {
    name: 'GLM 5.3',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/glm-5p3-flash', {
    name: 'GLM 5.3 Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/glm-5p4', {
    name: 'GLM-5.4',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/hy4-flash', {
    name: 'Hy4 flash',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 65536,
    },
    cost: {
      input: 0.07,
      output: 0.281,
      cache_read: 0.003,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/hy4p1-flash', {
    name: 'Hy4.1 flash',
    created: '2026-12-24',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524283,
      output: 65536,
    },
    cost: {
      input: 0.07,
      output: 0.281,
      cache_read: 0.003,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/inkling-2-mini', {
    name: 'Inkling 2 Mini',
    created: '2026-11-20',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.015,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/inkling-2-small', {
    name: 'Inkling 2 Small',
    created: '2026-11-05',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.3,
      output: 1,
      cache_read: 0.03,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/kimi-k3', {
    name: 'Kimi K3',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/kimi-k3p1-pro', {
    name: 'Kimi K3.1 Pro',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/minimax-m3', {
    name: 'MiniMax-M3',
    created: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 512000,
      output: 512000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/minimax-m3p1-flash', {
    name: 'MiniMax-M3.1-Flash',
    created: '2026-10-19',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/minimax-m4', {
    name: 'MiniMax-M4',
    created: '2026-12-03',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.8,
      output: 3.1,
      cache_read: 0.05,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/muse-spark-open', {
    name: 'Muse Spark Open',
    created: '2026-10-15',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/nemotron-3-ultra-nvfp4', {
    name: 'Nemotron 3 Ultra 550B A55B',
    created: '2026-06-04',
    knowledge: '2025-09',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 128000,
    },
    cost: {
      input: 0.6,
      output: 2.4,
      cache_read: 0.12,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/nemotron-lightning-3p5-30b-a3b', {
    name: 'Nemotron 3.5 Lightning 30B A3B',
    created: '2026-08-11',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.05,
      output: 0.2,
      cache_read: 0.01,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/qwen3p8-2p4t-a95b', {
    name: 'Qwen3.8 2.4T A95B',
    created: '2026-08-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/qwen3p8-max', {
    name: 'Qwen3.8 Max',
    created: '2026-08-03',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/qwen4-max', {
    name: 'Qwen4 Max',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 1.5,
      output: 4.5,
      cache_read: 0.075,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/ultramarine-1-flash', {
    name: 'Ultramarine 1 Flash',
    created: '2026-11-12',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/models/ultramarine-1-flash-us', {
    name: 'Ultramarine 1 Flash (legacy -us ID)',
    created: '2026-11-12',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-flash-latest', {
    name: 'DeepSeek Flash Latest',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1017-flex', {
    name: 'DeepSeek V4.1 Flash 1017 Flex',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.003,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1017-flex-spot', {
    name: 'DeepSeek V4.1 Flash 1017 Flex Spot',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.075,
      output: 0.3,
      cache_read: 0.0015,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1017-spot', {
    name: 'DeepSeek V4.1 Flash 1017 Spot',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.003,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast', {
    name: 'DeepSeek V4.1 Flash 1017 Ultra-fast',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 1.2,
      output: 4.8,
      cache_read: 0.024,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1017-us', {
    name: 'DeepSeek V4.1 Flash 1017 (US)',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.45,
      output: 1.8,
      cache_read: 0.009,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1017-us-spot', {
    name: 'DeepSeek V4.1 Flash 1017 Spot (US)',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.225,
      output: 0.9,
      cache_read: 0.0045,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1214-flex', {
    name: 'DeepSeek V4.1 Flash 1214 Flex',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.075,
      output: 0.6,
      cache_read: 0,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1214-flex-spot', {
    name: 'DeepSeek V4.1 Flash 1214 Flex Spot',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.0375,
      output: 0.3,
      cache_read: 0,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1214-spot', {
    name: 'DeepSeek V4.1 Flash 1214 Spot',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.075,
      output: 0.3,
      cache_read: 0.0015,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast', {
    name: 'DeepSeek V4.1 Flash 1214 Ultra-fast',
    created: '2026-12-14',
    knowledge: '2025-05',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.375,
      output: 1.5,
      cache_read: 0.0075,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1214-us', {
    name: 'DeepSeek V4.1 Flash 1214 (US)',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.1875,
      output: 0.75,
      cache_read: 0.00375,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-1214-us-spot', {
    name: 'DeepSeek V4.1 Flash 1214 Spot (US)',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.09375,
      output: 0.375,
      cache_read: 0.001875,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-spot', {
    name: 'DeepSeek V4.1 Flash Spot',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.003,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-us', {
    name: 'DeepSeek V4.1 Flash (US)',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.45,
      output: 1.8,
      cache_read: 0.009,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/deepseek-v4p1-flash-us-spot', {
    name: 'DeepSeek V4.1 Flash Spot (US)',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.225,
      output: 0.9,
      cache_read: 0.0045,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/ember-1-spot', {
    name: 'Ember-1 Spot',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-fast', {
    name: 'GLM 5.3 Fast',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048572,
      output: 262144,
    },
    cost: {
      input: 2.1,
      output: 6.6,
      cache_read: 0.39,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flash-flex', {
    name: 'GLM 5.3 Flash Flex',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.075,
      output: 0.25,
      cache_read: 0.015,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flash-flex-spot', {
    name: 'GLM 5.3 Flash Flex Spot',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.0375,
      output: 0.125,
      cache_read: 0.0075,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flash-spot', {
    name: 'GLM 5.3 Flash Spot',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.075,
      output: 0.25,
      cache_read: 0.015,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flash-ultrafast', {
    name: 'GLM 5.3 Flash Ultra-fast',
    created: '2026-08-26',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.375,
      output: 1.25,
      cache_read: 0.075,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flash-us', {
    name: 'GLM 5.3 Flash (US)',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.225,
      output: 0.75,
      cache_read: 0.045,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flash-us-spot', {
    name: 'GLM 5.3 Flash Spot (US)',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.1125,
      output: 0.375,
      cache_read: 0.0225,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flex', {
    name: 'GLM 5.3 Flex',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 0.7,
      output: 2.2,
      cache_read: 0.13,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-flex-spot', {
    name: 'GLM 5.3 Flex Spot',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 0.35,
      output: 1.1,
      cache_read: 0.065,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-spot', {
    name: 'GLM 5.3 Spot',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 0.7,
      output: 2.2,
      cache_read: 0.13,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-us', {
    name: 'GLM 5.3 (US)',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 2.1,
      output: 6.6,
      cache_read: 0.39,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p3-us-spot', {
    name: 'GLM 5.3 Spot (US)',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 1.05,
      output: 3.3,
      cache_read: 0.195,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-5p4-spot', {
    name: 'GLM-5.4 Spot',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.7,
      output: 2.2,
      cache_read: 0.13,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-fast-latest', {
    name: 'GLM 5.3 Fast (Latest)',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048572,
      output: 262144,
    },
    cost: {
      input: 2.1,
      output: 6.6,
      cache_read: 0.39,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-flash-latest', {
    name: 'GLM Flash Latest (GLM 5.3 Flash)',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/glm-latest', {
    name: 'GLM Latest',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/hy4-flash-spot', {
    name: 'Hy4 flash Spot',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 65536,
    },
    cost: {
      input: 0.035,
      output: 0.1405,
      cache_read: 0.0015,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/inkling-2-mini-spot', {
    name: 'Inkling 2 Mini Spot',
    created: '2026-11-20',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.075,
      output: 0.25,
      cache_read: 0.0075,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-fast-latest', {
    name: 'Kimi Fast Latest',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 4.5,
      output: 22.5,
      cache_read: 0.45,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3-fast', {
    name: 'Kimi K3 Fast',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 4.5,
      output: 22.5,
      cache_read: 0.45,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3-spot', {
    name: 'Kimi K3 Spot',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3-us', {
    name: 'Kimi K3 (US)',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 4.5,
      output: 22.5,
      cache_read: 0.45,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3-us-spot', {
    name: 'Kimi K3 Spot (US)',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 2.25,
      output: 11.25,
      cache_read: 0.225,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3p1-pro-spot', {
    name: 'Kimi K3.1 Pro Spot',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3p1-pro-ultrafast', {
    name: 'Kimi K3.1 Pro Ultra-fast',
    created: '2026-10-23',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3p1-pro-us', {
    name: 'Kimi K3.1 Pro (US)',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 2.5,
      output: 12.5,
      cache_read: 0.25,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-k3p1-pro-us-spot', {
    name: 'Kimi K3.1 Pro Spot (US)',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 1.25,
      output: 6.25,
      cache_read: 0.125,
    },
    sdk: {
      npm: '@ai-sdk/openai-compatible',
      api: 'https://us.api.fireworks.ai/inference/v1',
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/kimi-latest', {
    name: 'Kimi Latest (Kimi K3.1 Pro)',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/minimax-latest', {
    name: 'MiniMax Latest',
    created: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 512000,
      output: 512000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/minimax-m3p1-flash-spot', {
    name: 'MiniMax-M3.1-Flash Spot',
    created: '2026-10-19',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.075,
      output: 0.3,
      cache_read: 0.0075,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/muse-spark-open-spot', {
    name: 'Muse Spark Open Spot',
    created: '2026-10-15',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.625,
      output: 2.125,
      cache_read: 0.075,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/nemotron-3-ultra-nvfp4-spot', {
    name: 'Nemotron 3 Ultra 550B A55B Spot',
    created: '2026-06-04',
    knowledge: '2025-09',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 128000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/nemotron-lightning-3p5-30b-a3b-spot', {
    name: 'Nemotron 3.5 Lightning 30B A3B Spot',
    created: '2026-08-11',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.025,
      output: 0.1,
      cache_read: 0.005,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/qwen-max-latest', {
    name: 'Qwen Max Latest (Qwen3.8 Max)',
    created: '2026-08-03',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
    },
    providers: ['fireworks'],
  }),
  model('fireworks/accounts/fireworks/routers/qwen4-max-spot', {
    name: 'Qwen4 Max Spot',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048573,
      output: 262144,
    },
    cost: {
      input: 0.75,
      output: 2.25,
      cache_read: 0.0375,
    },
    providers: ['fireworks'],
  }),
  model('google/deep-research-max-preview-04-2026', {
    name: 'Deep Research Max Preview (Apr-21-2026)',
    created: '2026-04-21',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['google'],
  }),
  model('google/deep-research-preview-04-2026', {
    name: 'Deep Research Preview (Apr-21-2026)',
    created: '2026-04-21',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['google'],
  }),
  model('google/gemini-2.5-flash', {
    name: 'Gemini 2.5 Flash',
    created: '2025-06-17',
    knowledge: '2025-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'audio', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 0,
          max: 24576,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 2.5,
      cache_read: 0.03,
    },
    providers: ['google'],
  }),
  model('google/gemini-2.5-flash-image', {
    name: 'Nano Banana',
    created: '2025-10-02',
    knowledge: '2025-06',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 65536,
      output: 32768,
    },
    cost: {
      input: 0.3,
      output: 2.5,
    },
    providers: ['google'],
  }),
  model('google/gemini-2.5-flash-lite', {
    name: 'Gemini 2.5 Flash-Lite',
    created: '2025-07-22',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'audio', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 512,
          max: 24576,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.1,
      output: 0.4,
      cache_read: 0.01,
    },
    providers: ['google'],
  }),
  model('google/gemini-2.5-flash-preview-tts', {
    name: 'Gemini 2.5 Flash Preview TTS',
    created: '2025-05-20',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 8192,
      output: 16384,
    },
    cost: {
      input: 0.5,
      output: 10,
    },
    providers: ['google'],
  }),
  model('google/gemini-2.5-pro', {
    name: 'Gemini 2.5 Pro',
    created: '2025-06-17',
    knowledge: '2025-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'audio', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'budget_tokens',
          min: 128,
          max: 32768,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['google'],
  }),
  model('google/gemini-2.5-pro-preview-tts', {
    name: 'Gemini 2.5 Pro Preview TTS',
    created: '2025-05-20',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 8192,
      output: 16384,
    },
    cost: {
      input: 1,
      output: 20,
    },
    providers: ['google'],
  }),
  model('google/gemini-3-flash-preview', {
    name: 'Gemini 3 Flash Preview',
    created: '2025-12-17',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.05,
    },
    providers: ['google'],
  }),
  model('google/gemini-3-pro-image', {
    name: 'Nano Banana Pro',
    created: '2026-05-28',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 65536,
      output: 32768,
    },
    cost: {
      input: 2,
      output: 12,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.1-flash-image', {
    name: 'Nano Banana 2',
    created: '2026-05-28',
    knowledge: '2025-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.5,
      output: 3,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.1-flash-lite', {
    name: 'Gemini 3.1 Flash Lite',
    created: '2026-05-07',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.25,
      output: 1.5,
      cache_read: 0.025,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.1-flash-lite-image', {
    name: 'Nano Banana 2 Lite',
    created: '2026-06-30',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 65536,
      output: 4096,
    },
    cost: {
      input: 0.25,
      output: 1.5,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.1-flash-live-preview', {
    name: 'Gemini 3.1 Flash Live Preview',
    created: '2026-03-26',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio'],
      output: ['text', 'audio'],
    },
    operations: ['chat.completions', 'audio.speech', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.75,
      output: 4.5,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.1-flash-tts-preview', {
    name: 'Gemini 3.1 Flash TTS Preview',
    created: '2026-04-15',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 8192,
      output: 16384,
    },
    cost: {
      input: 1,
      output: 20,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.1-pro-preview', {
    name: 'Gemini 3.1 Pro Preview',
    created: '2026-02-19',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.1-pro-preview-customtools', {
    name: 'Gemini 3.1 Pro Preview Custom Tools',
    created: '2026-02-19',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.5-flash', {
    name: 'Gemini 3.5 Flash',
    created: '2026-05-19',
    knowledge: '2025-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.5-flash-lite', {
    name: 'Gemini 3.5 Flash Lite',
    created: '2026-07-21',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 2.5,
      cache_read: 0.03,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.5-live-translate-preview', {
    name: 'Gemini 3.5 Live Translate Preview',
    created: '2026-06-09',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['audio'],
      output: ['audio', 'text'],
    },
    operations: ['chat.completions', 'audio.speech', 'audio.transcriptions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 16384,
      output: 16384,
    },
    cost: {
      input: 3.5,
      output: 21,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.5-transcribe', {
    name: 'Gemini 3.5 Transcribe',
    created: '2026-08-26',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['audio.transcriptions'],
    capabilities: {},
    context: {
      input: 0,
      output: 0,
    },
    cost: {
      input: 2,
      output: 12,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.6-flash', {
    name: 'Gemini 3.6 Flash',
    created: '2026-07-21',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.7-flash', {
    name: 'Gemini 3.7 Flash',
    created: '2026-08-13',
    knowledge: '2026-03',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['google'],
  }),
  model('google/gemini-3.8-flash', {
    name: 'Gemini 3.8 Flash',
    created: '2026-09-02',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['google'],
  }),
  model('google/gemini-4-argon', {
    name: 'Gemini 4 Argon',
    created: '2026-10-13',
    knowledge: '2026-03',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['google'],
  }),
  model('google/gemini-4-carbon', {
    name: 'Gemini 4 Carbon',
    created: '2026-11-10',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['google'],
  }),
  model('google/gemini-4-hydrogen', {
    name: 'Gemini 4 Hydrogen',
    created: '2026-11-12',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['google'],
  }),
  model('google/gemini-4-neon', {
    name: 'Gemini 4 Neon',
    created: '2026-11-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.15,
    },
    providers: ['google'],
  }),
  model('google/gemini-embedding-001', {
    name: 'Gemini Embedding 001',
    created: '2025-07-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 2048,
      output: 1,
    },
    cost: {
      input: 0.15,
      output: 0,
    },
    providers: ['google'],
  }),
  model('google/gemini-embedding-2', {
    name: 'Gemini Embedding 2',
    created: '2026-04-22',
    knowledge: '2025-11',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 8192,
      output: 1,
    },
    cost: {
      input: 0.2,
      output: 0,
    },
    providers: ['google'],
  }),
  model('google/gemini-flash-latest', {
    name: 'Gemini Flash Latest',
    created: '2026-09-02',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['google'],
  }),
  model('google/gemini-flash-lite-latest', {
    name: 'Gemini Flash-Lite Latest',
    created: '2026-07-21',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 2.5,
      cache_read: 0.03,
    },
    providers: ['google'],
  }),
  model('google/gemini-helium', {
    name: 'Gemini Helium',
    created: '2026-12-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['google'],
  }),
  model('google/gemini-pro-latest', {
    name: 'Gemini Pro Latest',
    created: '2026-02-19',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['google'],
  }),
  model('google/gemini-transcribe-1', {
    name: 'Gemini Transcribe 1',
    created: '2026-12-10',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['audio.transcriptions'],
    capabilities: {},
    context: {
      input: 0,
      output: 0,
    },
    cost: {
      input: 1.25,
      output: 7.5,
    },
    providers: ['google'],
  }),
  model('google/gemma-4-26b-a4b-it', {
    name: 'Gemma 4 26B A4B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['google'],
  }),
  model('google/gemma-4-31b-it', {
    name: 'Gemma 4 31B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['google'],
  }),
  model('google/lyria-3-clip-preview', {
    name: 'Lyria 3 Clip Preview',
    created: '2026-03-25',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text', 'audio'],
    },
    operations: ['chat.completions', 'audio.speech'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    providers: ['google'],
  }),
  model('google/lyria-3-pro-preview', {
    name: 'Lyria 3 Pro Preview',
    created: '2026-03-25',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text', 'audio'],
    },
    operations: ['chat.completions', 'audio.speech'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    providers: ['google'],
  }),
  model('groq/allam-2-7b', {
    name: 'ALLaM-2-7b',
    created: '2025-01-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 4096,
      output: 4096,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['groq'],
  }),
  model('groq/canopylabs/orpheus-arabic-saudi', {
    name: 'Canopy Labs Orpheus Arabic Saudi',
    created: '2025-12-16',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 4000,
      output: 50000,
    },
    sdk: {
      npm: '@ai-sdk/openai',
      api: 'https://api.groq.com/openai/v1',
    },
    providers: ['groq'],
  }),
  model('groq/canopylabs/orpheus-v1-english', {
    name: 'Canopy Labs Orpheus V1 English',
    created: '2025-12-19',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 4000,
      output: 50000,
    },
    sdk: {
      npm: '@ai-sdk/openai',
      api: 'https://api.groq.com/openai/v1',
    },
    providers: ['groq'],
  }),
  model('groq/meta-llama/llama-prompt-guard-2-22m', {
    name: 'Llama Prompt Guard 2 22M',
    created: '2025-04-29',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 512,
      output: 512,
    },
    cost: {
      input: 0.03,
      output: 0.03,
    },
    providers: ['groq'],
  }),
  model('groq/meta-llama/llama-prompt-guard-2-86m', {
    name: 'Prompt Guard 2 86M',
    created: '2025-04-29',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 512,
      output: 512,
    },
    cost: {
      input: 0.04,
      output: 0.04,
    },
    providers: ['groq'],
  }),
  model('groq/openai/gpt-oss-120b', {
    name: 'GPT OSS 120B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.33,
      output: 0.71,
      cache_read: 0.17,
    },
    providers: ['groq'],
  }),
  model('groq/openai/gpt-oss-20b', {
    name: 'GPT OSS 20B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.17,
      output: 0.36,
      cache_read: 0.09,
    },
    providers: ['groq'],
  }),
  model('groq/openai/gpt-oss-safeguard-20b', {
    name: 'Safety GPT OSS 20B',
    created: '2025-10-29',
    status: 'beta',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.17,
      output: 0.36,
      cache_read: 0.09,
    },
    providers: ['groq'],
  }),
  model('groq/qwen/qwen3.8-27b', {
    name: 'Qwen3.8 27B',
    created: '2026-08-14',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'default', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.8,
      output: 4,
    },
    providers: ['groq'],
  }),
  model('groq/whisper-large-v3', {
    name: 'Whisper',
    created: '2023-11-06',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {},
    context: {
      input: 448,
      output: 448,
    },
    providers: ['groq'],
  }),
  model('groq/whisper-large-v3-turbo', {
    name: 'Whisper Large V3 Turbo',
    created: '2024-10-01',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {},
    context: {
      input: 448,
      output: 448,
    },
    providers: ['groq'],
  }),
  model('mistral/codestral-2508', {
    name: 'Codestral 25.08',
    created: '2025-07-30',
    status: 'deprecated',
    modalities: {
      input: ['text', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 8192,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.03,
    },
    providers: ['mistral'],
  }),
  model('mistral/codestral-latest', {
    name: 'Codestral (latest)',
    created: '2024-05-29',
    knowledge: '2024-10',
    status: 'deprecated',
    modalities: {
      input: ['text', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 4096,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.03,
    },
    providers: ['mistral'],
  }),
  model('mistral/deepseek-v4-1-flash-1017', {
    name: 'DeepSeek V4.1 Flash 1017',
    created: '2026-10-17',
    knowledge: '2025-05',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 128000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.007,
    },
    providers: ['mistral'],
  }),
  model('mistral/magistral-medium-latest', {
    name: 'Magistral Medium (latest)',
    created: '2026-04-28',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['mistral'],
  }),
  model('mistral/ministral-14b-2512', {
    name: 'Ministral 3 14B',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.2,
      output: 0.2,
      cache_read: 0.02,
    },
    providers: ['mistral'],
  }),
  model('mistral/ministral-14b-latest', {
    name: 'Ministral 3 14B (latest)',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.2,
      output: 0.2,
      cache_read: 0.02,
    },
    providers: ['mistral'],
  }),
  model('mistral/ministral-3b-2512', {
    name: 'Ministral 3 3B',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.1,
      output: 0.1,
      cache_read: 0.01,
    },
    providers: ['mistral'],
  }),
  model('mistral/ministral-3b-latest', {
    name: 'Ministral 3 3B (latest)',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.1,
      output: 0.1,
      cache_read: 0.01,
    },
    providers: ['mistral'],
  }),
  model('mistral/ministral-8b-2512', {
    name: 'Ministral 3 8B',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.15,
      output: 0.15,
      cache_read: 0.015,
    },
    providers: ['mistral'],
  }),
  model('mistral/ministral-8b-latest', {
    name: 'Ministral 3 8B (latest)',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.15,
      output: 0.15,
      cache_read: 0.015,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-5-flash', {
    name: 'Mistral 5 Flash',
    created: '2026-12-17',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 256000,
    },
    cost: {
      input: 0.21,
      output: 0.6,
      cache_read: 0.025,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-5-nano', {
    name: 'Mistral 5 Nano',
    created: '2026-12-17',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 256000,
    },
    cost: {
      input: 0.105,
      output: 0.3,
      cache_read: 0.0125,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-embed', {
    name: 'Mistral Embed',
    created: '2023-12-11',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 8000,
      output: 3072,
    },
    cost: {
      input: 0.1,
      output: 0,
      cache_read: 0.01,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-large-2512', {
    name: 'Mistral Large 3',
    created: '2025-12-02',
    knowledge: '2023-10',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.5,
      output: 1.5,
      cache_read: 0.05,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-large-4', {
    name: 'Mistral Large 4',
    created: '2026-10-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.7,
      output: 2.1,
      cache_read: 0.07,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-large-latest', {
    name: 'Mistral Large (latest)',
    created: '2026-10-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.7,
      output: 2.1,
      cache_read: 0.07,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-medium-2604', {
    name: 'Mistral Medium 3.5',
    created: '2026-04-28',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-medium-latest', {
    name: 'Mistral Medium (latest)',
    created: '2026-04-28',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-small-2603', {
    name: 'Mistral Small 4',
    created: '2026-03-16',
    knowledge: '2025-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 256000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['mistral'],
  }),
  model('mistral/mistral-small-latest', {
    name: 'Mistral Small (latest)',
    created: '2026-03-16',
    knowledge: '2025-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 256000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['mistral'],
  }),
  model('mistral/voxtral-mini-latest', {
    name: 'Voxtral Mini (latest)',
    created: '2026-02-04',
    status: 'deprecated',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {},
    context: {
      input: 0,
      output: 0,
    },
    providers: ['mistral'],
  }),
  model('mistral/voxtral-mini-tts-latest', {
    name: 'Voxtral Mini TTS (latest)',
    created: '2026-03-23',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 0,
      output: 0,
    },
    providers: ['mistral'],
  }),
  model('mistral/voxtral-small-2507', {
    name: 'Voxtral Small',
    created: '2025-07-15',
    modalities: {
      input: ['text', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 32000,
    },
    cost: {
      input: 0.1,
      output: 0.3,
      cache_read: 0.01,
    },
    providers: ['mistral'],
  }),
  model('mistral/voxtral-small-latest', {
    name: 'Voxtral Small (latest)',
    created: '2025-07-15',
    modalities: {
      input: ['text', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 32000,
    },
    cost: {
      input: 0.1,
      output: 0.3,
      cache_read: 0.01,
    },
    providers: ['mistral'],
  }),
  model('mistral/zai-glm-5-3', {
    name: 'GLM-5.3',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.14,
    },
    providers: ['mistral'],
  }),
  model('mistral/zai-glm-5-3-flash', {
    name: 'GLM-5.3-Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['mistral'],
  }),
  model('mistral/zai-glm-5-4', {
    name: 'GLM-5.4',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 128000,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.18,
    },
    providers: ['mistral'],
  }),
  model('openai/gpt-4.1', {
    name: 'GPT-4.1',
    created: '2025-04-14',
    knowledge: '2024-06',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 2,
      output: 8,
      cache_read: 0.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-4.1-mini', {
    name: 'GPT-4.1 mini',
    created: '2025-04-14',
    knowledge: '2024-06',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 0.4,
      output: 1.6,
      cache_read: 0.1,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-4o', {
    name: 'GPT-4o',
    created: '2024-05-13',
    knowledge: '2023-10',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 2.5,
      output: 10,
      cache_read: 1.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-4o-2024-08-06', {
    name: 'GPT-4o (2024-08-06)',
    created: '2024-08-06',
    knowledge: '2023-10',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 2.5,
      output: 10,
      cache_read: 1.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-4o-2024-11-20', {
    name: 'GPT-4o (2024-11-20)',
    created: '2024-11-20',
    knowledge: '2023-10',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 2.5,
      output: 10,
      cache_read: 1.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-4o-mini', {
    name: 'GPT-4o mini',
    created: '2024-07-18',
    knowledge: '2023-10',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.075,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-4o-mini-transcribe', {
    name: 'GPT-4o mini Transcribe',
    created: '2025-03-20',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['audio.transcriptions'],
    capabilities: {},
    context: {
      input: 0,
      output: 0,
    },
    cost: {
      input: 1.25,
      output: 5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-4o-transcribe', {
    name: 'GPT-4o Transcribe',
    created: '2025-03-20',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['audio.transcriptions'],
    capabilities: {},
    context: {
      input: 0,
      output: 0,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.1', {
    name: 'GPT-5.1',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.125,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.2', {
    name: 'GPT-5.2',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.2-pro', {
    name: 'GPT-5.2 Pro',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 21,
      output: 168,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.3-codex', {
    name: 'GPT-5.3 Codex',
    created: '2026-02-05',
    knowledge: '2025-08-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.4', {
    name: 'GPT-5.4',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.5,
      output: 15,
      cache_read: 0.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.4-mini', {
    name: 'GPT-5.4 mini',
    created: '2026-03-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.75,
      output: 4.5,
      cache_read: 0.075,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.4-nano', {
    name: 'GPT-5.4 nano',
    created: '2026-03-17',
    knowledge: '2025-08-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.25,
      cache_read: 0.02,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.4-pro', {
    name: 'GPT-5.4 Pro',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 30,
      output: 180,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.5', {
    name: 'GPT-5.5',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.5-pro', {
    name: 'GPT-5.5 Pro',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 30,
      output: 180,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.6', {
    name: 'GPT-5.6',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.6-luna', {
    name: 'GPT-5.6 Luna',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.2,
      cache_read: 0.02,
      cache_write: 0.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.6-sol', {
    name: 'GPT-5.6 Sol',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-5.6-terra', {
    name: 'GPT-5.6 Terra',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6-astra', {
    name: 'GPT-6 Astra',
    created: '2026-09-04',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6-astra-healthcare', {
    name: 'GPT-6 Astra Healthcare',
    created: '2026-11-24',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6-luna', {
    name: 'GPT-6 Luna',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6-luna-healthcare', {
    name: 'GPT-6 Luna Healthcare',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6-sol', {
    name: 'GPT-6 Sol',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.1-sol', {
    name: 'GPT-6.1 Sol',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.1-sol-healthcare', {
    name: 'GPT-6.1 Sol Healthcare',
    created: '2026-11-24',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.1-terra', {
    name: 'GPT-6.1 Terra',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.05,
      cache_write: 1.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.1-terra-healthcare', {
    name: 'GPT-6.1 Terra Healthcare',
    created: '2026-12-11',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.05,
      cache_write: 1.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.2-astra', {
    name: 'GPT-6.2 Astra',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.2-astra-healthcare', {
    name: 'GPT-6.2 Astra Healthcare',
    created: '2026-11-24',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.2-sol', {
    name: 'GPT-6.2 Sol',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.2-sol-healthcare', {
    name: 'GPT-6.2 Sol Healthcare',
    created: '2026-11-24',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.3-astra', {
    name: 'GPT-6.3 Astra',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-6.3-astra-healthcare', {
    name: 'GPT-6.3 Astra Healthcare',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-daybreak-blue-latest', {
    name: 'Daybreak Blue',
    created: '2026-08-07',
    knowledge: '2026-02-16',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-daybreak-red-latest', {
    name: 'Daybreak Red',
    created: '2026-08-07',
    knowledge: '2026-02-16',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 12.5,
      output: 75,
      cache_read: 1.25,
      cache_write: 15.625,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-image-2', {
    name: 'gpt-image-2',
    created: '2026-04-21',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['image'],
    },
    operations: ['images.generations'],
    capabilities: {
      vision: true,
    },
    context: {
      input: 0,
      output: 0,
    },
    providers: ['openai'],
  }),
  model('openai/gpt-realtime-whisper', {
    name: 'GPT-Realtime-Whisper',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['audio.transcriptions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 0,
      output: 0,
    },
    cost: {
      input: 0,
      output: 0,
      audio_minute: 0.017,
    },
    providers: ['openai'],
  }),
  model('openai/text-embedding-3-large', {
    name: 'text-embedding-3-large',
    created: '2024-01-25',
    knowledge: '2024-01',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 8191,
      output: 3072,
    },
    cost: {
      input: 0.13,
      output: 0,
    },
    providers: ['openai'],
  }),
  model('openai/text-embedding-3-small', {
    name: 'text-embedding-3-small',
    created: '2024-01-25',
    knowledge: '2024-01',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 8191,
      output: 1536,
    },
    cost: {
      input: 0.02,
      output: 0,
    },
    providers: ['openai'],
  }),
  model('openai/text-embedding-ada-002', {
    name: 'text-embedding-ada-002',
    created: '2022-12-15',
    knowledge: '2022-12',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 8192,
      output: 1536,
    },
    cost: {
      input: 0.1,
      output: 0,
    },
    providers: ['openai'],
  }),
  model('openai/whisper-1', {
    name: 'Whisper',
    created: '2023-03-01',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['audio.transcriptions'],
    capabilities: {},
    context: {
      input: 0,
      output: 0,
    },
    providers: ['openai'],
  }),
  model('openrouter/~anthropic/claude-fable-latest', {
    name: 'Claude Fable Latest',
    created: '2026-06-09',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.2,
      cache_write: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~anthropic/claude-haiku-latest', {
    name: 'Claude Haiku Latest',
    created: '2026-04-27',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~anthropic/claude-opus-latest', {
    name: 'Claude Opus Latest',
    created: '2026-04-21',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~anthropic/claude-sonnet-latest', {
    name: 'Claude Sonnet Latest',
    created: '2026-04-27',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~deepseek/deepseek-flash-latest', {
    name: 'DeepSeek Flash Latest',
    created: '2026-09-14',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 0.02,
      output: 0.1,
      cache_read: 0.018,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~deepseek/deepseek-flash-latest:tee', {
    name: 'DeepSeek Flash Latest (TEE)',
    created: '2026-09-14',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.21,
      output: 1.1,
      cache_read: 0.0021,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~deepseek/deepseek-pro-latest', {
    name: 'DeepSeek Pro Latest',
    created: '2026-09-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 393216,
    },
    cost: {
      input: 1.32,
      output: 3.96,
      cache_read: 0.044,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~deepseek/deepseek-v4-flash-latest', {
    name: 'DeepSeek V4 Flash Latest',
    created: '2026-08-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.06,
      output: 0.18,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~google/gemini-carbon-latest', {
    name: 'Gemini Carbon Latest',
    created: '2026-11-30',
    modalities: {
      input: ['audio', 'pdf', 'image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~google/gemini-flash-latest', {
    name: 'Gemini Flash Latest',
    created: '2026-04-27',
    knowledge: '2025-01-01',
    modalities: {
      input: ['audio', 'pdf', 'image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~google/gemini-helium-latest', {
    name: 'Gemini Helium Latest',
    created: '2026-12-18',
    modalities: {
      input: ['audio', 'pdf', 'image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~google/gemini-neon-latest', {
    name: 'Gemini Neon Latest',
    created: '2026-11-30',
    modalities: {
      input: ['audio', 'pdf', 'image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~google/gemini-pro-latest', {
    name: 'Gemini Pro Latest',
    created: '2026-04-27',
    knowledge: '2025-01',
    modalities: {
      input: ['audio', 'pdf', 'image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~moonshotai/kimi-latest', {
    name: 'Kimi Latest',
    created: '2026-04-27',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 0.192,
      output: 15.9,
      cache_read: 0.182,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~moonshotai/kimi-pro-latest', {
    name: 'Kimi Pro Latest',
    created: '2026-11-30',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 0.3,
      output: 8,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~moonshotai/kimi-pro-latest:tee', {
    name: 'Kimi Pro Latest (TEE)',
    created: '2026-11-30',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65535,
    },
    cost: {
      input: 2.7,
      output: 13.5,
      cache_read: 0.27,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~openai/gpt-astra-latest', {
    name: 'GPT Astra Latest',
    created: '2026-09-11',
    modalities: {
      input: ['pdf', 'image', 'text', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~openai/gpt-luna-latest', {
    name: 'GPT Luna Latest',
    created: '2026-09-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['pdf', 'image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~openai/gpt-mini-latest', {
    name: 'GPT Mini Latest',
    created: '2026-04-27',
    knowledge: '2025-08-31',
    modalities: {
      input: ['pdf', 'image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.75,
      output: 4.5,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~openai/gpt-sol-latest', {
    name: 'GPT Sol Latest',
    created: '2026-09-11',
    knowledge: '2026-06-01',
    modalities: {
      input: ['pdf', 'image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~openai/gpt-terra-latest', {
    name: 'GPT Terra Latest',
    created: '2026-09-11',
    knowledge: '2026-06-01',
    modalities: {
      input: ['pdf', 'image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.05,
      cache_write: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~x-ai/grok-latest', {
    name: 'Grok Latest',
    created: '2026-07-08',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 450000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~z-ai/glm-flash-latest', {
    name: 'GLM Flash Latest',
    created: '2026-08-27',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 0.075,
      output: 0.25,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~z-ai/glm-flash-latest:tee', {
    name: 'GLM Flash Latest (TEE)',
    created: '2026-08-27',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 0.08,
      output: 0.5,
      cache_read: 0.012,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~z-ai/glm-latest', {
    name: 'GLM Latest',
    created: '2026-08-19',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/~z-ai/glm-latest:tee', {
    name: 'GLM Latest (TEE)',
    created: '2026-08-19',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 943718,
    },
    cost: {
      input: 1.8,
      output: 5.75,
      cache_read: 0.45,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/aion-labs/aion-2.0', {
    name: 'Aion-2.0',
    created: '2025-12-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.8,
      output: 1.6,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/aion-labs/aion-3.0', {
    name: 'Aion-3.0',
    created: '2026-05-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 3,
      output: 6,
      cache_read: 0.75,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/aion-labs/aion-3.0-mini', {
    name: 'Aion-3.0-Mini',
    created: '2026-05-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.7,
      output: 1.4,
      cache_read: 0.18,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/aion-labs/aion-3.5', {
    name: 'Aion 3.5',
    created: '2026-09-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 3,
      output: 6,
      cache_read: 0.75,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/aion-labs/aion-3.5-mini', {
    name: 'Aion 3.5 Mini',
    created: '2026-09-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.7,
      output: 1.4,
      cache_read: 0.18,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/aion-labs/aion-rp-llama-3.1-8b', {
    name: 'Aion-RP 1.0 (8B)',
    created: '2025-02-04',
    knowledge: '2023-12-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 32768,
      output: 29491,
    },
    cost: {
      input: 0.8,
      output: 1.6,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/amazon/ergo-1.0', {
    name: 'Ergo 1.0',
    created: '2026-12-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1,
      output: 3,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/amazon/ergo-1.0:tee', {
    name: 'Amazon Ergo (TEE)',
    created: '2026-12-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.6,
      output: 5.05,
      cache_read: 0.0544,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/amazon/nova-2-lite-v1', {
    name: 'Nova 2 Lite',
    created: '2025-12-02',
    knowledge: '2025-10',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.33,
      output: 2.75,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/amazon/nova-lite-v1', {
    name: 'Nova Lite 1.0',
    created: '2024-12-05',
    knowledge: '2024-10-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 5120,
    },
    cost: {
      input: 0.06,
      output: 0.24,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/amazon/nova-micro-v1', {
    name: 'Nova Micro 1.0',
    created: '2024-12-05',
    knowledge: '2024-10-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 5120,
    },
    cost: {
      input: 0.035,
      output: 0.14,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/amazon/nova-pro-v1', {
    name: 'Nova Pro 1.0',
    created: '2024-12-05',
    knowledge: '2024-10-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 5120,
    },
    cost: {
      input: 0.8,
      output: 3.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-fable-5', {
    name: 'Claude Fable 5',
    created: '2026-06-09',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-fable-5.1', {
    name: 'Claude Fable 5.1',
    created: '2026-09-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 0.25,
      cache_write: 12.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-fable-5.2', {
    name: 'Claude Fable 5.2',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.2,
      cache_write: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-haiku-4.5', {
    name: 'Claude Haiku 4.5 (latest)',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
      cache_write: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-haiku-5.5', {
    name: 'Claude Haiku 5.5',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-4.1', {
    name: 'Claude Opus 4.1 (latest)',
    created: '2025-08-05',
    knowledge: '2025-03-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 32000,
    },
    cost: {
      input: 15,
      output: 75,
      cache_read: 1.5,
      cache_write: 18.75,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-4.5', {
    name: 'Claude Opus 4.5 (latest)',
    created: '2025-11-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-4.6', {
    name: 'Claude Opus 4.6',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-4.7', {
    name: 'Claude Opus 4.7',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-4.8', {
    name: 'Claude Opus 4.8',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-5', {
    name: 'Claude Opus 5',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-5.5', {
    name: 'Claude Opus 5.5',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-opus-5.6', {
    name: 'Claude Opus 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-sonnet-4.5', {
    name: 'Claude Sonnet 4.5 (latest)',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-sonnet-4.6', {
    name: 'Claude Sonnet 4.6',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-sonnet-5', {
    name: 'Claude Sonnet 5',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-sonnet-5.5', {
    name: 'Claude Sonnet 5.5',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/anthropic/claude-sonnet-5.6', {
    name: 'Claude Sonnet 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/baidu/ernie-5.5-flash-preview', {
    name: 'ERNIE-5.5-Flash-Preview',
    created: '2026-11-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1024000,
      output: 921600,
    },
    cost: {
      input: 0.28,
      output: 1.13,
      cache_read: 0.028,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/baidu/ernie-light-dt-1.0-intl', {
    name: 'ERNIE-Light-DT-1.0',
    created: '2026-11-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1024000,
      output: 131072,
    },
    cost: {
      input: 1.13,
      output: 3.94,
      cache_read: 0.113,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/bytedance-seed/seed-2-1-turbo', {
    name: 'Seed 2.1 Turbo',
    created: '2026-06-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.5,
      output: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/bytedance-seed/seed-2.0-lite', {
    name: 'Seed 2.0 Lite',
    created: '2026-02-14',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.25,
      output: 2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/bytedance-seed/seed-2.0-mini', {
    name: 'Seed 2.0 Mini',
    created: '2026-02-14',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.1,
      output: 0.4,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/bytedance/ui-tars-1.5-7b', {
    name: 'UI-TARS 1.5 7B',
    created: '2025-04-16',
    modalities: {
      input: ['image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 2048,
    },
    cost: {
      input: 0.1,
      output: 0.2,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/cognitivecomputations/dolphin-mistral-24b-venice-edition', {
    name: 'Uncensored',
    created: '2025-07-09',
    knowledge: '2024-04-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.1,
      output: 0.45,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/cohere/command-a', {
    name: 'Command A',
    created: '2025-03-13',
    knowledge: '2024-08-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 8192,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/cohere/command-a-plus', {
    name: 'Command A+',
    created: '2026-05-20',
    knowledge: '2025-04-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 192000,
      output: 64000,
    },
    cost: {
      input: 0.3,
      output: 1.5,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/cohere/command-r-08-2024', {
    name: 'Command R',
    created: '2024-08-30',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/cohere/command-r-plus-08-2024', {
    name: 'Command R+',
    created: '2024-08-30',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/cohere/command-r7b-12-2024', {
    name: 'Command R7B',
    created: '2024-12-13',
    knowledge: '2024-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 0.0375,
      output: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-chat', {
    name: 'DeepSeek Chat',
    created: '2025-12-01',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 16000,
    },
    cost: {
      input: 0.2574,
      output: 1.0287,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-chat-v3-0324', {
    name: 'DeepSeek V3 0324',
    created: '2025-03-24',
    knowledge: '2024-07-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 147456,
    },
    cost: {
      input: 0.25,
      output: 1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-chat-v3.1', {
    name: 'DeepSeek V3.1',
    created: '2025-08-21',
    knowledge: '2025-03-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 32768,
    },
    cost: {
      input: 0.25,
      output: 0.95,
      cache_read: 0.13,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-r1-0528', {
    name: 'DeepSeek R1 0528',
    created: '2025-05-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 32768,
    },
    cost: {
      input: 0.5,
      output: 2.15,
      cache_read: 0.35,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v3.1-terminus', {
    name: 'DeepSeek-V3.1-Terminus',
    created: '2025-09-22',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 163840,
      output: 163840,
    },
    cost: {
      input: 0.27,
      output: 1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v3.2', {
    name: 'DeepSeek V3.2',
    created: '2025-12-01',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 64000,
    },
    cost: {
      input: 0.26,
      output: 0.38,
      cache_read: 0.13,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v3.2-exp', {
    name: 'DeepSeek-V3.2-Exp',
    created: '2025-09-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 163840,
      output: 163840,
    },
    cost: {
      input: 0.27,
      output: 0.41,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v3.2:tee', {
    name: 'DeepSeek V3.2 (TEE)',
    created: '2025-12-01',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 65536,
    },
    cost: {
      input: 1.42,
      output: 4.7,
      cache_read: 0.2982,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4-flash', {
    name: 'DeepSeek V4 Flash',
    created: '2026-04-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high', 'xhigh'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 393216,
    },
    cost: {
      input: 0.09,
      output: 0.18,
      cache_read: 0.018,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4-flash-0731', {
    name: 'DeepSeek V4 Flash 0731',
    created: '2026-07-31',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.06,
      output: 0.18,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4-flash-vision-exp', {
    name: 'DeepSeek V4 Flash Vision Exp',
    created: '2026-08-21',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.2156,
      output: 0.6468,
      cache_read: 0.0069,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4-pro', {
    name: 'DeepSeek V4 Pro',
    created: '2026-04-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high', 'xhigh'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 393216,
    },
    cost: {
      input: 0.89,
      output: 1.5069,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4-pro-0813', {
    name: 'DeepSeek V4 Pro 0813',
    created: '2026-08-13',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 393216,
    },
    cost: {
      input: 1.32,
      output: 3.96,
      cache_read: 0.044,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4.1-flash', {
    name: 'DeepSeek V4.1 Flash',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.05,
      output: 0.24,
      cache_read: 0.018,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4.1-flash-1017', {
    name: 'DeepSeek V4.1 Flash 1017',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.04,
      output: 0.3,
      cache_read: 0.0111,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4.1-flash-1017:tee', {
    name: 'DeepSeek V4.1 Flash 1017 (TEE)',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4.1-flash-1214', {
    name: 'DeepSeek V4.1 Flash 1214',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.02,
      output: 0.1,
      cache_read: 0.018,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/deepseek/deepseek-v4.1-flash-1214:tee', {
    name: 'DeepSeek V4.1 Flash 1214 (TEE)',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.21,
      output: 1.1,
      cache_read: 0.0021,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/elorian/glimpse', {
    name: 'Glimpse',
    created: '2026-10-16',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 256000,
    },
    cost: {
      input: 0.6,
      output: 3,
      cache_read: 0.06,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/fireworks/ember-1', {
    name: 'Ember-1',
    created: '2026-09-22',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-2.5-flash-lite', {
    name: 'Gemini 2.5 Flash-Lite',
    created: '2025-07-22',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'audio', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65535,
    },
    cost: {
      input: 0.1,
      output: 0.4,
      cache_read: 0.01,
      cache_write: 0.083333,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3-flash-preview', {
    name: 'Gemini 3 Flash Preview',
    created: '2025-12-17',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.05,
      cache_write: 0.083333,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.1-flash-lite', {
    name: 'Gemini 3.1 Flash Lite',
    created: '2026-05-07',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.25,
      output: 1.5,
      cache_read: 0.025,
      cache_write: 0.083333,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.1-pro-preview', {
    name: 'Gemini 3.1 Pro Preview',
    created: '2026-02-19',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
      cache_write: 0.375,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.1-pro-preview-customtools', {
    name: 'Gemini 3.1 Pro Preview Custom Tools',
    created: '2026-02-19',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
      cache_write: 0.375,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.5-flash', {
    name: 'Gemini 3.5 Flash',
    created: '2026-05-19',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 9,
      cache_read: 0.15,
      cache_write: 0.083333,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.5-flash-lite', {
    name: 'Gemini 3.5 Flash Lite',
    created: '2026-07-21',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 2.5,
      cache_read: 0.03,
      cache_write: 0.083333,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.6-flash', {
    name: 'Gemini 3.6 Flash',
    created: '2026-07-21',
    knowledge: '2026-03',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.75,
      output: 3.75,
      cache_read: 0.075,
      cache_write: 0.041667,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.7-flash', {
    name: 'Gemini 3.7 Flash',
    created: '2026-08-13',
    knowledge: '2026-03',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.75,
      output: 3.75,
      cache_read: 0.075,
      cache_write: 0.041667,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-3.8-flash', {
    name: 'Gemini 3.8 Flash',
    created: '2026-09-02',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.75,
      output: 3.75,
      cache_read: 0.075,
      cache_write: 0.041667,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-4-argon', {
    name: 'Gemini 4 Argon',
    created: '2026-10-13',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-4-carbon', {
    name: 'Gemini 4 Carbon',
    created: '2026-11-10',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-4-hydrogen', {
    name: 'Gemini 4 Hydrogen',
    created: '2026-11-12',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-4-neon', {
    name: 'Gemini 4 Neon',
    created: '2026-11-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemini-helium', {
    name: 'Gemini Helium',
    created: '2026-12-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-2-27b-it', {
    name: 'Gemma 2 27B',
    created: '2024-07-13',
    knowledge: '2024-06-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 8192,
      output: 2048,
    },
    cost: {
      input: 0.65,
      output: 0.65,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-3-12b-it', {
    name: 'Gemma 3 12B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.05,
      output: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-3-27b-it', {
    name: 'Gemma 3 27B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.08,
      output: 0.45,
      cache_read: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-3-4b-it', {
    name: 'Gemma 3 4B IT',
    created: '2025-03-12',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.05,
      output: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-4-26b-a4b-it', {
    name: 'Gemma 4 26B A4B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.06375,
      output: 0.19125,
      cache_read: 0.031875,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-4-26b-a4b-it:free', {
    name: 'Gemma 4 26B A4B  (free)',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-4-26b-a4b-it:tee', {
    name: 'Gemma 4 26B A4B  (TEE)',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.032,
      output: 0.117,
      cache_read: 0.00864,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-4-31b-it', {
    name: 'Gemma 4 31B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.08,
      output: 0.133,
      cache_read: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-4-31b-it:free', {
    name: 'Gemma 4 31B (free)',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/google/gemma-4-31b-it:tee', {
    name: 'Gemma 4 31B (TEE)',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.095,
      output: 0.29,
      cache_read: 0.05605,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/gryphe/mythomax-l2-13b', {
    name: 'MythoMax L2 13B',
    created: '2023-08-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 4096,
      output: 3200,
    },
    cost: {
      input: 0.08,
      output: 0.11,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/ibm-granite/granite-4.2-8b', {
    name: 'Granite 4.2 8B',
    created: '2026-08-25',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 117964,
    },
    cost: {
      input: 0.06,
      output: 0.15,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/inclusionai/ling-3.1-flash', {
    name: 'Ling 3.1 Flash',
    created: '2026-09-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.4,
      output: 1.2,
      cache_read: 0.08,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/inclusionai/ling-3.2-air', {
    name: 'Ling 3.2 Air',
    created: '2026-11-24',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.5,
      output: 1,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/inclusionai/ling-3.2-flash', {
    name: 'Ling 3.2 Flash',
    created: '2026-11-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.06,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/inclusionai/lingsante-3.1-air-vl', {
    name: 'LingSante 3.1 Air VL',
    created: '2026-11-19',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.12,
      output: 0.36,
      cache_read: 0.024,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/inference-net/schematron-v2-small', {
    name: 'Schematron V2 Small',
    created: '2026-04-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.05,
      output: 0.23,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/inference-net/schematron-v2-turbo', {
    name: 'Schematron V2 Turbo',
    created: '2026-04-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.03,
      output: 0.15,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/juice/juice-1', {
    name: 'Juice 1',
    created: '2026-12-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 32000,
      output: 32000,
    },
    cost: {
      input: 4,
      output: 22,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/kt/midm-k-3.0-pro', {
    name: 'Mi:dm K 3.0 Pro',
    created: '2026-11-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 261795,
      output: 235615,
    },
    cost: {
      input: 0.2,
      output: 0.8,
      cache_read: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/liquid/lfm-2.5-24b-a2b', {
    name: 'LFM2.5-24B-A2B',
    created: '2026-10-13',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.05,
      output: 0.7,
      cache_read: 0.025,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/liquid/lfm-3-1.7b', {
    name: 'LFM3-1.7B',
    created: '2026-10-27',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 8192,
    },
    cost: {
      input: 0.08,
      output: 0.2,
      cache_read: 0.02,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/liquid/lfm-3-1.7b:free', {
    name: 'LFM3-1.7B (free)',
    created: '2026-10-27',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 8192,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta-llama/llama-3.1-70b-instruct', {
    name: 'Llama-3.1-70B-Instruct',
    created: '2024-07-23',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.72,
      output: 0.72,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta-llama/llama-3.1-8b-instruct', {
    name: 'Llama-3.1-8B-Instruct',
    created: '2024-07-23',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.02,
      output: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta-llama/llama-3.2-3b-instruct', {
    name: 'Llama 3.2 3B Instruct',
    created: '2024-09-25',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.05,
      output: 0.33,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta-llama/llama-3.3-70b-instruct', {
    name: 'Llama-3.3-70B-Instruct',
    created: '2024-12-06',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.59,
      output: 0.79,
      cache_read: 0.295,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta-llama/llama-4-maverick', {
    name: 'Llama 4 Maverick',
    created: '2025-04-05',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 32768,
    },
    cost: {
      input: 0.35,
      output: 1,
      cache_read: 0.17,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta-llama/llama-4-scout', {
    name: 'Llama 4 Scout',
    created: '2025-04-05',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 327680,
      output: 16384,
    },
    cost: {
      input: 0.1,
      output: 0.3,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta-llama/llama-guard-4-12b', {
    name: 'Llama Guard 4 12B',
    created: '2025-04-29',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 16384,
    },
    cost: {
      input: 0.18,
      output: 0.18,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-ember', {
    name: 'Muse Ember',
    created: '2026-11-09',
    modalities: {
      input: ['text', 'image', 'video', 'pdf', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.004,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-ember-1.1', {
    name: 'Muse Ember 1.1',
    created: '2026-12-08',
    modalities: {
      input: ['text', 'image', 'video', 'pdf', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.07,
      output: 0.35,
      cache_read: 0.002,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-glimmer-1.5', {
    name: 'Muse Glimmer 1.5',
    created: '2026-12-18',
    knowledge: '2026-02-28',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-glimmer-1.5:tee', {
    name: 'Muse Glimmer 1.5 (TEE)',
    created: '2026-12-18',
    knowledge: '2026-02-28',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.039,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-glimmer-30b', {
    name: 'Muse Glimmer 30B',
    created: '2026-08-10',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-spark-1.1', {
    name: 'Muse Spark 1.1',
    created: '2026-04-08',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-spark-1.2', {
    name: 'Muse Spark 1.2',
    created: '2026-08-05',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-spark-1.3', {
    name: 'Muse Spark 1.3',
    created: '2026-09-02',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-spark-open', {
    name: 'Muse Spark Open',
    created: '2026-10-15',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image', 'video', 'pdf', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/meta/muse-wonder', {
    name: 'Muse Wonder',
    created: '2026-10-12',
    modalities: {
      input: ['text', 'image', 'video', 'pdf', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/microsoft/phi-4', {
    name: 'Phi-4',
    created: '2024-12-12',
    knowledge: '2024-06',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 16384,
      output: 16384,
    },
    cost: {
      input: 0.07,
      output: 0.14,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/minimax/minimax-m2.5', {
    name: 'MiniMax-M2.5',
    created: '2026-02-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 65536,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/minimax/minimax-m2.7', {
    name: 'MiniMax-M2.7',
    created: '2026-03-18',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 196608,
      output: 131072,
    },
    cost: {
      input: 0.6,
      output: 1.8,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/minimax/minimax-m3', {
    name: 'MiniMax-M3',
    created: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 512000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/minimax/minimax-m3.1-flash', {
    name: 'MiniMax-M3.1-Flash',
    created: '2026-10-19',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.075,
      output: 0.3,
      cache_read: 0.0075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/minimax/minimax-m4', {
    name: 'MiniMax-M4',
    created: '2026-12-03',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.8,
      output: 3.1,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/codestral-2508', {
    name: 'Codestral 25.08',
    created: '2025-07-30',
    status: 'deprecated',
    modalities: {
      input: ['text', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 204800,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/ministral-14b-2512', {
    name: 'Ministral 3 14B 2512',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 209715,
    },
    cost: {
      input: 0.2,
      output: 0.2,
      cache_read: 0.02,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/ministral-3b-2512', {
    name: 'Ministral 3 3B 2512',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 104857,
    },
    cost: {
      input: 0.1,
      output: 0.1,
      cache_read: 0.01,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/ministral-8b-2512', {
    name: 'Ministral 3 8B 2512',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 209715,
    },
    cost: {
      input: 0.15,
      output: 0.15,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-5-flash', {
    name: 'Mistral 5 Flash',
    created: '2026-12-17',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.084,
      output: 0.24,
      cache_read: 0.01,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-5-nano', {
    name: 'Mistral 5 Nano',
    created: '2026-12-17',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.042,
      output: 0.12,
      cache_read: 0.005,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-large-2512', {
    name: 'Mistral Large 3',
    created: '2025-12-02',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 209715,
    },
    cost: {
      input: 0.5,
      output: 1.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-large-4-0', {
    name: 'Mistral Large 4',
    created: '2026-10-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.7,
      output: 2.1,
      cache_read: 0.07,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-medium-3-5', {
    name: 'Mistral Medium 3.5',
    created: '2026-04-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 209715,
    },
    cost: {
      input: 1.5,
      output: 7.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-nemo', {
    name: 'Mistral Nemo',
    created: '2024-07-18',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.029,
      output: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-nemo:tee', {
    name: 'Mistral Nemo (TEE)',
    created: '2024-07-18',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.03,
      output: 0.03,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-small-24b-instruct-2501', {
    name: 'Mistral Small 3',
    created: '2025-01-30',
    knowledge: '2023-10-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 16384,
    },
    cost: {
      input: 0.05,
      output: 0.08,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-small-2603', {
    name: 'Mistral Small 4',
    created: '2026-03-16',
    knowledge: '2025-06',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 209715,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-small-3.1-24b-instruct', {
    name: 'Mistral Small 3.1 24B',
    created: '2025-03-17',
    knowledge: '2023-10-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 102400,
    },
    cost: {
      input: 0.351,
      output: 0.555,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/mistral-small-3.2-24b-instruct', {
    name: 'Mistral Small 3.2 24B',
    created: '2025-06-20',
    knowledge: '2023-10-31',
    modalities: {
      input: ['image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.075,
      output: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/pixtral-large-2502', {
    name: 'Pixtral Large (25.02)',
    created: '2025-04-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 102400,
    },
    cost: {
      input: 2,
      output: 6,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/mistralai/voxtral-small-24b-2507', {
    name: 'Voxtral Small 24B 2507',
    created: '2025-07-15',
    modalities: {
      input: ['text', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 26214,
    },
    cost: {
      input: 0.1,
      output: 0.3,
      cache_read: 0.01,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/moonshotai/kimi-k2.5', {
    name: 'Kimi K2.5',
    created: '2026-01-27',
    knowledge: '2025-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.6,
      output: 3,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/moonshotai/kimi-k2.6', {
    name: 'Kimi K2.6',
    created: '2026-04-20',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.65,
      output: 3.41,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/moonshotai/kimi-k2.7-code', {
    name: 'Kimi K2.7 Code',
    created: '2026-06-12',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.63,
      output: 3.5,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/moonshotai/kimi-k3', {
    name: 'Kimi K3',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.192,
      output: 15.9,
      cache_read: 0.182,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/moonshotai/kimi-k3.1-pro', {
    name: 'Kimi K3.1 Pro',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.3,
      output: 8,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/moonshotai/kimi-k3.1-pro:tee', {
    name: 'Kimi K3.1 Pro (TEE)',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65535,
    },
    cost: {
      input: 2.7,
      output: 13.5,
      cache_read: 0.27,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/moonshotai/kimi-k3.2-flash', {
    name: 'Kimi K3.2 Flash',
    created: '2026-12-22',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/morph/morph-v3-fast', {
    name: 'Morph V3 Fast',
    created: '2025-07-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.8,
      output: 1.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/morph/morph-v3-large', {
    name: 'Morph V3 Large',
    created: '2025-07-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.9,
      output: 1.9,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/motif-technologies/motif-3', {
    name: 'Motif 3',
    created: '2026-11-02',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 235929,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nex-agi/nex-ic', {
    name: 'Nex-IC',
    created: '2026-12-17',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 235929,
    },
    cost: {
      input: 0.6,
      output: 2.4,
      cache_read: 0.012,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', {
    name: 'Nemotron 3 Nano Omni (free)',
    created: '2026-04-28',
    modalities: {
      input: ['text', 'image', 'video', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 65536,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3-super-120b-a12b', {
    name: 'Nemotron 3 Super 120B A12B',
    created: '2026-03-11',
    knowledge: '2025-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.075,
      output: 0.4,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3-ultra-550b-a55b', {
    name: 'Nemotron 3 Ultra 550B A55B',
    created: '2026-06-04',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 128000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3-ultra-550b-a55b:free', {
    name: 'Nemotron 3 Ultra (free)',
    created: '2026-06-04',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3.5-lightning', {
    name: 'Nemotron 3.5 Lightning 30B A3B',
    created: '2026-08-11',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.05,
      output: 0.16,
      cache_read: 0.01,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3.5-lightning:free', {
    name: 'Nemotron 3.5 Lightning (free)',
    created: '2026-08-11',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3.5-super-vl', {
    name: 'Nemotron 3.5 Super VL',
    created: '2026-10-15',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 8192,
    },
    cost: {
      input: 0.15,
      output: 0.47,
      cache_read: 0.02,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/nvidia/nemotron-3.5-super-vl:free', {
    name: 'Nemotron 3.5 Super VL (free)',
    created: '2026-10-15',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4.1', {
    name: 'GPT-4.1',
    created: '2025-04-14',
    knowledge: '2024-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 2,
      output: 8,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4.1-mini', {
    name: 'GPT-4.1 mini',
    created: '2025-04-14',
    knowledge: '2024-06',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 0.4,
      output: 1.6,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4.1-nano', {
    name: 'GPT-4.1 nano',
    created: '2025-04-14',
    knowledge: '2024-06',
    modalities: {
      input: ['image', 'text', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 0.1,
      output: 0.4,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4o', {
    name: 'GPT-4o',
    created: '2024-05-13',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 2.5,
      output: 10,
      cache_read: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4o-2024-05-13', {
    name: 'GPT-4o (2024-05-13)',
    created: '2024-05-13',
    knowledge: '2023-10',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 5,
      output: 15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4o-2024-08-06', {
    name: 'GPT-4o (2024-08-06)',
    created: '2024-08-06',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 2.5,
      output: 10,
      cache_read: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4o-2024-11-20', {
    name: 'GPT-4o (2024-11-20)',
    created: '2024-11-20',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 2.5,
      output: 10,
      cache_read: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4o-mini', {
    name: 'GPT-4o mini',
    created: '2024-07-18',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-4o-mini-2024-07-18', {
    name: 'GPT-4o-mini (2024-07-18)',
    created: '2024-07-18',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5', {
    name: 'GPT-5',
    created: '2025-08-07',
    knowledge: '2024-09-30',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5-mini', {
    name: 'GPT-5 Mini',
    created: '2025-08-07',
    knowledge: '2024-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.25,
      output: 2,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5-nano', {
    name: 'GPT-5 Nano',
    created: '2025-08-07',
    knowledge: '2024-05-31',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.05,
      output: 0.4,
      cache_read: 0.01,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.1', {
    name: 'GPT-5.1',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    modalities: {
      input: ['image', 'text', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.1-codex', {
    name: 'GPT-5.1 Codex',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.13,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.1-codex-max', {
    name: 'GPT-5.1 Codex Max',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.1-codex-mini', {
    name: 'GPT-5.1 Codex mini',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.25,
      output: 2,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.2', {
    name: 'GPT-5.2',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['pdf', 'image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.2-codex', {
    name: 'GPT-5.2 Codex',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.2-pro', {
    name: 'GPT-5.2 Pro',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['image', 'text', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 21,
      output: 168,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.3-codex', {
    name: 'GPT-5.3 Codex',
    created: '2026-02-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.4', {
    name: 'GPT-5.4',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.5,
      output: 15,
      cache_read: 0.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.4-mini', {
    name: 'GPT-5.4 mini',
    created: '2026-03-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['pdf', 'image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.75,
      output: 4.5,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.4-nano', {
    name: 'GPT-5.4 nano',
    created: '2026-03-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['pdf', 'image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.25,
      cache_read: 0.02,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.4-pro', {
    name: 'GPT-5.4 Pro',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 30,
      output: 180,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.5', {
    name: 'GPT-5.5',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.5-pro', {
    name: 'GPT-5.5 Pro',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 30,
      output: 180,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.6-luna', {
    name: 'GPT-5.6 Luna',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.2,
      cache_read: 0.02,
      cache_write: 0.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.6-luna-pro', {
    name: 'GPT-5.6 Luna Pro',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.2,
      cache_read: 0.02,
      cache_write: 0.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.6-sol', {
    name: 'GPT-5.6 Sol',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.6-sol-pro', {
    name: 'GPT-5.6 Sol Pro',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.6-terra', {
    name: 'GPT-5.6 Terra',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-5.6-terra-pro', {
    name: 'GPT-5.6 Terra Pro',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6-astra', {
    name: 'GPT-6 Astra',
    created: '2026-09-04',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6-astra-pro', {
    name: 'GPT-6 Astra Pro',
    created: '2026-09-04',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6-luna', {
    name: 'GPT-6 Luna',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6-luna-pro', {
    name: 'GPT-6 Luna Pro',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6-sol', {
    name: 'GPT-6 Sol',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6-sol-pro', {
    name: 'GPT-6 Sol Pro',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.1-sol', {
    name: 'GPT-6.1 Sol',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.1-sol-pro', {
    name: 'GPT-6.1 Sol Pro',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.1-terra', {
    name: 'GPT-6.1 Terra',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.05,
      cache_write: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.1-terra-pro', {
    name: 'GPT-6.1 Terra Pro',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.05,
      cache_write: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.2-astra', {
    name: 'GPT-6.2 Astra',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.2-astra-pro', {
    name: 'GPT-6.2 Astra Pro',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.2-sol', {
    name: 'GPT-6.2 Sol',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.2-sol-pro', {
    name: 'GPT-6.2 Sol Pro',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-6.3-astra', {
    name: 'GPT-6.3 Astra',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-chat-latest', {
    name: 'GPT Chat Latest',
    created: '2026-05-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-oss-120b', {
    name: 'GPT OSS 120B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.09,
      output: 0.36,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-oss-120b:tee', {
    name: 'gpt-oss-120b (TEE)',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.12,
      output: 0.5,
      cache_read: 0.042,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-oss-20b', {
    name: 'GPT OSS 20B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.03,
      output: 0.13,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openai/gpt-oss-safeguard-20b', {
    name: 'GPT OSS Safeguard 20B',
    created: '2025-10-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 0.17,
      output: 0.36,
      cache_read: 0.09,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/openrouter/free', {
    name: 'Free Models Router',
    created: '2026-02-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 8000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/particle-ai/particle-1', {
    name: 'Particle-1',
    created: '2026-10-28',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.07,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/particle-ai/particle-1:free', {
    name: 'Particle-1 (free)',
    created: '2026-10-28',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/perceptron/perceptron-mk1', {
    name: 'Perceptron Mk1',
    created: '2026-05-12',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 8192,
    },
    cost: {
      input: 0.15,
      output: 1.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/perceptron/perceptron-mk1.5', {
    name: 'Perceptron Mk1.5',
    created: '2026-09-25',
    modalities: {
      input: ['text', 'image', 'video', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 36864,
      output: 8192,
    },
    cost: {
      input: 0.15,
      output: 1.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/perplexity/sonar', {
    name: 'Sonar',
    created: '2025-01-27',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 127072,
      output: 114364,
    },
    cost: {
      input: 1,
      output: 1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/perplexity/sonar-deep-research', {
    name: 'Sonar Deep Research',
    created: '2025-03-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 115200,
    },
    cost: {
      input: 2,
      output: 8,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/perplexity/sonar-pro', {
    name: 'Sonar Pro',
    created: '2025-03-07',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 8000,
    },
    cost: {
      input: 3,
      output: 15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/perplexity/sonar-pro-search', {
    name: 'Sonar Pro Search',
    created: '2025-10-30',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 8000,
    },
    cost: {
      input: 3,
      output: 15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/perplexity/sonar-reasoning-pro', {
    name: 'Sonar Reasoning Pro',
    created: '2025-03-07',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 115200,
    },
    cost: {
      input: 2,
      output: 8,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/prime-intellect/intellect-4', {
    name: 'INTELLECT-4',
    created: '2026-12-19',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.1,
      output: 0.4,
      cache_read: 0.01,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/prime-intellect/intellect-4:free', {
    name: 'INTELLECT-4 (free)',
    created: '2026-12-19',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/prism-ml/ternary-bonsai-2-27b', {
    name: 'Ternary Bonsai 2 27B',
    created: '2026-09-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.075,
      output: 0.5,
      cache_read: 0.0375,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/prism-ml/ternary-bonsai-2-9b', {
    name: 'Ternary Bonsai 2 9B',
    created: '2026-10-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.08,
      output: 0.13,
      cache_read: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen-2.5-72b-instruct', {
    name: 'Qwen2.5 72B Instruct',
    created: '2024-09-19',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 16384,
    },
    cost: {
      input: 0.36,
      output: 0.4,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen-2.5-coder-32b-instruct', {
    name: 'Qwen2.5-Coder-32B-Instruct',
    created: '2024-11-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 32768,
      output: 8192,
    },
    cost: {
      input: 0.66,
      output: 1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen-plus', {
    name: 'Qwen Plus',
    created: '2024-01-25',
    knowledge: '2024-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 32768,
    },
    cost: {
      input: 0.26,
      output: 0.78,
      cache_read: 0.052,
      cache_write: 0.325,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen2.5-vl-72b-instruct', {
    name: 'Qwen2.5-VL 72B Instruct',
    created: '2025-01-26',
    knowledge: '2024-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.8,
      output: 1,
      cache_read: 0.4,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-14b', {
    name: 'Qwen3 14B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 40960,
      output: 16384,
    },
    cost: {
      input: 0.12,
      output: 0.24,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-235b-a22b-2507', {
    name: 'Qwen3 235B A22B Instruct 2507',
    created: '2025-07-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.09,
      output: 0.55,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-30b-a3b', {
    name: 'Qwen3 30B A3B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 40960,
      output: 16384,
    },
    cost: {
      input: 0.12,
      output: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-30b-a3b-instruct-2507', {
    name: 'Qwen3 30B-A3B Instruct 2507',
    created: '2025-07-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.09,
      output: 0.3,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-30b-a3b-instruct-2507:tee', {
    name: 'Qwen3 30B A3B Instruct 2507 (TEE)',
    created: '2025-07-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.1,
      output: 0.32,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-32b', {
    name: 'Qwen3 32B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 16384,
    },
    cost: {
      input: 0.08,
      output: 0.28,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-coder', {
    name: 'Qwen3 Coder 480B A35B',
    created: '2025-07-22',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 1,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-coder-30b-a3b-instruct', {
    name: 'Qwen3-Coder 30B-A3B Instruct',
    created: '2025-07-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.07,
      output: 0.28,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-coder-flash', {
    name: 'Qwen3 Coder Flash',
    created: '2025-07-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0.195,
      output: 0.975,
      cache_read: 0.039,
      cache_write: 0.24375,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-coder-next', {
    name: 'Qwen3 Coder Next',
    created: '2026-02-03',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.12,
      output: 0.8,
      cache_read: 0.07,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-coder-next:tee', {
    name: 'Qwen3 Coder Next (TEE)',
    created: '2026-02-03',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.11,
      output: 0.8,
      cache_read: 0.0495,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-next-80b-a3b-instruct', {
    name: 'Qwen3-Next 80B-A3B Instruct',
    created: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.09,
      output: 1.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-vl-235b-a22b-instruct', {
    name: 'Qwen3 VL 235B A22B Instruct',
    created: '2025-09-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.21,
      output: 1.9,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-vl-30b-a3b-instruct', {
    name: 'Qwen3 VL 30B A3B Instruct',
    created: '2025-10-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-vl-30b-a3b-instruct:tee', {
    name: 'Qwen3 VL 30B A3B Instruct (TEE)',
    created: '2025-10-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 16384,
    },
    cost: {
      input: 0.17,
      output: 0.65,
      cache_read: 0.085,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3-vl-8b-instruct', {
    name: 'Qwen3 VL 8B Instruct',
    created: '2025-10-15',
    modalities: {
      input: ['image', 'text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.25,
      output: 0.75,
      cache_read: 0.12,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-122b-a10b', {
    name: 'Qwen3.5 122B-A10B',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.26,
      output: 2.08,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-27b', {
    name: 'Qwen3.5 27B',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 81920,
    },
    cost: {
      input: 0.26,
      output: 2.6,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-27b:tee', {
    name: 'Qwen3.5-27B (TEE)',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.225,
      output: 1.88,
      cache_read: 0.05625,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-35b-a3b', {
    name: 'Qwen3.5 35B-A3B',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 81920,
    },
    cost: {
      input: 0.14,
      output: 1,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-397b-a17b', {
    name: 'Qwen3.5 397B-A17B',
    created: '2026-02-15',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.5,
      output: 3.6,
      cache_read: 0.3,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-9b', {
    name: 'Qwen3.5 9B',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 40960,
    },
    cost: {
      input: 0.085,
      output: 0.125,
      cache_read: 0.0765,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-flash-02-23', {
    name: 'Qwen3.5-Flash',
    created: '2026-02-25',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0.065,
      output: 0.26,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-plus-02-15', {
    name: 'Qwen3.5 Plus 2026-02-15',
    created: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0.26,
      output: 1.56,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.5-plus-20260420', {
    name: 'Qwen3.5 Plus 2026-04-20',
    created: '2026-04-27',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 1.8,
      cache_read: 0.03,
      cache_write: 0.375,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.6-27b', {
    name: 'Qwen3.6 27B',
    created: '2026-04-22',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.45,
      output: 3.2,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.6-27b:tee', {
    name: 'Qwen3.6 27B (TEE)',
    created: '2026-04-22',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.31,
      output: 3.04,
      cache_read: 0.1178,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.6-35b-a3b', {
    name: 'Qwen3.6 35B-A3B',
    created: '2026-04-17',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.12,
      output: 0.9,
      cache_read: 0.108,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.6-flash', {
    name: 'Qwen3.6 Flash',
    created: '2026-04-27',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0.1875,
      output: 1.125,
      cache_read: 0.01875,
      cache_write: 0.234375,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.6-plus', {
    name: 'Qwen3.6 Plus',
    created: '2026-04-02',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 0.325,
      output: 1.95,
      cache_read: 0.0325,
      cache_write: 0.40625,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.7-flash', {
    name: 'Qwen3.7 Flash',
    created: '2026-07-15',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.03,
      output: 0.13,
      cache_read: 0.006,
      cache_write: 0.038,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.7-max', {
    name: 'Qwen3.7 Max',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.475,
      output: 4.425,
      cache_read: 0.295,
      cache_write: 1.84375,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.7-plus', {
    name: 'Qwen3.7 Plus',
    created: '2026-06-02',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.32,
      output: 1.28,
      cache_read: 0.064,
      cache_write: 0.4,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.8-2.4t-a95b', {
    name: 'Qwen3.8 2.4T A95B',
    created: '2026-08-12',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.8-27b', {
    name: 'Qwen3.8 27B',
    created: '2026-08-14',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1024000,
      output: 131072,
    },
    cost: {
      input: 0.06,
      output: 1.96,
      cache_read: 0.059,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.8-27b:tee', {
    name: 'Qwen3.8 27B (TEE)',
    created: '2026-08-14',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.04,
      output: 1.25,
      cache_read: 0.01632,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.8-flash', {
    name: 'Qwen3.8 Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.47,
      cache_read: 0.016,
      cache_write: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.8-max-0902', {
    name: 'Qwen3.8 Max 0902',
    created: '2026-09-02',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
      cache_write: 2.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.8-max-prime', {
    name: 'Qwen 3.8 Max Prime',
    created: '2026-09-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 4,
      output: 12,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen3.8-omni-flash', {
    name: 'Qwen3.8 Omni Flash',
    created: '2026-09-17',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.47,
      cache_read: 0.016,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen4-35b-a3b', {
    name: 'Qwen4 35B-A3B',
    created: '2026-12-04',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.02,
      output: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen4-35b-a3b:tee', {
    name: 'Qwen4 35B A3B (TEE)',
    created: '2026-12-04',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.029,
      output: 0.175,
      cache_read: 0.00145,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/qwen/qwen4-max', {
    name: 'Qwen4 Max',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.425,
      output: 4.275,
      cache_read: 0.07125,
      cache_write: 1.78125,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/radixark/daisyrose-27b', {
    name: 'DaisyRose-27B',
    created: '2026-11-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.2,
      output: 2.5,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/recursive/flint-v1.1:free', {
    name: 'Flint 1.1 (free)',
    created: '2026-12-02',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 235929,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/reflection/beam-1.0-501b-a23b', {
    name: 'Beam 1.0 501B A23B',
    created: '2026-10-05',
    knowledge: '2026-06-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.125,
      output: 0.4,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/rekaai/reka-edge', {
    name: 'Reka Edge',
    created: '2026-03-11',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 16384,
      output: 14745,
    },
    cost: {
      input: 0.1,
      output: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/rekaai/reka-flash-3', {
    name: 'Reka Flash 3',
    created: '2025-03-10',
    knowledge: '2025-01-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 65536,
      output: 58982,
    },
    cost: {
      input: 0.1,
      output: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/relace/relace-apply-3', {
    name: 'Relace Apply 3',
    created: '2025-09-26',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 256000,
      output: 128000,
    },
    cost: {
      input: 0.85,
      output: 1.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/relace/relace-search', {
    name: 'Relace Search',
    created: '2025-12-08',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 3,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/ricursiveai/ripple-65b-preview', {
    name: 'Ripple 65B Preview',
    created: '2026-11-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.2,
      output: 0.6,
      cache_read: 0.02,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/sakana/fugu-max', {
    name: 'Fugu Max',
    created: '2026-09-11',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/sakana/fugu-ultra', {
    name: 'Fugu Ultra',
    created: '2026-06-15',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/sakana/fugu-ultra-v2', {
    name: 'Fugu Ultra v2',
    created: '2026-09-11',
    knowledge: '2026-08-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/sakana/sakana-namazu', {
    name: 'Sakana Namazu',
    created: '2026-08-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 1.9,
      output: 6,
      cache_read: 0.3,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/sao10k/l3-lunaris-8b', {
    name: 'Llama 3 8B Lunaris',
    created: '2024-08-13',
    knowledge: '2023-12-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 8192,
      output: 7372,
    },
    cost: {
      input: 0.04,
      output: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/scaledown/extract', {
    name: 'Extract',
    created: '2026-10-13',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 900000,
    },
    cost: {
      input: 0.04,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/scaledown/summarize', {
    name: 'Summarize',
    created: '2026-10-13',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 4000,
    },
    cost: {
      input: 0.04,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/scaledown/toolcall-fast', {
    name: 'Toolcall Fast',
    created: '2026-12-15',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 100000,
      output: 90000,
    },
    cost: {
      input: 0.04,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/scaledown/toolcall:free', {
    name: 'Toolcall (free)',
    created: '2026-12-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 900000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/stepfun/step-3.7-flash', {
    name: 'Step 3.7 Flash',
    created: '2026-05-29',
    knowledge: '2026-03-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 256000,
    },
    cost: {
      input: 0.2,
      output: 1.15,
      cache_read: 0.04,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/stepfun/step-5', {
    name: 'Step 5',
    created: '2026-12-01',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1,
      output: 2.7,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/subquadratic/subq-savant-1.5', {
    name: 'SubQ Savant 1.5',
    created: '2026-12-21',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 4194304,
      output: 32768,
    },
    cost: {
      input: 0.05,
      output: 0.25,
      cache_read: 0.005,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tencent/hy-mt2-1.8b', {
    name: 'Hy-MT2-1.8B',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 8192,
      output: 4096,
    },
    cost: {
      input: 0.044,
      output: 0.177,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tencent/hy-mt2-30b-a3b', {
    name: 'Hy-MT2-30B-A3B',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 8192,
      output: 4096,
    },
    cost: {
      input: 0.074,
      output: 0.295,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tencent/hy-mt2-7b', {
    name: 'Hy-MT2-7B',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 8192,
      output: 4096,
    },
    cost: {
      input: 0.074,
      output: 0.295,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tencent/hy4', {
    name: 'Hy4',
    created: '2026-11-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.417,
      output: 1.2505,
      cache_read: 0.021,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tencent/hy4-flash', {
    name: 'Hy4 flash',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.035,
      output: 0.1405,
      cache_read: 0.0015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tencent/hy4.1-flash', {
    name: 'Hy4.1 flash',
    created: '2026-12-24',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.035,
      output: 0.1405,
      cache_read: 0.0015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tencent/hy4.1-flash:tee', {
    name: 'Hy4.1 flash (TEE)',
    created: '2026-12-24',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.6,
      output: 2.4,
      cache_read: 0.06,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thedrummer/cydonia-24b-v4.1', {
    name: 'Cydonia 24B V4.1',
    created: '2025-09-27',
    knowledge: '2024-04-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 117964,
    },
    cost: {
      input: 0.3,
      output: 0.5,
      cache_read: 0.15,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thedrummer/skyfall-36b-v2', {
    name: 'Skyfall 36B V2',
    created: '2025-03-10',
    knowledge: '2024-06-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 29491,
    },
    cost: {
      input: 0.55,
      output: 0.8,
      cache_read: 0.25,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thedrummer/unslopnemo-12b', {
    name: 'UnslopNemo 12B',
    created: '2024-11-08',
    knowledge: '2024-04-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 1024000,
      output: 819200,
    },
    cost: {
      input: 0.4,
      output: 0.4,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thinkingmachines/inkling', {
    name: 'Inkling',
    created: '2026-07-15',
    knowledge: '2026-04',
    modalities: {
      input: ['text', 'image', 'audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 1.2,
      output: 5,
      cache_read: 0.27,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thinkingmachines/inkling-2-mini', {
    name: 'Inkling 2 Mini',
    created: '2026-11-20',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.02475,
      output: 0.099,
      cache_read: 0.01176,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thinkingmachines/inkling-2-mini:tee', {
    name: 'Inkling 2 Mini (TEE)',
    created: '2026-11-20',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.06,
      output: 0.24,
      cache_read: 0.02838,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thinkingmachines/inkling-2-small', {
    name: 'Inkling 2 Small',
    created: '2026-11-05',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/thinkingmachines/inkling-2-small:tee', {
    name: 'Inkling 2 Small (TEE)',
    created: '2026-11-05',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 262144,
    },
    cost: {
      input: 0.3,
      output: 1,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/tngtech/deepseek-r1t2-chimera', {
    name: 'DeepSeek R1T2 Chimera',
    created: '2025-07-02',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 1,
      output: 2.625,
      cache_read: 0.02,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/upstage/solar-mini-4-5', {
    name: 'Solar Mini 4.5',
    created: '2026-12-03',
    knowledge: '2026-08',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 131072,
    },
    cost: {
      input: 0.03,
      output: 0.12,
      cache_read: 0.003,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/upstage/solar-pro-4-contributor', {
    name: 'Solar Pro 4 Contributor',
    created: '2026-11-24',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 131072,
    },
    cost: {
      input: 0.09,
      output: 0.36,
      cache_read: 0.018,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/upstage/solar-pro4', {
    name: 'Solar Pro 4',
    created: '2026-08-06',
    knowledge: '2026-02',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/writer/palmyra-x5', {
    name: 'Palmyra X5',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 1040000,
      output: 8192,
    },
    cost: {
      input: 0.6,
      output: 6,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/x-ai/grok-4.20', {
    name: 'Grok 4.20',
    created: '2026-03-31',
    knowledge: '2025-09-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 1800000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/x-ai/grok-4.20-multi-agent', {
    name: 'Grok 4.20 Multi-Agent',
    created: '2026-03-09',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/x-ai/grok-4.3', {
    name: 'Grok 4.3',
    created: '2026-04-17',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/x-ai/grok-4.5', {
    name: 'Grok 4.5',
    created: '2026-07-08',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.3,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/x-ai/grok-4.6', {
    name: 'Grok 4.6',
    created: '2026-08-12',
    knowledge: '2026-02-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/x-ai/grok-4.7', {
    name: 'Grok 4.7',
    created: '2026-09-21',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/xiaomi/mimo-v2.6-flash', {
    name: 'MiMo-V2.6-Flash',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.14,
      output: 0.28,
      cache_read: 0.0028,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/xiaomi/mimo-v2.6-flash-mopd', {
    name: 'MiMo-V2.6-Flash-MOPD',
    created: '2026-09-27',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 32768,
    },
    cost: {
      input: 0.5,
      output: 1,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/xiaomi/mimo-v2.6-pro', {
    name: 'MiMo-V2.6-Pro',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.435,
      output: 0.87,
      cache_read: 0.0036,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/xiaomi/mimo-v2.6-pro-ultraspeed', {
    name: 'MiMo-V2.6-Pro-UltraSpeed',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image', 'audio', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 4.35,
      output: 8.7,
      cache_read: 0.036,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-4.5-air', {
    name: 'GLM-4.5-Air',
    created: '2025-07-28',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 98304,
    },
    cost: {
      input: 0.2,
      output: 1.1,
      cache_read: 0.03,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-4.6', {
    name: 'GLM-4.6',
    created: '2025-09-30',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 0.5,
      output: 2,
      cache_read: 0.1,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-4.6v', {
    name: 'GLM-4.6V',
    created: '2025-12-08',
    knowledge: '2025-04',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.05,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-4.7', {
    name: 'GLM-4.7',
    created: '2025-12-22',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 0.4,
      output: 1.75,
      cache_read: 0.08,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-4.7-flash', {
    name: 'GLM-4.7-Flash',
    created: '2026-01-19',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.0605,
      output: 0.4,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5', {
    name: 'GLM-5',
    created: '2026-02-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 204800,
      output: 128000,
    },
    cost: {
      input: 0.6,
      output: 1.92,
      cache_read: 0.12,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.1', {
    name: 'GLM-5.1',
    created: '2026-04-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 204800,
      output: 65535,
    },
    cost: {
      input: 1.95,
      output: 6.2,
      cache_read: 0.312,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.1:tee', {
    name: 'GLM 5.1 (TEE)',
    created: '2026-04-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202752,
      output: 65535,
    },
    cost: {
      input: 1.95,
      output: 6.2,
      cache_read: 0.312,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.2', {
    name: 'GLM-5.2',
    created: '2026-06-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high', 'xhigh'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.62,
      output: 2.42,
      cache_read: 0.14,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3', {
    name: 'GLM-5.3',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.45,
      output: 2,
      cache_read: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3-flash', {
    name: 'GLM-5.3-Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.075,
      output: 0.25,
      cache_read: 0.015,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3-flash:tee', {
    name: 'GLM 5.3 Flash (TEE)',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.08,
      output: 0.5,
      cache_read: 0.012,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3-flashx', {
    name: 'GLM-5.3-FlashX',
    created: '2026-09-18',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.37,
      output: 1.25,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3-flashx-legal', {
    name: 'GLM-5.3-FlashX-Legal',
    created: '2026-11-02',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.37,
      output: 1.25,
      cache_read: 0.075,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3-prime', {
    name: 'GLM 5.3 Prime',
    created: '2026-09-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.68,
      output: 5.28,
      cache_read: 0.336,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3:free', {
    name: 'GLM 5.3 (free)',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.3:tee', {
    name: 'GLM 5.3 (TEE)',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.8,
      output: 5.75,
      cache_read: 0.45,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5.4', {
    name: 'GLM-5.4',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
    },
    providers: ['openrouter'],
  }),
  model('openrouter/z-ai/glm-5v-turbo', {
    name: 'GLM-5V-Turbo',
    created: '2026-04-02',
    modalities: {
      input: ['image', 'text', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202752,
      output: 131072,
    },
    cost: {
      input: 1.2,
      output: 4,
      cache_read: 0.24,
    },
    providers: ['openrouter'],
  }),
  model('perplexity/sonar', {
    name: 'Sonar',
    created: '2025-01-21',
    knowledge: '2025-09-01',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 1,
      output: 1,
    },
    providers: ['perplexity'],
  }),
  model('perplexity/sonar-deep-research', {
    name: 'Perplexity Sonar Deep Research',
    created: '2025-02-01',
    knowledge: '2025-01',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 32768,
    },
    cost: {
      input: 2,
      output: 8,
    },
    providers: ['perplexity'],
  }),
  model('perplexity/sonar-pro', {
    name: 'Sonar Pro',
    created: '2025-01-21',
    knowledge: '2025-09-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 8192,
    },
    cost: {
      input: 3,
      output: 15,
    },
    providers: ['perplexity'],
  }),
  model('perplexity/sonar-reasoning-pro', {
    name: 'Sonar Reasoning Pro',
    created: '2024-01-01',
    knowledge: '2025-09-01',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 2,
      output: 8,
    },
    providers: ['perplexity'],
  }),
  model('togetherai/deepseek-ai/DeepSeek-V4.1-Flash', {
    name: 'DeepSeek V4.1 Flash',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/deepseek-ai/DeepSeek-V4.1-Flash-1017', {
    name: 'DeepSeek V4.1 Flash 1017',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/deepseek-ai/DeepSeek-V4.1-Flash-1017-fast', {
    name: 'DeepSeek V4.1 Flash 1017 Fast',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.6,
      output: 2.4,
      cache_read: 0.012,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/deepseek-ai/DeepSeek-V4.1-Flash-1017-spot', {
    name: 'DeepSeek V4.1 Flash 1017 Spot',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.2,
      output: 0.8,
      cache_read: 0.004,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/deepseek-ai/DeepSeek-V4.1-Flash-1214', {
    name: 'DeepSeek V4.1 Flash 1214',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.24,
      output: 0.96,
      cache_read: 0.0048,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/deepseek-ai/DeepSeek-V4.1-Flash-1214-fast', {
    name: 'DeepSeek V4.1 Flash 1214 Fast',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.48,
      output: 1.92,
      cache_read: 0.0096,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/deepseek-ai/DeepSeek-V4.1-Flash-1214-spot', {
    name: 'DeepSeek V4.1 Flash 1214 Spot',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.075,
      output: 0.3,
      cache_read: 0.0015,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/elorian-labs/glimpse-1.0', {
    name: 'Glimpse 1.0',
    created: '2026-10-16',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 256000,
    },
    cost: {
      input: 0.6,
      output: 3,
      cache_read: 0.06,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/meta-models/Muse-Glimmer-30B', {
    name: 'Muse Glimmer 30B',
    created: '2026-08-10',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.35,
      output: 1.5,
      cache_read: 0.04,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/meta-models/Muse-Spark-Open-816B-A42B', {
    name: 'Muse Spark Open',
    created: '2026-10-15',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/MiniMaxAI/MiniMax-M3.1-Flash', {
    name: 'MiniMax-M3.1-Flash',
    created: '2026-10-19',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/moonshotai/Kimi-K3', {
    name: 'Kimi K3',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/moonshotai/Kimi-K3.1-Pro', {
    name: 'Kimi K3.1 Pro',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/nvidia/NVIDIA-Nemotron-3.5-Super-VL', {
    name: 'Nemotron 3.5 Super VL 120B A12B',
    created: '2026-10-15',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.02,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/Qwen/Qwen3.5-9B', {
    name: 'Qwen3.5 9B',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.17,
      output: 0.25,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/ricursive-ai/Ripple-65B-Preview', {
    name: 'Ripple 65B Preview',
    created: '2026-11-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.2,
      output: 0.6,
      cache_read: 0.02,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/stepfun-ai/Step-5', {
    name: 'Step 5',
    created: '2026-12-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1,
      output: 2.7,
      cache_read: 0.1,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/tencent/Hy4', {
    name: 'Hy4',
    created: '2026-11-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.834,
      output: 2.501,
      cache_read: 0.042,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/thinkingmachines/Inkling-2-Small', {
    name: 'Inkling 2 Small',
    created: '2026-11-05',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.3,
      output: 1,
      cache_read: 0.03,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/zai-org/GLM-5.2', {
    name: 'GLM-5.2',
    created: '2026-06-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048575,
      output: 164000,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/zai-org/GLM-5.3', {
    name: 'GLM-5.3',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048575,
      output: 262144,
    },
    cost: {
      input: 1.26,
      output: 3.96,
      cache_read: 0.234,
    },
    providers: ['togetherai'],
  }),
  model('togetherai/zai-org/GLM-5.3-Flash', {
    name: 'GLM-5.3-Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048575,
      output: 400000,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['togetherai'],
  }),
  model('typesafe-ai/jev', {
    name: 'Jev',
    modalities: {
      input: ['text'],
      output: [],
    },
    operations: ['evaluate'],
    capabilities: {},
    context: {
      input: 64000,
      output: 0,
    },
    cost: {
      input: 0.042,
      output: 0,
    },
    providers: ['typesafe-ai'],
  }),
  model('typesafe-ai/jev-latest', {
    name: 'Jev Latest',
    modalities: {
      input: ['text'],
      output: [],
    },
    operations: ['evaluate'],
    capabilities: {},
    context: {
      input: 64000,
      output: 0,
    },
    cost: {
      input: 0.042,
      output: 0,
    },
    providers: ['typesafe-ai'],
  }),
  model('vercel/alibaba/qwen-3-14b', {
    name: 'Qwen3-14B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 40960,
      output: 16384,
    },
    cost: {
      input: 0.12,
      output: 0.24,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen-3-30b', {
    name: 'Qwen3-30B-A3B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      streaming: true,
    },
    context: {
      input: 40960,
      output: 16384,
    },
    cost: {
      input: 0.12,
      output: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen-3-32b', {
    name: 'Qwen 3.32B',
    created: '2025-04-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3-coder-30b-a3b', {
    name: 'Qwen 3 Coder 30B A3B Instruct',
    created: '2025-07-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 8192,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3-coder-next', {
    name: 'Qwen3 Coder Next',
    created: '2026-02-03',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 65536,
    },
    cost: {
      input: 0.5,
      output: 1.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3-next-80b-a3b-instruct', {
    name: 'Qwen3 Next 80B A3B Instruct',
    created: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.09,
      output: 1.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3-vl-instruct', {
    name: 'Qwen3 VL Instruct',
    created: '2025-09-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.2,
      output: 0.88,
      cache_read: 0.11,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.5-flash', {
    name: 'Qwen 3.5 Flash',
    created: '2026-02-23',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1,
          max: 81920,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 0.1,
      output: 0.4,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.5-plus', {
    name: 'Qwen 3.5 Plus',
    created: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1,
          max: 81920,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 0.4,
      output: 2.4,
      cache_read: 0.04,
      cache_write: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.6-27b', {
    name: 'Qwen 3.6 27B',
    created: '2026-04-22',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1,
          max: 131072,
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 65536,
    },
    cost: {
      input: 0.6,
      output: 3.6,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.6-35b-a3b', {
    name: 'Qwen 3.6 35B A3B',
    created: '2026-04-17',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 65536,
    },
    cost: {
      input: 0.375,
      output: 2.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.6-plus', {
    name: 'Qwen 3.6 Plus',
    created: '2026-04-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1,
          max: 131072,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.05,
      cache_write: 0.625,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.7-flash', {
    name: 'Qwen 3.7 Flash',
    created: '2026-07-15',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 991000,
      output: 64000,
    },
    cost: {
      input: 0.03,
      output: 0.13,
      cache_read: 0.006,
      cache_write: 0.038,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.7-max', {
    name: 'Qwen 3.7 Max',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1,
          max: 262144,
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 991000,
      output: 64000,
    },
    cost: {
      input: 2.5,
      output: 7.5,
      cache_read: 0.5,
      cache_write: 3.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.7-plus', {
    name: 'Qwen 3.7 Plus',
    created: '2026-06-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1,
          max: 262144,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 0.4,
      output: 1.6,
      cache_read: 0.08,
      cache_write: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.8-2.4t-a95b', {
    name: 'Qwen3.8 2.4T A95B',
    created: '2026-08-12',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.8-27b', {
    name: 'Qwen3.8 27B',
    created: '2026-08-14',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.8-flash', {
    name: 'Qwen 3.8 Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 991000,
      output: 128000,
    },
    cost: {
      input: 0.15,
      output: 0.47,
      cache_read: 0.016,
      cache_write: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.8-max', {
    name: 'Qwen 3.8 Max',
    created: '2026-07-19',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
        {
          type: 'budget_tokens',
          min: 0,
          max: 262144,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.8-max-0902', {
    name: 'Qwen3.8 Max 0902',
    created: '2026-09-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
        {
          type: 'budget_tokens',
          min: 0,
          max: 262144,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 991000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.8-max-prime', {
    name: 'Qwen 3.8 Max Prime',
    created: '2026-09-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
        {
          type: 'budget_tokens',
          min: 0,
          max: 262144,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 4,
      output: 12,
      cache_read: 0.5,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen3.8-omni-flash', {
    name: 'Qwen 3.8 Omni Flash',
    created: '2026-09-17',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.47,
      cache_read: 0.016,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen4-35b-a3b', {
    name: 'Qwen 4 35B A3B',
    created: '2026-12-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.06,
      output: 0.36,
      cache_read: 0.003,
    },
    providers: ['vercel'],
  }),
  model('vercel/alibaba/qwen4-max', {
    name: 'Qwen 4 Max',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'xhigh'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 384000,
    },
    cost: {
      input: 1.5,
      output: 4.5,
      cache_read: 0.075,
      cache_write: 1.875,
    },
    providers: ['vercel'],
  }),
  model('vercel/amazon/ergo-1.0', {
    name: 'Ergo 1.0',
    created: '2026-12-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1,
      output: 3,
      cache_read: 0.03,
      cache_write: 1.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/amazon/nova-2-lite', {
    name: 'Nova 2 Lite',
    created: '2025-12-02',
    knowledge: '2025-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.33,
      output: 2.75,
      cache_read: 0.0825,
    },
    providers: ['vercel'],
  }),
  model('vercel/amazon/nova-lite', {
    name: 'Nova Lite',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 8192,
    },
    cost: {
      input: 0.06,
      output: 0.24,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/amazon/nova-micro', {
    name: 'Nova Micro',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.035,
      output: 0.14,
      cache_read: 0.0087,
    },
    providers: ['vercel'],
  }),
  model('vercel/amazon/nova-pro', {
    name: 'Nova Pro',
    created: '2024-12-03',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 300000,
      output: 8192,
    },
    cost: {
      input: 0.8,
      output: 3.2,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-fable-5', {
    name: 'Claude Fable 5',
    created: '2026-06-09',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-fable-5.1', {
    name: 'Claude Fable 5.1',
    created: '2026-09-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 0.25,
      cache_write: 12.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-fable-5.2', {
    name: 'Claude Fable 5.2',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.2,
      cache_write: 10,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-fable-5.2-fast', {
    name: 'Claude Fable 5.2 (Fast)',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 16,
      output: 80,
      cache_read: 0.4,
      cache_write: 20,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-haiku-4.5', {
    name: 'Claude Haiku 4.5',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
      cache_write: 1.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-haiku-5.5', {
    name: 'Claude Haiku 5.5',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-4.5', {
    name: 'Claude Opus 4.5',
    created: '2025-11-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-4.6', {
    name: 'Claude Opus 4.6',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-4.7', {
    name: 'Claude Opus 4.7',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-4.8', {
    name: 'Claude Opus 4.8',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-5', {
    name: 'Claude Opus 5',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-5-fast', {
    name: 'Claude Opus 5 (Fast)',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-5.5', {
    name: 'Claude Opus 5.5',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-5.5-fast', {
    name: 'Claude Opus 5.5 (Fast)',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-opus-5.6', {
    name: 'Claude Opus 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-sonnet-4.5', {
    name: 'Claude Sonnet 4.5',
    created: '2025-09-29',
    knowledge: '2025-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-sonnet-4.6', {
    name: 'Claude Sonnet 4.6',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-sonnet-5', {
    name: 'Claude Sonnet 5',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-sonnet-5.5', {
    name: 'Claude Sonnet 5.5',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/anthropic/claude-sonnet-5.6', {
    name: 'Claude Sonnet 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/bytedance/seed-2.1-turbo', {
    name: 'Seed 2.1 Turbo',
    created: '2026-06-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.5,
      output: 2.5,
      cache_read: 0.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/callstack/apex', {
    name: 'Apex',
    created: '2026-10-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/cohere/command-a', {
    name: 'Command A',
    created: '2025-03-13',
    knowledge: '2024-08-31',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 8000,
    },
    cost: {
      input: 2.5,
      output: 10,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-r1', {
    name: 'DeepSeek-R1',
    created: '2025-01-20',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 1.35,
      output: 5.4,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v3.1', {
    name: 'DeepSeek-V3.1',
    created: '2025-08-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 128000,
    },
    cost: {
      input: 0.25,
      output: 0.95,
      cache_read: 0.13,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v3.2', {
    name: 'DeepSeek V3.2',
    created: '2025-12-01',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8000,
    },
    cost: {
      input: 0.62,
      output: 1.85,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v3.2-thinking', {
    name: 'DeepSeek V3.2 Thinking',
    created: '2025-12-01',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8000,
    },
    cost: {
      input: 0.62,
      output: 1.85,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4-flash', {
    name: 'DeepSeek V4 Flash',
    created: '2026-04-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 384000,
    },
    cost: {
      input: 0.13,
      output: 0.26,
      cache_read: 0.028,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4-flash-0731', {
    name: 'DeepSeek V4 Flash 0731',
    created: '2026-07-31',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 384000,
    },
    cost: {
      input: 0.13,
      output: 0.26,
      cache_read: 0.028,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4-flash-vision-exp', {
    name: 'DeepSeek V4 Flash Vision Exp',
    created: '2026-08-21',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.2156,
      output: 0.6468,
      cache_read: 0.0068,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4-pro', {
    name: 'DeepSeek V4 Pro',
    created: '2026-04-24',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048600,
      output: 384000,
    },
    cost: {
      input: 1.32,
      output: 3.96,
      cache_read: 0.132,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4-pro-0813', {
    name: 'DeepSeek V4 Pro 0813',
    created: '2026-08-13',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048600,
      output: 384000,
    },
    cost: {
      input: 1.32,
      output: 3.96,
      cache_read: 0.132,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash', {
    name: 'DeepSeek V4.1 Flash',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 32768,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.007,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash-1017', {
    name: 'DeepSeek V4.1 Flash 1017',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.007,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash-1017-fast', {
    name: 'DeepSeek V4.1 Flash 1017 Fast',
    created: '2026-10-17',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.6,
      output: 2.4,
      cache_read: 0.014,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash-1017-ultrafast', {
    name: 'DeepSeek V4.1 Flash 1017 Ultrafast',
    created: '2026-11-06',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 1.2,
      output: 4.8,
      cache_read: 0.024,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash-1214', {
    name: 'DeepSeek V4.1 Flash 1214',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.25,
      output: 1,
      cache_read: 0.005,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash-1214-fast', {
    name: 'DeepSeek V4.1 Flash 1214 Fast',
    created: '2026-12-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.5,
      output: 2,
      cache_read: 0.01,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash-1214-ultrafast', {
    name: 'DeepSeek V4.1 Flash 1214 Ultrafast',
    created: '2026-12-14',
    knowledge: '2025-05',
    status: 'beta',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 384000,
    },
    cost: {
      input: 0.375,
      output: 1.5,
      cache_read: 0.0075,
    },
    providers: ['vercel'],
  }),
  model('vercel/deepseek/deepseek-v4.1-flash-fast', {
    name: 'DeepSeek V4.1 Flash Fast',
    created: '2026-09-10',
    knowledge: '2025-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 32768,
    },
    cost: {
      input: 0.6,
      output: 2.4,
      cache_read: 0.014,
    },
    providers: ['vercel'],
  }),
  model('vercel/elorian/glimpse', {
    name: 'Glimpse',
    created: '2026-10-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 220000,
      output: 4096,
    },
    cost: {
      input: 0.6,
      output: 3,
      cache_read: 0.06,
    },
    providers: ['vercel'],
  }),
  model('vercel/fireworks/ember-1', {
    name: 'Ember-1',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-2.5-flash', {
    name: 'Gemini 2.5 Flash',
    created: '2025-06-17',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.3,
      output: 2.5,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-2.5-flash-lite', {
    name: 'Gemini 2.5 Flash Lite',
    created: '2025-07-22',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 512,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65535,
    },
    cost: {
      input: 0.1,
      output: 0.4,
      cache_read: 0.01,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-2.5-pro', {
    name: 'Gemini 2.5 Pro',
    created: '2025-06-17',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 128,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65535,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3-flash', {
    name: 'Gemini 3 Flash',
    created: '2025-12-17',
    knowledge: '2025-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65000,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.05,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.1-flash-lite', {
    name: 'Gemini 3.1 Flash Lite',
    created: '2026-05-07',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65000,
    },
    cost: {
      input: 0.25,
      output: 1.5,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.1-pro-preview', {
    name: 'Gemini 3.1 Pro Preview',
    created: '2026-02-19',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.5-flash', {
    name: 'Gemini 3.5 Flash',
    created: '2026-05-19',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 1.5,
      output: 9,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.5-flash-lite', {
    name: 'Gemini 3.5 Flash Lite',
    created: '2026-07-21',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65000,
    },
    cost: {
      input: 0.3,
      output: 2.5,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.5-transcribe', {
    name: 'Gemini 3.5 Transcribe',
    created: '2026-08-26',
    knowledge: '2025-01',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {},
    context: {
      input: 98304,
      output: 32768,
    },
    cost: {
      input: 2,
      output: 12,
    },
    sdk: {
      npm: '@ai-sdk/gateway',
      api: 'https://ai-gateway.vercel.sh/v4/ai',
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.6-flash', {
    name: 'Gemini 3.6 Flash',
    created: '2026-07-21',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 0.75,
      output: 3.75,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.7-flash', {
    name: 'Gemini 3.7 Flash',
    created: '2026-08-13',
    knowledge: '2026-03',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.75,
      output: 3.75,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-3.8-flash', {
    name: 'Gemini 3.8 Flash',
    created: '2026-09-02',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65535,
    },
    cost: {
      input: 0.75,
      output: 3.75,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-4-argon', {
    name: 'Gemini 4 Argon',
    created: '2026-10-13',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-4-carbon', {
    name: 'Gemini 4 Carbon',
    created: '2026-11-10',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-4-hydrogen', {
    name: 'Gemini 4 Hydrogen',
    created: '2026-11-12',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-4-neon', {
    name: 'Gemini 4 Neon',
    created: '2026-11-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-4-neon-fast', {
    name: 'Gemini 4 Neon (Fast)',
    created: '2026-11-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 6,
      output: 30,
      cache_read: 0.3,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemini-helium', {
    name: 'Gemini Helium',
    created: '2026-12-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemma-4-26b-a4b-it', {
    name: 'Gemma 4 26B A4B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/google/gemma-4-31b-it', {
    name: 'Gemma 4 31B IT',
    created: '2026-04-02',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 131072,
    },
    cost: {
      input: 0.14,
      output: 0.4,
    },
    providers: ['vercel'],
  }),
  model('vercel/humansand/ampersand-v0.1', {
    name: 'Ampersand v0.1',
    created: '2026-11-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 32768,
    },
    cost: {
      input: 1,
      output: 5.2,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/inclusionai/ling-3.0-flash', {
    name: 'Ling 3.0 Flash',
    created: '2026-07-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 32000,
    },
    cost: {
      input: 0.021,
      output: 0.063,
      cache_read: 0.0042,
    },
    providers: ['vercel'],
  }),
  model('vercel/inclusionai/ling-3.0-flash-fin', {
    name: 'Ling 3.0 Flash Fin',
    created: '2026-08-27',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 32000,
    },
    cost: {
      input: 0.075,
      output: 0.22,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/inclusionai/ling-3.0-flash-sante', {
    name: 'Ling 3.0 Flash Sante',
    created: '2026-09-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 32000,
    },
    cost: {
      input: 0.075,
      output: 0.22,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/inclusionai/ling-3.0-flash-vl', {
    name: 'Ling 3.0 Flash VL',
    created: '2026-09-10',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 32000,
    },
    cost: {
      input: 0.075,
      output: 0.22,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/inclusionai/ling-3.1-flash', {
    name: 'Ling 3.1 Flash',
    created: '2026-09-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 32768,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.06,
    },
    providers: ['vercel'],
  }),
  model('vercel/inclusionai/ling-3.1-flash-1019', {
    name: 'Ling 3.1 Flash 1019',
    created: '2026-10-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 262144,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.06,
    },
    providers: ['vercel'],
  }),
  model('vercel/inference-net/schematron-v2-small', {
    name: 'Schematron V2 Small',
    created: '2026-04-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4096,
    },
    cost: {
      input: 0.05,
      output: 0.23,
      cache_read: 0.05,
    },
    providers: ['vercel'],
  }),
  model('vercel/inference-net/schematron-v2-turbo', {
    name: 'Schematron V2 Turbo',
    created: '2026-04-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.03,
      output: 0.15,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/interfaze/interfaze-beta', {
    name: 'Interfaze Beta',
    created: '2025-10-07',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 32000,
    },
    cost: {
      input: 1.5,
      output: 3.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/juice/juice-1', {
    name: 'Juice 1',
    created: '2026-12-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      reasoning: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 32000,
      output: 32000,
    },
    cost: {
      input: 4,
      output: 22,
    },
    providers: ['vercel'],
  }),
  model('vercel/liquid/lfm2.5-24b-a2b', {
    name: 'LFM2.5-24B-A2B',
    created: '2026-10-13',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8200,
    },
    cost: {
      input: 0.05,
      output: 0.7,
      cache_read: 0.025,
    },
    providers: ['vercel'],
  }),
  model('vercel/meituan/longcat-2.5', {
    name: 'LongCat 2.5',
    created: '2026-11-02',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/llama-3.1-70b', {
    name: 'Llama 3.1 70B Instruct',
    created: '2024-07-23',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.72,
      output: 0.72,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/llama-3.1-8b', {
    name: 'Llama 3.1 8B Instruct',
    created: '2024-07-23',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.22,
      output: 0.22,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/llama-3.3-70b', {
    name: 'Llama-3.3-70B-Instruct',
    created: '2024-12-06',
    knowledge: '2023-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.72,
      output: 0.72,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/llama-4-maverick', {
    name: 'Llama-4-Maverick-17B-128E-Instruct-FP8',
    created: '2025-04-05',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.24,
      output: 0.97,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/llama-4-scout', {
    name: 'Llama-4-Scout-17B-16E-Instruct-FP8',
    created: '2025-04-05',
    knowledge: '2024-08',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 8192,
    },
    cost: {
      input: 0.17,
      output: 0.66,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/llama-guard-4-12b', {
    name: 'Llama Guard 4 12B',
    created: '2025-04-29',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 163840,
      output: 163840,
    },
    cost: {
      input: 0.18,
      output: 0.18,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-ember', {
    name: 'Muse Ember',
    created: '2026-11-09',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.004,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-ember-1.1', {
    name: 'Muse Ember 1.1',
    created: '2026-12-08',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 524288,
    },
    cost: {
      input: 0.07,
      output: 0.35,
      cache_read: 0.002,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-glimmer-1.5', {
    name: 'Muse Glimmer 1.5',
    created: '2026-12-18',
    knowledge: '2026-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.04,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-glimmer-30b', {
    name: 'Muse Glimmer 30B',
    created: '2026-08-10',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.35,
      output: 1.5,
      cache_read: 0.04,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-spark-1.1', {
    name: 'Muse Spark 1.1',
    created: '2026-04-08',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-spark-1.2', {
    name: 'Muse Spark 1.2',
    created: '2026-08-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-spark-1.3', {
    name: 'Muse Spark 1.3',
    created: '2026-09-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-spark-open', {
    name: 'Muse Spark Open',
    created: '2026-10-15',
    knowledge: '2026-01-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 1.25,
      output: 4.25,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/meta/muse-wonder-1.0', {
    name: 'Muse Wonder',
    created: '2026-10-12',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/minimax/minimax-m2.1', {
    name: 'MiniMax M2.1',
    created: '2025-12-23',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'budget_tokens',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 204800,
      output: 131072,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/minimax/minimax-m2.5', {
    name: 'MiniMax M2.5',
    created: '2026-02-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'budget_tokens',
        },
      ],
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 8192,
    },
    cost: {
      input: 0.3,
      output: 1.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/minimax/minimax-m3', {
    name: 'MiniMax M3',
    created: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 524288,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.06,
    },
    providers: ['vercel'],
  }),
  model('vercel/minimax/minimax-m3.1-flash', {
    name: 'MiniMax-M3.1-Flash',
    created: '2026-10-19',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 524288,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/minimax/minimax-m4', {
    name: 'MiniMax M4',
    created: '2026-12-03',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.8,
      output: 3.1,
      cache_read: 0.05,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/codestral', {
    name: 'Codestral (latest)',
    created: '2024-05-29',
    knowledge: '2024-10',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 4000,
    },
    cost: {
      input: 0.3,
      output: 0.9,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/ministral-14b', {
    name: 'Ministral 14B',
    created: '2025-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 256000,
    },
    cost: {
      input: 0.2,
      output: 0.2,
      cache_read: 0.02,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/ministral-3b', {
    name: 'Ministral 3B (latest)',
    created: '2024-10-16',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 4000,
    },
    cost: {
      input: 0.1,
      output: 0.1,
      cache_read: 0.01,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/ministral-8b', {
    name: 'Ministral 8B (latest)',
    created: '2024-10-16',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 4000,
    },
    cost: {
      input: 0.15,
      output: 0.15,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/mistral-5-flash', {
    name: 'Mistral 5 Flash',
    created: '2026-12-17',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.21,
      output: 0.6,
      cache_read: 0.025,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/mistral-5-nano', {
    name: 'Mistral 5 Nano',
    created: '2026-12-17',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.105,
      output: 0.3,
      cache_read: 0.0125,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/mistral-large-3', {
    name: 'Mistral Large 3',
    created: '2025-12-02',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 256000,
    },
    cost: {
      input: 0.5,
      output: 1.5,
      cache_read: 0.05,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/mistral-large-4', {
    name: 'Mistral Large 4',
    created: '2026-10-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 0.7,
      output: 2.1,
      cache_read: 0.07,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/mistral-medium-3.5', {
    name: 'Mistral Medium Latest',
    created: '2026-04-28',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 256000,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/mistral-nemo', {
    name: 'Mistral Nemo',
    created: '2024-07-18',
    knowledge: '2024-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 128000,
    },
    cost: {
      input: 0.029,
      output: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/mistral/mistral-small', {
    name: 'Mistral Small (latest)',
    created: '2026-03-16',
    knowledge: '2025-06',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 4000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/mixedbread/toast-1', {
    name: 'Toast 1',
    created: '2026-08-13',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131000,
      output: 4000,
    },
    cost: {
      input: 0.3,
      output: 0.72,
      cache_read: 0.036,
    },
    providers: ['vercel'],
  }),
  model('vercel/moonshotai/kimi-k2.5', {
    name: 'Kimi K2.5',
    created: '2026-01-27',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 256000,
    },
    cost: {
      input: 0.6,
      output: 3,
    },
    providers: ['vercel'],
  }),
  model('vercel/moonshotai/kimi-k2.6', {
    name: 'Kimi K2.6',
    created: '2026-04-20',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0.95,
      output: 4,
      cache_read: 0.19,
    },
    providers: ['vercel'],
  }),
  model('vercel/moonshotai/kimi-k3', {
    name: 'Kimi K3',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
    },
    providers: ['vercel'],
  }),
  model('vercel/moonshotai/kimi-k3-fast', {
    name: 'Kimi K3 Fast',
    created: '2026-07-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 1000000,
    },
    cost: {
      input: 6,
      output: 22.5,
      cache_read: 0.6,
    },
    providers: ['vercel'],
  }),
  model('vercel/moonshotai/kimi-k3.1-pro', {
    name: 'Kimi K3.1 Pro',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 262144,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/moonshotai/kimi-k3.1-pro-highspeed', {
    name: 'Kimi K3.1 Pro Highspeed',
    created: '2026-10-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/moonshotai/kimi-k3.2-flash', {
    name: 'Kimi K3.2 Flash',
    created: '2026-12-22',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.3,
      output: 1.2,
      cache_read: 0.006,
      cache_write: 0.3,
    },
    providers: ['vercel'],
  }),
  model('vercel/morph/morph-v3-fast', {
    name: 'Morph V3 Fast',
    created: '2025-07-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 81920,
      output: 16384,
    },
    cost: {
      input: 0.8,
      output: 1.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/morph/morph-v3-large', {
    name: 'Morph V3 Large',
    created: '2025-07-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      streaming: true,
    },
    context: {
      input: 81920,
      output: 16384,
    },
    cost: {
      input: 0.9,
      output: 1.9,
    },
    providers: ['vercel'],
  }),
  model('vercel/nvidia/nemotron-3-super-120b-a12b', {
    name: 'NVIDIA Nemotron 3 Super 120B A12B',
    created: '2026-03-11',
    knowledge: '2025-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 256000,
      output: 32000,
    },
    cost: {
      input: 0.15,
      output: 0.65,
    },
    providers: ['vercel'],
  }),
  model('vercel/nvidia/nemotron-3-ultra-550b-a55b', {
    name: 'Nemotron 3 Ultra',
    created: '2026-06-04',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65000,
    },
    cost: {
      input: 0.6,
      output: 2.4,
      cache_read: 0.12,
    },
    providers: ['vercel'],
  }),
  model('vercel/nvidia/nemotron-3.5-lightning', {
    name: 'Nemotron 3.5 Lightning 30B',
    created: '2026-08-11',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 131072,
    },
    cost: {
      input: 0.06,
      output: 0.16,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/nvidia/nemotron-3.5-lightning-free', {
    name: 'Nemotron 3.5 Lightning Free',
    created: '2026-08-11',
    knowledge: '2025-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/nvidia/nemotron-3.5-super-vl', {
    name: 'NVIDIA Nemotron 3.5 Super VL',
    created: '2026-10-15',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 8192,
    },
    cost: {
      input: 0.2,
      output: 0.5,
      cache_read: 0.04,
    },
    providers: ['vercel'],
  }),
  model('vercel/nvidia/nemotron-nano-12b-v2-vl', {
    name: 'Nvidia Nemotron Nano 12B V2 VL',
    created: '2025-10-28',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 0.6,
    },
    providers: ['vercel'],
  }),
  model('vercel/nvidia/nemotron-nano-9b-v2', {
    name: 'Nvidia Nemotron Nano 9B V2',
    created: '2025-08-18',
    knowledge: '2024-09',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.06,
      output: 0.23,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4.1', {
    name: 'GPT-4.1',
    created: '2025-04-14',
    knowledge: '2024-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 2,
      output: 8,
      cache_read: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4.1-fast', {
    name: 'GPT-4.1 (Fast)',
    created: '2025-04-14',
    knowledge: '2024-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 3.5,
      output: 14,
      cache_read: 0.875,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4.1-mini', {
    name: 'GPT-4.1 mini',
    created: '2025-04-14',
    knowledge: '2024-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 0.4,
      output: 1.6,
      cache_read: 0.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4.1-mini-fast', {
    name: 'GPT-4.1 mini (Fast)',
    created: '2025-04-14',
    knowledge: '2024-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 0.7,
      output: 2.8,
      cache_read: 0.175,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4.1-nano', {
    name: 'GPT-4.1 nano',
    created: '2025-04-14',
    knowledge: '2024-06',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1047576,
      output: 32768,
    },
    cost: {
      input: 0.1,
      output: 0.4,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4o', {
    name: 'GPT-4o',
    created: '2024-05-13',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 2.5,
      output: 10,
      cache_read: 1.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4o-fast', {
    name: 'GPT-4o (Fast)',
    created: '2024-05-13',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 4.25,
      output: 17,
      cache_read: 2.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4o-mini', {
    name: 'GPT-4o mini',
    created: '2024-07-18',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4o-mini-fast', {
    name: 'GPT-4o mini (Fast)',
    created: '2024-07-18',
    knowledge: '2023-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16384,
    },
    cost: {
      input: 0.25,
      output: 1,
      cache_read: 0.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4o-mini-transcribe', {
    name: 'GPT-4o mini Transcribe',
    created: '2025-03-20',
    knowledge: '2024-06-01',
    status: 'deprecated',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {},
    context: {
      input: 16000,
      output: 2000,
    },
    cost: {
      input: 3,
      output: 5,
    },
    sdk: {
      npm: '@ai-sdk/gateway',
      api: 'https://ai-gateway.vercel.sh/v4/ai',
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-4o-transcribe', {
    name: 'GPT-4o Transcribe',
    created: '2025-03-20',
    knowledge: '2024-06-01',
    status: 'deprecated',
    modalities: {
      input: ['audio'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {},
    context: {
      input: 16000,
      output: 2000,
    },
    cost: {
      input: 6,
      output: 10,
    },
    sdk: {
      npm: '@ai-sdk/gateway',
      api: 'https://ai-gateway.vercel.sh/v4/ai',
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5', {
    name: 'GPT-5',
    created: '2025-08-07',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.13,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5-codex', {
    name: 'GPT-5-Codex',
    created: '2025-09-15',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.13,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5-mini', {
    name: 'GPT-5 Mini',
    created: '2025-08-07',
    knowledge: '2024-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.25,
      output: 2,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5-nano', {
    name: 'GPT-5 Nano',
    created: '2025-08-07',
    knowledge: '2024-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.05,
      output: 0.4,
      cache_read: 0.01,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.1-codex', {
    name: 'GPT-5.1-Codex',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.13,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.1-codex-max', {
    name: 'GPT 5.1 Codex Max',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.1-codex-mini', {
    name: 'GPT-5.1 Codex mini',
    created: '2025-11-13',
    knowledge: '2024-09-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.25,
      output: 2,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.1-thinking', {
    name: 'GPT 5.1 Thinking',
    created: '2025-11-12',
    knowledge: '2024-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.25,
      output: 10,
      cache_read: 0.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.1-thinking-fast', {
    name: 'GPT 5.1 Thinking (Fast)',
    created: '2025-11-12',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 2.5,
      output: 20,
      cache_read: 0.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.2', {
    name: 'GPT-5.2',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.2-codex', {
    name: 'GPT-5.2-Codex',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.2-fast', {
    name: 'GPT 5.2 (Fast)',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 3.5,
      output: 28,
      cache_read: 0.35,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.2-pro', {
    name: 'GPT-5.2 Pro',
    created: '2025-12-11',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 21,
      output: 168,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.3-codex', {
    name: 'GPT 5.3 Codex',
    created: '2026-02-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.75,
      output: 14,
      cache_read: 0.175,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.3-codex-fast', {
    name: 'GPT 5.3 Codex (Fast)',
    created: '2026-02-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 3.5,
      output: 28,
      cache_read: 0.35,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.4', {
    name: 'GPT 5.4',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2.5,
      output: 15,
      cache_read: 0.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.4-fast', {
    name: 'GPT 5.4 (Fast)',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.4-mini', {
    name: 'GPT 5.4 Mini',
    created: '2026-03-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.75,
      output: 4.5,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.4-mini-fast', {
    name: 'GPT 5.4 Mini (Fast)',
    created: '2026-03-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 1.5,
      output: 9,
      cache_read: 0.15,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.4-nano', {
    name: 'GPT 5.4 Nano',
    created: '2026-03-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 400000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.25,
      cache_read: 0.02,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.4-pro', {
    name: 'GPT 5.4 Pro',
    created: '2026-03-05',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 30,
      output: 180,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.5', {
    name: 'GPT 5.5',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.5-fast', {
    name: 'GPT 5.5 (Fast)',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 12.5,
      output: 75,
      cache_read: 1.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.5-pro', {
    name: 'GPT 5.5 Pro',
    created: '2026-04-23',
    knowledge: '2025-12-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 30,
      output: 180,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.6-luna', {
    name: 'GPT 5.6 Luna',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1.2,
      cache_read: 0.02,
      cache_write: 0.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.6-luna-fast', {
    name: 'GPT 5.6 Luna (Fast)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.4,
      output: 2.4,
      cache_read: 0.04,
      cache_write: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.6-sol', {
    name: 'GPT 5.6 Sol',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.6-sol-fast', {
    name: 'GPT 5.6 Sol (Fast)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 60,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.6-terra', {
    name: 'GPT 5.6 Terra',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-5.6-terra-fast', {
    name: 'GPT 5.6 Terra (Fast)',
    created: '2026-07-09',
    knowledge: '2026-02-16',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 24,
      cache_read: 0.4,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6-astra', {
    name: 'GPT-6 Astra',
    created: '2026-09-04',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6-astra-fast', {
    name: 'GPT-6 Astra (Fast)',
    created: '2026-09-04',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 20,
      output: 100,
      cache_read: 2,
      cache_write: 25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6-luna', {
    name: 'GPT-6 Luna',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6-luna-fast', {
    name: 'GPT-6 Luna (Fast)',
    created: '2026-09-22',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 0.2,
      output: 1,
      cache_read: 0.02,
      cache_write: 0.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6-sol', {
    name: 'GPT-6 Sol',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6-sol-fast', {
    name: 'GPT-6 Sol (Fast)',
    created: '2026-09-22',
    knowledge: '2026-04-20',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.4,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.1-sol', {
    name: 'GPT-6.1 Sol',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.1-sol-fast', {
    name: 'GPT-6.1 Sol (Fast)',
    created: '2026-09-29',
    knowledge: '2026-04-30',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.1-terra', {
    name: 'GPT-6.1 Terra',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.05,
      cache_write: 1.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.1-terra-fast', {
    name: 'GPT-6.1 Terra (Fast)',
    created: '2026-10-26',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.2-astra', {
    name: 'GPT-6.2 Astra',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.2-astra-fast', {
    name: 'GPT-6.2 Astra (Fast)',
    created: '2026-11-17',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 16,
      output: 80,
      cache_read: 0.8,
      cache_write: 20,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.2-sol', {
    name: 'GPT-6.2 Sol',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.2-sol-fast', {
    name: 'GPT-6.2 Sol (Fast)',
    created: '2026-11-17',
    knowledge: '2026-06-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.3-astra', {
    name: 'GPT-6.3 Astra',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.4,
      cache_write: 10,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-6.3-astra-fast', {
    name: 'GPT-6.3 Astra (Fast)',
    created: '2026-12-11',
    knowledge: '2026-05-18',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1050000,
      output: 128000,
    },
    cost: {
      input: 16,
      output: 80,
      cache_read: 0.8,
      cache_write: 20,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-oss-120b', {
    name: 'GPT OSS 120B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 131072,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-oss-20b', {
    name: 'GPT OSS 20B',
    created: '2025-08-05',
    knowledge: '2024-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 131072,
      output: 8192,
    },
    cost: {
      input: 0.03,
      output: 0.14,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-oss-safeguard-120b', {
    name: 'GPT OSS Safeguard 120B',
    created: '2025-10-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16000,
    },
    cost: {
      input: 0.15,
      output: 0.6,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/gpt-oss-safeguard-20b', {
    name: 'gpt-oss-safeguard-20b',
    created: '2025-10-29',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 128000,
      output: 16000,
    },
    cost: {
      input: 0.07,
      output: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/openai/o3-mini', {
    name: 'o3-mini',
    created: '2024-12-20',
    knowledge: '2023-10',
    status: 'deprecated',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 100000,
    },
    cost: {
      input: 1.1,
      output: 4.4,
      cache_read: 0.55,
    },
    providers: ['vercel'],
  }),
  model('vercel/paperinstruments/ultramarine-1-flash', {
    name: 'Ultramarine 1 Flash',
    created: '2026-11-12',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131000,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/particle/particle-1', {
    name: 'Particle-1',
    created: '2026-10-28',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 1048576,
    },
    cost: {
      input: 0.07,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/perplexity/sonar', {
    name: 'Sonar',
    created: '2025-02-19',
    knowledge: '2025-02',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      streaming: true,
    },
    context: {
      input: 127000,
      output: 8000,
    },
    cost: {
      input: 0.25,
      output: 2.5,
      cache_write: 0.0625,
    },
    providers: ['vercel'],
  }),
  model('vercel/quiverai/arrow-2.5', {
    name: 'Arrow 2.5',
    created: '2026-12-15',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.4,
      cache_write: 5,
    },
    providers: ['vercel'],
  }),
  model('vercel/quiverai/arrow-2.5-telos', {
    name: 'Arrow 2.5 Telos',
    created: '2026-12-15',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 125000,
    },
    cost: {
      input: 6,
      output: 30,
      cache_read: 0.6,
      cache_write: 7.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/recursive/flint-v1.1', {
    name: 'Flint v1.1',
    created: '2026-12-02',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 262144,
      output: 262144,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/reflection/beam', {
    name: 'Beam 1.0',
    created: '2026-10-05',
    knowledge: '2026-06-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.125,
      output: 0.4,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/reflection/beam-contributor', {
    name: 'Beam 1.0 Contributor',
    created: '2026-10-05',
    knowledge: '2026-06-30',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/sakana/fugu-max', {
    name: 'Fugu Max',
    created: '2026-09-11',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.25,
    },
    providers: ['vercel'],
  }),
  model('vercel/sakana/fugu-ultra', {
    name: 'Fugu Ultra',
    created: '2026-06-15',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 1000000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/sakana/fugu-ultra-v2', {
    name: 'Fugu Ultra v2',
    created: '2026-09-11',
    knowledge: '2026-08-28',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 30,
      cache_read: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/sakana/namazu', {
    name: 'Sakana Namazu',
    created: '2026-08-03',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 65536,
    },
    cost: {
      input: 1.9,
      output: 6,
      cache_read: 0.3,
    },
    providers: ['vercel'],
  }),
  model('vercel/scaledown/extract-1', {
    name: 'Extract-1',
    created: '2026-10-20',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 0,
    },
    cost: {
      input: 0.05,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/scaledown/scaledown-extract-1', {
    name: 'Extract-1',
    created: '2026-10-20',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 1000000,
    },
    cost: {
      input: 0.05,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/scaledown/scaledown-summarize-1', {
    name: 'Summarize-1',
    created: '2026-10-20',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 1000,
    },
    cost: {
      input: 0.05,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/scaledown/toolcall', {
    name: 'Toolcall',
    created: '2026-12-01',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 0,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.20-multi-agent', {
    name: 'Grok 4.20 Multi-Agent',
    created: '2026-03-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 2000000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.20-multi-agent-beta', {
    name: 'Grok 4.20 Multi Agent Beta',
    created: '2026-03-11',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 2000000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.20-non-reasoning', {
    name: 'Grok 4.20 Non-Reasoning',
    created: '2026-03-09',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.20-non-reasoning-beta', {
    name: 'Grok 4.20 Beta Non-Reasoning',
    created: '2026-03-11',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 2000000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.20-reasoning', {
    name: 'Grok 4.20 Reasoning',
    created: '2026-03-09',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.20-reasoning-beta', {
    name: 'Grok 4.20 Beta Reasoning',
    created: '2026-03-11',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 2000000,
      output: 2000000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.3', {
    name: 'Grok 4.3',
    created: '2026-04-17',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.5', {
    name: 'Grok 4.5',
    created: '2026-07-08',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.3,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.6', {
    name: 'Grok 4.6',
    created: '2026-08-12',
    knowledge: '2026-02-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/spacexai/grok-4.7', {
    name: 'Grok 4.7',
    created: '2026-09-21',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['vercel'],
  }),
  model('vercel/stealth/glyph-cluster', {
    name: 'Glyph Cluster',
    created: '2026-10-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 256000,
      output: 256000,
    },
    cost: {
      input: 0,
      output: 0,
    },
    providers: ['vercel'],
  }),
  model('vercel/stepfun/step-3.7-flash', {
    name: 'Step 3.7 Flash',
    created: '2026-05-29',
    knowledge: '2026-03-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 256000,
      output: 256000,
    },
    cost: {
      input: 0.2,
      output: 1.15,
      cache_read: 0.04,
    },
    providers: ['vercel'],
  }),
  model('vercel/stepfun/step-5', {
    name: 'Step 5',
    created: '2026-12-01',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 64000,
    },
    cost: {
      input: 1,
      output: 2.7,
      cache_read: 0.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/stepfun/step-5-preview', {
    name: 'Step 5 Preview',
    created: '2026-09-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 65536,
    },
    cost: {
      input: 1,
      output: 2.7,
      cache_read: 0.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/subquadratic/subq-savant-1.4', {
    name: 'SubQ Savant 1.4',
    created: '2026-12-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 4194304,
      output: 4194304,
    },
    cost: {
      input: 0.05,
      output: 0.25,
      cache_read: 0.005,
    },
    providers: ['vercel'],
  }),
  model('vercel/subquadratic/subq-savant-1.5', {
    name: 'SubQ Savant 1.5',
    created: '2026-12-21',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 4194304,
      output: 4194304,
    },
    cost: {
      input: 0.05,
      output: 0.25,
      cache_read: 0.005,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy-mt2-lite', {
    name: 'Tencent Hy-MT2-Lite',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 8000,
      output: 4000,
    },
    cost: {
      input: 0.044,
      output: 0.177,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy-mt2-plus', {
    name: 'Tencent Hy-MT2-Plus',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 8000,
      output: 4000,
    },
    cost: {
      input: 0.074,
      output: 0.295,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy-mt2-pro', {
    name: 'Tencent Hy-MT2-Pro',
    created: '2026-05-21',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 8000,
      output: 4000,
    },
    cost: {
      input: 0.074,
      output: 0.295,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy3', {
    name: 'Hy3',
    created: '2026-07-06',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 128000,
    },
    cost: {
      input: 0.14,
      output: 0.58,
      cache_read: 0.035,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy4', {
    name: 'Tencent Hy4',
    created: '2026-11-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.834,
      output: 2.501,
      cache_read: 0.042,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy4-flash', {
    name: 'Tencent Hy4 Flash',
    created: '2026-11-16',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 262144,
      output: 64000,
    },
    cost: {
      input: 0.07,
      output: 0.281,
      cache_read: 0.003,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy4-preview', {
    name: 'Tencent Hy4 Preview',
    created: '2026-08-28',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1024000,
      output: 64000,
    },
    cost: {
      input: 0.834,
      output: 2.501,
      cache_read: 0.042,
    },
    providers: ['vercel'],
  }),
  model('vercel/tencent/hy4.1-flash', {
    name: 'Tencent Hy4.1 Flash',
    created: '2026-12-24',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.056,
      output: 0.2248,
      cache_read: 0.0024,
    },
    providers: ['vercel'],
  }),
  model('vercel/thinkingmachines/inkling-2-mini', {
    name: 'Inkling 2 Mini',
    created: '2026-11-20',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.075,
      output: 0.3,
      cache_read: 0.015,
    },
    providers: ['vercel'],
  }),
  model('vercel/thinkingmachines/inkling-2-small', {
    name: 'Inkling 2 Small',
    created: '2026-11-05',
    knowledge: '2026-09',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.3,
      output: 1,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/thinkingmachines/inkling-small', {
    name: 'Inkling Small',
    created: '2026-07-30',
    knowledge: '2026-04',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 1000000,
    },
    cost: {
      input: 0.45,
      output: 1.2,
      cache_read: 0.1,
    },
    providers: ['vercel'],
  }),
  model('vercel/upstage/solar-mini-4.5', {
    name: 'Solar Mini 4.5',
    created: '2026-12-03',
    knowledge: '2026-08',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 131072,
    },
    cost: {
      input: 0.03,
      output: 0.12,
      cache_read: 0.003,
    },
    providers: ['vercel'],
  }),
  model('vercel/upstage/solar-pro-4', {
    name: 'Solar Pro 4',
    created: '2026-08-06',
    knowledge: '2026-02',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 524288,
      output: 131072,
    },
    cost: {
      input: 0.15,
      output: 0.6,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/xiaomi/mimo-v2.6-flash', {
    name: 'MiMo V2.6 Flash',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.14,
      output: 0.28,
      cache_read: 0.0028,
    },
    providers: ['vercel'],
  }),
  model('vercel/xiaomi/mimo-v2.6-pro', {
    name: 'MiMo V2.6 Pro',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 0.435,
      output: 0.87,
      cache_read: 0.0036,
    },
    providers: ['vercel'],
  }),
  model('vercel/xiaomi/mimo-v2.6-pro-ultraspeed', {
    name: 'MiMo V2.6 Pro UltraSpeed',
    created: '2026-09-22',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 131072,
    },
    cost: {
      input: 4.35,
      output: 8.7,
      cache_read: 0.036,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-4.5', {
    name: 'GLM 4.5',
    created: '2025-07-28',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 96000,
    },
    cost: {
      input: 0.6,
      output: 2.2,
      cache_read: 0.11,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-4.5-air', {
    name: 'GLM 4.5 Air',
    created: '2025-07-28',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 128000,
      output: 96000,
    },
    cost: {
      input: 0.2,
      output: 1.1,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-4.5v', {
    name: 'GLM 4.5V',
    created: '2025-08-11',
    knowledge: '2025-04',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 66000,
      output: 16000,
    },
    cost: {
      input: 0.6,
      output: 1.8,
      cache_read: 0.11,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-4.6', {
    name: 'GLM 4.6',
    created: '2025-09-30',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 96000,
    },
    cost: {
      input: 0.6,
      output: 2.2,
      cache_read: 0.11,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-4.7', {
    name: 'GLM 4.7',
    created: '2025-12-22',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 200000,
      output: 120000,
    },
    cost: {
      input: 0.6,
      output: 2.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-4.7-flash', {
    name: 'GLM 4.7 Flash',
    created: '2026-01-19',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 200000,
      output: 131000,
    },
    cost: {
      input: 0.07,
      output: 0.4,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-4.7-flashx', {
    name: 'GLM 4.7 FlashX',
    created: '2026-01-19',
    knowledge: '2025-04',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 128000,
    },
    cost: {
      input: 0.06,
      output: 0.4,
      cache_read: 0.01,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5', {
    name: 'GLM-5',
    created: '2026-02-12',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      streaming: true,
    },
    context: {
      input: 202800,
      output: 131100,
    },
    cost: {
      input: 1,
      output: 3.2,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5-turbo', {
    name: 'GLM 5 Turbo',
    created: '2026-03-15',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202800,
      output: 131072,
    },
    cost: {
      input: 1.2,
      output: 4,
      cache_read: 0.24,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.1', {
    name: 'GLM 5.1',
    created: '2026-04-07',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 202800,
      output: 64000,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.26,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.2', {
    name: 'GLM 5.2',
    created: '2026-06-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.14,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.2-fast', {
    name: 'GLM 5.2 Fast',
    created: '2026-06-16',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2.8,
      output: 8.8,
      cache_read: 0.56,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.3', {
    name: 'GLM 5.3',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.14,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.3-fast', {
    name: 'GLM 5.3 Fast',
    created: '2026-08-14',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 2.1,
      output: 6.6,
      cache_read: 0.21,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.3-flash', {
    name: 'GLM 5.3 Flash',
    created: '2026-08-26',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131000,
    },
    cost: {
      input: 0.15,
      output: 0.5,
      cache_read: 0.03,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.3-flashx', {
    name: 'GLM 5.3 FlashX',
    created: '2026-09-18',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.37,
      output: 1.25,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.3-flashx-legal', {
    name: 'GLM 5.3 FlashX Legal',
    created: '2026-11-02',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 131072,
    },
    cost: {
      input: 0.37,
      output: 1.25,
      cache_read: 0.075,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5.4', {
    name: 'GLM 5.4',
    created: '2026-11-23',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'high', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 262144,
    },
    cost: {
      input: 1.4,
      output: 4.4,
      cache_read: 0.18,
    },
    providers: ['vercel'],
  }),
  model('vercel/zai/glm-5v-turbo', {
    name: 'GLM 5V Turbo',
    created: '2026-04-02',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 128000,
    },
    cost: {
      input: 1.2,
      output: 4,
      cache_read: 0.24,
    },
    providers: ['vercel'],
  }),
  model('vertex/claude-fable-5', {
    name: 'Claude Fable 5',
    created: '2026-06-09',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 1,
      cache_write: 12.5,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-fable-5-1', {
    name: 'Claude Fable 5.1',
    created: '2026-09-01',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 10,
      output: 50,
      cache_read: 0.25,
      cache_write: 12.5,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-fable-5-2', {
    name: 'Claude Fable 5.2',
    created: '2026-11-09',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 8,
      output: 40,
      cache_read: 0.2,
      cache_write: 10,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-haiku-4-5@20251001', {
    name: 'Claude Haiku 4.5',
    created: '2025-10-15',
    knowledge: '2025-02-28',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
      cache_write: 1.25,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-haiku-5-5', {
    name: 'Claude Haiku 5.5',
    created: '2026-10-07',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 0.1,
      output: 0.5,
      cache_read: 0.01,
      cache_write: 0.125,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-opus-4-5@20251101', {
    name: 'Claude Opus 4.5',
    created: '2025-11-24',
    knowledge: '2025-05',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 200000,
      output: 64000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-opus-4-6', {
    name: 'Claude Opus 4.6',
    created: '2026-02-05',
    knowledge: '2025-05-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-opus-4-7', {
    name: 'Claude Opus 4.7',
    created: '2026-04-16',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-opus-4-8', {
    name: 'Claude Opus 4.8',
    created: '2026-05-28',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-opus-5', {
    name: 'Claude Opus 5',
    created: '2026-07-24',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 5,
      output: 25,
      cache_read: 0.5,
      cache_write: 6.25,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-opus-5-5', {
    name: 'Claude Opus 5.5',
    created: '2026-09-22',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-opus-5-6', {
    name: 'Claude Opus 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
      cache_write: 5,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-sonnet-4-6', {
    name: 'Claude Sonnet 4.6',
    created: '2026-02-17',
    knowledge: '2025-08-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'max'],
        },
        {
          type: 'budget_tokens',
          min: 1024,
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.3,
      cache_write: 3.75,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-sonnet-5', {
    name: 'Claude Sonnet 5',
    created: '2026-06-30',
    knowledge: '2026-01-31',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'toggle',
        },
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.2,
      cache_write: 2.5,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-sonnet-5-5', {
    name: 'Claude Sonnet 5.5',
    created: '2026-09-28',
    knowledge: '2026-06',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/claude-sonnet-5-6', {
    name: 'Claude Sonnet 5.6',
    created: '2026-12-21',
    knowledge: '2026-10',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 128000,
    },
    cost: {
      input: 2,
      output: 10,
      cache_read: 0.1,
      cache_write: 2.5,
    },
    sdk: {
      npm: '@ai-sdk/google-vertex/anthropic',
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-2.5-flash-image', {
    name: 'Nano Banana',
    created: '2025-10-02',
    knowledge: '2025-06',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      vision: true,
      streaming: true,
    },
    context: {
      input: 32768,
      output: 32768,
    },
    cost: {
      input: 0.3,
      output: 2.5,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-2.5-flash-tts', {
    name: 'Gemini 2.5 Flash TTS',
    created: '2025-09-30',
    knowledge: '2025-01',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 32768,
      output: 16384,
    },
    cost: {
      input: 0.5,
      output: 10,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-2.5-pro-tts', {
    name: 'Gemini 2.5 Pro TTS',
    created: '2025-09-30',
    knowledge: '2025-01',
    modalities: {
      input: ['text'],
      output: ['audio'],
    },
    operations: ['audio.speech'],
    capabilities: {},
    context: {
      input: 32768,
      output: 16384,
    },
    cost: {
      input: 1,
      output: 20,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3-flash-preview', {
    name: 'Gemini 3 Flash Preview',
    created: '2025-12-17',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.05,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3-pro-image', {
    name: 'Nano Banana Pro',
    created: '2026-05-28',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 65536,
      output: 32768,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.1-flash-image', {
    name: 'Nano Banana 2',
    created: '2026-05-28',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 0.5,
      output: 3,
      cache_read: 0.05,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.1-flash-lite', {
    name: 'Gemini 3.1 Flash Lite',
    created: '2026-05-07',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.25,
      output: 1.5,
      cache_read: 0.025,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.1-flash-lite-image', {
    name: 'Nano Banana 2 Lite',
    created: '2026-06-30',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 65536,
      output: 4096,
    },
    cost: {
      input: 0.25,
      output: 1.5,
      cache_read: 0.025,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.1-pro-preview', {
    name: 'Gemini 3.1 Pro Preview',
    created: '2026-02-19',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.1-pro-preview-customtools', {
    name: 'Gemini 3.1 Pro Preview Custom Tools',
    created: '2026-02-19',
    knowledge: '2025-01',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 2,
      output: 12,
      cache_read: 0.2,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.5-flash', {
    name: 'Gemini 3.5 Flash',
    created: '2026-05-19',
    knowledge: '2025-01',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 9,
      cache_read: 0.15,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.5-flash-lite', {
    name: 'Gemini 3.5 Flash Lite',
    created: '2026-07-21',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 0.3,
      output: 2.5,
      cache_read: 0.03,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.6-flash', {
    name: 'Gemini 3.6 Flash',
    created: '2026-07-21',
    knowledge: '2026-03',
    status: 'deprecated',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.7-flash', {
    name: 'Gemini 3.7 Flash',
    created: '2026-08-13',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-3.8-flash', {
    name: 'Gemini 3.8 Flash',
    created: '2026-09-02',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-4-argon', {
    name: 'Gemini 4 Argon',
    created: '2026-10-13',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-4-carbon', {
    name: 'Gemini 4 Carbon',
    created: '2026-11-10',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 4,
      output: 20,
      cache_read: 0.2,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-4-hydrogen', {
    name: 'Gemini 4 Hydrogen',
    created: '2026-11-12',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-4-neon', {
    name: 'Gemini 4 Neon',
    created: '2026-11-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 3,
      output: 15,
      cache_read: 0.15,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-embedding-001', {
    name: 'Gemini Embedding 001',
    created: '2025-07-14',
    knowledge: '2025-05',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {
      streaming: true,
    },
    context: {
      input: 2048,
      output: 1,
    },
    cost: {
      input: 0.15,
      output: 0,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-helium', {
    name: 'Gemini Helium',
    created: '2026-12-18',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'audio', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions', 'audio.transcriptions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1048576,
      output: 65536,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.075,
    },
    providers: ['vertex'],
  }),
  model('vertex/gemini-nano-banana-2.1', {
    name: 'Nano Banana 2.1',
    created: '2026-10-06',
    knowledge: '2026-03',
    modalities: {
      input: ['text', 'image', 'video', 'pdf'],
      output: ['text', 'image'],
    },
    operations: ['chat.completions', 'images.generations'],
    capabilities: {
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['minimal', 'medium', 'high'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 131072,
      output: 32768,
    },
    cost: {
      input: 1.5,
      output: 7.5,
      cache_read: 0.15,
    },
    providers: ['vertex'],
  }),
  model('voyage/voyage-3', {
    name: 'Voyage 3',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {},
    context: {
      input: 32000,
      output: 1024,
    },
    providers: ['voyage'],
  }),
  model('voyage/voyage-3-lite', {
    name: 'Voyage 3 Lite',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {},
    context: {
      input: 32000,
      output: 1024,
    },
    providers: ['voyage'],
  }),
  model('voyage/voyage-code-3', {
    name: 'Voyage Code 3',
    modalities: {
      input: ['text'],
      output: ['embedding'],
    },
    operations: ['embeddings'],
    capabilities: {},
    context: {
      input: 32000,
      output: 1024,
    },
    providers: ['voyage'],
  }),
  model('xai/grok-4.20-0309-non-reasoning', {
    name: 'Grok 4.20 (Non-Reasoning)',
    created: '2026-03-09',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['xai'],
  }),
  model('xai/grok-4.20-0309-reasoning', {
    name: 'Grok 4.20 (Reasoning)',
    created: '2026-03-09',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['xai'],
  }),
  model('xai/grok-4.20-multi-agent-0309', {
    name: 'Grok 4.20 Multi-Agent',
    created: '2026-03-09',
    status: 'beta',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['xai'],
  }),
  model('xai/grok-4.3', {
    name: 'Grok 4.3',
    created: '2026-04-17',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['none', 'low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 1000000,
      output: 30000,
    },
    cost: {
      input: 1.25,
      output: 2.5,
      cache_read: 0.2,
    },
    providers: ['xai'],
  }),
  model('xai/grok-4.5', {
    name: 'Grok 4.5',
    created: '2026-07-08',
    knowledge: '2026-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.3,
    },
    providers: ['xai'],
  }),
  model('xai/grok-4.6', {
    name: 'Grok 4.6',
    created: '2026-08-12',
    knowledge: '2026-02-01',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['xai'],
  }),
  model('xai/grok-4.7', {
    name: 'Grok 4.7',
    created: '2026-09-21',
    knowledge: '2026-05',
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['text'],
    },
    operations: ['chat.completions'],
    capabilities: {
      toolCalling: true,
      structuredOutput: true,
      reasoning: true,
      reasoningOptions: [
        {
          type: 'effort',
          values: ['low', 'medium', 'high', 'xhigh'],
        },
      ],
      vision: true,
      promptCaching: true,
      streaming: true,
    },
    context: {
      input: 500000,
      output: 500000,
    },
    cost: {
      input: 2,
      output: 6,
      cache_read: 0.5,
    },
    providers: ['xai'],
  }),
  model('xai/grok-imagine-image', {
    name: 'Grok Imagine Image',
    created: '2026-01-28',
    modalities: {
      input: ['text', 'image'],
      output: ['image'],
    },
    operations: ['images.generations'],
    capabilities: {
      vision: true,
    },
    context: {
      input: 16000,
      output: 0,
    },
    providers: ['xai'],
  }),
  model('xai/grok-imagine-video', {
    name: 'Grok Imagine Video',
    created: '2026-01-28',
    modalities: {
      input: ['text', 'image', 'video'],
      output: ['video'],
    },
    operations: ['video.generations'],
    capabilities: {
      vision: true,
    },
    context: {
      input: 0,
      output: 0,
    },
    providers: ['xai'],
  }),
  model('xai/grok-imagine-video-1.5', {
    name: 'Grok Imagine Video 1.5',
    created: '2026-05-30',
    modalities: {
      input: ['text', 'image', 'audio'],
      output: ['video'],
    },
    operations: ['video.generations'],
    capabilities: {
      vision: true,
    },
    context: {
      input: 1024,
      output: 0,
    },
    providers: ['xai'],
  }),
  model('xai/grok-imagine-video-1.5-lite', {
    name: 'Grok Imagine Video 1.5 Lite',
    created: '2026-10-01',
    modalities: {
      input: ['text', 'image'],
      output: ['video'],
    },
    operations: ['video.generations'],
    capabilities: {
      vision: true,
    },
    context: {
      input: 1024,
      output: 0,
    },
    providers: ['xai'],
  }),
);
