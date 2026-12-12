import { describe, expect, it } from 'vitest';

import { DEFAULT_MODEL_CATALOG } from '../../../packages/gateway/src/providers/catalog.data.js';
import type { LiveFeature } from './matrix.js';
import type { LiveApp } from './routes.js';
import { chat, messages, messagesText, responses } from './userScenarios.js';

const DEFAULT_EFFORTS = ['low', 'medium', 'high'];
const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const THINKING_BUDGET = 1024;

const QUESTION =
  'A pond has 17 lily pads with 23 frogs on each. 6 frogs leave. How many frogs remain? Reply with just the number.';

const QUESTION_ANSWER = /\b385\b/;

const MULTI_STEP_QUESTION =
  'A pond has 12 lily pads with 9 frogs on each. Every frog catches 3 flies an hour. After 2 hours, 15 frogs leave and the rest hunt for 1 more hour. How many flies were caught in total? Think it through, then reply with just the number.';

const MULTI_STEP_ANSWER = /\b927\b/;

function effortOption(id: string): readonly string[] | undefined {
  const option = DEFAULT_MODEL_CATALOG.get(id)?.capabilities.reasoningOptions?.find(
    (candidate) => candidate.type === 'effort',
  );

  return option?.type === 'effort'
    ? (option.values ?? []).filter((value) => value !== 'default')
    : undefined;
}

/** Whether the catalog gives `id` an `effort` reasoning option. */
export function hasEffortOption(id: string): boolean {
  return (effortOption(id)?.length ?? 0) > 0;
}

/**
 * The catalog's effort values for `id`, or the gateway's default ladder when it has none, with
 * `none` added when the model has only an on/off switch, so the Off path runs too.
 */
export function effortValues(id: string): string[] {
  const values = effortOption(id);
  const efforts = values?.length ? [...values] : DEFAULT_EFFORTS;
  const options = DEFAULT_MODEL_CATALOG.get(id)?.capabilities.reasoningOptions ?? [];
  const toggleOnly = options.length > 0 && options.every((option) => option.type === 'toggle');

  return toggleOnly ? ['none', ...efforts] : efforts;
}

/** The strongest effort in `values`, ignoring `none`. */
export function highestEffort(values: readonly string[]): string {
  const ranked = values
    .filter((value) => value !== 'none')
    .sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b));

  return ranked.at(-1) ?? 'high';
}

/** Adaptive thinking for a model with an effort option, a fixed budget otherwise. */
export function thinkingFor(id: string): Record<string, unknown> {
  return hasEffortOption(id)
    ? { type: 'adaptive', display: 'summarized' }
    : { type: 'enabled', budget_tokens: THINKING_BUDGET };
}

export async function expectChatEffort(app: LiveApp, model: string, effort: string): Promise<void> {
  const body = await chat(app, {
    model,
    reasoning_effort: effort,
    messages: [{ role: 'user', content: QUESTION }],
  });

  expect(body.choices?.[0]?.message?.content ?? '').toMatch(QUESTION_ANSWER);
}

export async function expectResponsesEffort(
  app: LiveApp,
  model: string,
  effort: string,
): Promise<void> {
  const body = await responses(app, {
    model,
    reasoning: { effort },
    input: QUESTION,
  });

  expect(body.output_text).toMatch(QUESTION_ANSWER);
}

export async function expectChatReasoned(
  app: LiveApp,
  model: string,
  effort: string,
): Promise<void> {
  const body = await chat(app, {
    model,
    max_tokens: 16_000,
    reasoning_effort: effort,
    messages: [{ role: 'user', content: MULTI_STEP_QUESTION }],
  });

  const message = body.choices?.[0]?.message;
  const reasoned =
    (message?.reasoning_content?.length ?? 0) > 0 ||
    (message?.reasoning_details?.length ?? 0) > 0 ||
    (body.usage?.completion_tokens_details?.reasoning_tokens ?? 0) > 0;

  expect(reasoned, `no reasoning in ${JSON.stringify(body)}`).toBe(true);
  expect(message?.content ?? '').toMatch(MULTI_STEP_ANSWER);
}

export async function expectResponsesReasoned(
  app: LiveApp,
  model: string,
  effort: string,
): Promise<void> {
  const body = await responses(app, {
    model,
    max_output_tokens: 16_000,
    reasoning: { effort },
    input: MULTI_STEP_QUESTION,
  });

  const reasoned =
    (body.output ?? []).some((item) => item.type === 'reasoning') ||
    (body.usage?.output_tokens_details?.reasoning_tokens ?? 0) > 0;

  expect(reasoned, `no reasoning in ${JSON.stringify(body.output)}`).toBe(true);
  expect(body.output_text).toMatch(MULTI_STEP_ANSWER);
}

export async function expectMessagesAdaptiveEffort(
  app: LiveApp,
  model: string,
  effort: string,
): Promise<void> {
  const body = await messages(app, {
    model,
    max_tokens: 16_000,
    thinking: { type: 'adaptive', display: 'summarized' },
    output_config: { effort },
    messages: [{ role: 'user', content: MULTI_STEP_QUESTION }],
  });

  const thinking = body.content?.find((block) => block.type === 'thinking');

  expect(thinking, `no thinking block in ${JSON.stringify(body.content)}`).toBeDefined();
  expect(messagesText(body)).toMatch(MULTI_STEP_ANSWER);
}

const MESSAGES_WEATHER_TOOL = {
  name: 'get_weather',
  description: 'Get the current weather for a city',
  input_schema: {
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
  },
};

export async function expectMessagesThinking(
  app: LiveApp,
  model: string,
  thinking: Record<string, unknown>,
): Promise<void> {
  const body = await messages(app, {
    model,
    thinking,
    messages: [{ role: 'user', content: QUESTION }],
  });

  const block = body.content?.find((candidate) => candidate.type === 'thinking');

  expect(block?.thinking?.length).toBeGreaterThan(0);
  expect(block?.signature?.length).toBeGreaterThan(0);
  expect(messagesText(body)).toMatch(QUESTION_ANSWER);
}

export async function expectMessagesThinkingToolLoop(
  app: LiveApp,
  model: string,
  thinking: Record<string, unknown>,
): Promise<void> {
  const question = {
    role: 'user',
    content:
      'A pond has 17 lily pads with 23 frogs on each, and 6 frogs leave. If the number of frogs that remain is odd, I am in Paris; otherwise I am in Rome. Work out which city I am in, then check its weather and tell me whether to bring an umbrella.',
  };

  const first = await messages(app, {
    model,
    thinking,
    tools: [MESSAGES_WEATHER_TOOL],
    messages: [question],
  });

  const toolUse = first.content?.find((block) => block.type === 'tool_use');

  expect(first.stop_reason).toBe('tool_use');
  expect(first.content?.some((block) => block.type === 'thinking')).toBe(true);

  const second = await messages(app, {
    model,
    thinking,
    tools: [MESSAGES_WEATHER_TOOL],
    messages: [
      question,
      { role: 'assistant', content: first.content },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: toolUse?.id,
            content: '{"condition":"heavy rain","temp_c":12}',
          },
        ],
      },
    ],
  });

  expect(second.stop_reason).toBe('end_turn');
  expect(messagesText(second)).toMatch(/umbrella|rain/i);
}

const TIMEOUT = 300_000;

export type ReasoningSuiteArgs = {
  getApp: () => LiveApp;
  /** The model as the client names it, for example `bedrock/us.anthropic.claude-haiku-5-5`. */
  model: string;
  /** The model's catalog id. */
  catalogModel: string;
  features: ReadonlySet<LiveFeature>;
  skip?: Partial<Record<LiveFeature, string>>;
};

function note(args: ReasoningSuiteArgs, feature: LiveFeature): string {
  const reason = args.skip?.[feature];

  return reason ? ` (skipped: ${reason})` : '';
}

/** Every effort on chat and responses, reasoning at the highest one, and Claude's adaptive effort. */
export function describeReasoning(args: ReasoningSuiteArgs): void {
  const { getApp, model, catalogModel, features } = args;
  const efforts = effortValues(catalogModel);
  const highest = highestEffort(efforts);

  describe.skipIf(!features.has('reasoning'))(`reasoning effort${note(args, 'reasoning')}`, () => {
    for (const effort of efforts) {
      it(
        `chat: answers with reasoning_effort ${effort}`,
        () => expectChatEffort(getApp(), model, effort),
        TIMEOUT,
      );

      it(
        `responses: answers with reasoning.effort ${effort}`,
        () => expectResponsesEffort(getApp(), model, effort),
        TIMEOUT,
      );
    }

    it(
      `chat: returns reasoning at ${highest}`,
      () => expectChatReasoned(getApp(), model, highest),
      TIMEOUT,
    );

    it(
      `responses: returns reasoning at ${highest}`,
      () => expectResponsesReasoned(getApp(), model, highest),
      TIMEOUT,
    );
  });

  describe.skipIf(!features.has('thinking') || !hasEffortOption(catalogModel))(
    `adaptive thinking effort${note(args, 'thinking')}`,
    () => {
      it(
        `messages: returns thinking at output_config.effort ${highest}`,
        () => expectMessagesAdaptiveEffort(getApp(), model, highest),
        TIMEOUT,
      );
    },
  );
}

/** Signed thinking and a thinking tool loop on the messages route. */
export function describeThinking(args: ReasoningSuiteArgs): void {
  const { getApp, model, catalogModel, features } = args;
  const thinking = thinkingFor(catalogModel);

  describe.skipIf(!features.has('thinking'))(`extended thinking${note(args, 'thinking')}`, () => {
    it(
      'messages: returns signed thinking and a correct answer',
      () => expectMessagesThinking(getApp(), model, thinking),
      TIMEOUT,
    );

    it(
      'messages: keeps thinking through a tool loop',
      () => expectMessagesThinkingToolLoop(getApp(), model, thinking),
      TIMEOUT,
    );
  });
}
