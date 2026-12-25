import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel, UIMessage } from 'ai';
import { generateText, readUIMessageStream, streamText } from 'ai';
import { expect, it } from 'vitest';

import { toAgentModelMessages } from '../../packages/frogbot/src/chat/modelInput/toAgentModelMessages.js';
import type { FrogBotRequest } from '../../packages/frogbot/src/types/request.js';
import { selectedEntries } from '../gateway/live/matrix.js';
import { describeLive } from './live.js';

const BEDROCK_KEYS = ['AWS_BEARER_TOKEN_BEDROCK'] as const;
const CLAUDE = 'us.anthropic.claude-opus-5-5';

type Target = {
  name: string;
  model: string;
  keys: readonly string[];
  language: () => LanguageModel;
};

const bedrock = createAmazonBedrock({ region: process.env.AWS_REGION ?? 'us-east-1' });
const google = createGoogleGenerativeAI();

const thinking = { bedrock: { reasoningConfig: { type: 'adaptive', display: 'summarized' } } };

function onBedrock(name: string, id: string): Target {
  return { name, model: `bedrock/${id}`, keys: BEDROCK_KEYS, language: () => bedrock(id) };
}

const TARGETS: Target[] = [
  onBedrock('GPT', 'us.openai.gpt-6.1-sol'),
  onBedrock('gpt-oss', 'openai.gpt-oss-120b-1:0'),
  onBedrock('Grok', 'us.xai.grok-4.7'),
  onBedrock('Kimi', 'us.moonshotai.kimi-k3'),
  onBedrock('GLM', 'us.zai.glm-5.4'),
  onBedrock('DeepSeek', 'deepseek.v3.2'),
  onBedrock('Nova', 'amazon.nova-lite-v1:0'),
  ...(selectedEntries().some(({ label }) => label === 'google')
    ? [
        {
          name: 'Gemini',
          model: 'google/gemini-3.8-flash',
          keys: [...BEDROCK_KEYS, 'GOOGLE_GENERATIVE_AI_API_KEY'],
          language: () => google('gemini-3.8-flash'),
        },
      ]
    : []),
];

const req = {
  frogbot: { config: { ai: { providers: {}, routers: {} } } },
} as unknown as FrogBotRequest;

function asked(text: string): UIMessage {
  return { id: `u-${text}`, role: 'user', parts: [{ type: 'text', text }] };
}

function replied(model: string, text: string): UIMessage {
  return {
    id: `a-${model}`,
    role: 'assistant',
    parts: [{ type: 'text', text }],
    metadata: { usage: { model } },
  };
}

let claudeTurn: Promise<UIMessage> | undefined;

function thinkingTurn(): Promise<UIMessage> {
  claudeTurn ??= (async () => {
    const result = streamText({
      model: bedrock(CLAUDE),
      prompt: 'Think carefully: is 391 a prime number? Answer in one line.',
      providerOptions: thinking,
    });

    let message: UIMessage | undefined;

    for await (const next of readUIMessageStream({ stream: result.toUIMessageStream() })) {
      message = next;
    }

    expect(message?.parts.some(({ type }) => type === 'reasoning')).toBe(true);

    return { ...message!, metadata: { usage: { model: `bedrock/${CLAUDE}` } } };
  })();

  return claudeTurn;
}

async function reply(
  model: string,
  language: LanguageModel,
  messages: UIMessage[],
): Promise<string> {
  const { text } = await generateText({
    model: language,
    messages: await toAgentModelMessages({
      req,
      messages,
      model,
      tools: {},
      onUnavailable: 'throw',
    }),
    ...(model.includes('claude') ? { providerOptions: thinking } : {}),
  });

  return text;
}

for (const target of TARGETS) {
  describeLive(`switching from Claude on Bedrock to ${target.name}`, { keys: target.keys }, () => {
    it('answers after a Claude thinking turn, then Claude answers again', async () => {
      const history = [
        asked('Think carefully: is 391 a prime number? Answer in one line.'),
        await thinkingTurn(),
        asked('Repeat the number only.'),
      ];

      const answer = await reply(target.model, target.language(), history);

      expect(answer.trim()).not.toBe('');

      const back = await reply(`bedrock/${CLAUDE}`, bedrock(CLAUDE), [
        ...history,
        replied(target.model, answer),
        asked('Why is it not prime? One line.'),
      ]);

      expect(back.trim()).not.toBe('');
    });
  });
}
