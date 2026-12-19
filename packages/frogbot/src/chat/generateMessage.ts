import type { TextStreamPart, ToolSet, UIMessage } from 'ai';
import { consumeStream, createUIMessageStream, generateId, toUIMessageStream } from 'ai';

import type { AgentGenerateResult } from '../agents/types.js';
import type { AIOutput } from '../ai/types.js';
import type { CompactionParts } from './compaction/stream.js';
import { createMessageUsage } from './messagePersistence.js';
import { toolErrorText } from './toolErrorText.js';

export type GenerateMessageProps = {
  result: AgentGenerateResult<AIOutput>;
  originalMessages: UIMessage[];
  tools: ToolSet;
  model: string;
  /** Compaction parts the run emitted, put back between the steps they ran before. */
  compaction?: CompactionParts;
};

export async function generateMessage({
  result,
  originalMessages,
  tools,
  model,
  compaction,
}: GenerateMessageProps): Promise<UIMessage> {
  let responseMessage: UIMessage | undefined;
  const messageId = generateId();
  const replay = toUIMessageStream({
    stream: streamResult(result),
    tools,
    originalMessages,
    generateMessageId: () => messageId,
    onError: toolErrorText,
    sendSources: true,
    messageMetadata: ({ part }) =>
      part.type === 'finish'
        ? {
            usage: createMessageUsage(
              part.totalUsage,
              model,
              result.steps.at(-1)?.usage?.inputTokens,
            ),
            finishReason: part.finishReason,
          }
        : undefined,
  });

  const stream = createUIMessageStream({
    originalMessages,
    generateId: () => messageId,
    execute: ({ writer }) => {
      writer.merge(compaction ? compaction.wrap(replay) : replay);
    },
    onEnd: ({ responseMessage: message }) => {
      responseMessage = message;
    },
  });

  await consumeStream({ stream });
  if (!responseMessage) throw new Error('Agent generation produced no assistant message');

  return responseMessage;
}

function streamResult(
  result: AgentGenerateResult<AIOutput>,
): ReadableStream<TextStreamPart<ToolSet>> {
  const parts: TextStreamPart<ToolSet>[] = [{ type: 'start' }];

  for (const step of result.steps) {
    parts.push({ type: 'start-step', request: step.request, warnings: step.warnings ?? [] });

    for (const part of step.content) {
      parts.push(...toStreamParts(part));
    }

    parts.push({
      type: 'finish-step',
      response: step.response,
      usage: step.usage,
      performance: step.performance,
      finishReason: step.finishReason,
      rawFinishReason: step.rawFinishReason,
      providerMetadata: step.providerMetadata,
    });
  }

  parts.push({
    type: 'finish',
    finishReason: result.finishReason,
    rawFinishReason: result.rawFinishReason,
    totalUsage: result.totalUsage,
  });

  return new ReadableStream({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(part);
      }

      controller.close();
    },
  });
}

function toStreamParts(
  part: AgentGenerateResult['steps'][number]['content'][number],
): TextStreamPart<ToolSet>[] {
  if (part.type === 'text') {
    const id = generateId();

    return [
      { type: 'text-start', id, providerMetadata: part.providerMetadata },
      { type: 'text-delta', id, text: part.text, providerMetadata: part.providerMetadata },
      { type: 'text-end', id, providerMetadata: part.providerMetadata },
    ];
  }

  if (part.type === 'reasoning') {
    const id = generateId();

    return [
      { type: 'reasoning-start', id, providerMetadata: part.providerMetadata },
      { type: 'reasoning-delta', id, text: part.text, providerMetadata: part.providerMetadata },
      { type: 'reasoning-end', id, providerMetadata: part.providerMetadata },
    ];
  }

  return [part];
}
