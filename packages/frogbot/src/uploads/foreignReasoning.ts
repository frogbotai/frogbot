import type { LanguageModelMiddleware, ModelMessage, ProviderMetadata, UIMessage } from 'ai';

type UIPart = UIMessage['parts'][number];

type ModelRef = { provider: string; id: string; claude: boolean };

/**
 * Leaves out the reasoning parts another model family wrote, because a provider rejects reasoning
 * signed by a model it can't verify. A part's author is the model recorded on the part by
 * {@link reasoningAuthor}, else the model that wrote its message. The input messages are not
 * changed, so switching back to the author replays its reasoning.
 *
 * - Reasoning survives only within one provider key: `anthropic/` to `bedrock/` Claude drops it,
 *   because each provider adapter reads only its own signature namespace.
 * - Claude keeps reasoning from any Claude on the same provider. Every other model keeps only its
 *   own model id, so `gpt-6.1-sol` to `gpt-6-luna`, Gemini 2.5 to 3, or `us.` to `eu.` of one
 *   non-Claude model drop it. That loses visible-thinking continuity, never a request.
 * - Router aliases are resolved to their model before the rule applies.
 */
export function dropForeignReasoning({
  messages,
  model,
  resolve = (name) => name,
}: {
  messages: UIMessage[];
  model: string;
  resolve?: (model: string) => string;
}): UIMessage[] {
  const target = parseModel(resolve(model));

  return messages.flatMap((message) => {
    if (message.role !== 'assistant' || !message.parts.some(isReasoning)) return [message];

    const writer = authorOf(message);
    const parts = message.parts.filter(
      (part) => !isReasoning(part) || keeps({ part, writer, target, resolve }),
    );

    if (parts.length === message.parts.length) return [message];

    return parts.length === 0 ? [] : [{ ...message, parts }];
  });
}

function keeps({
  part,
  writer,
  target,
  resolve,
}: {
  part: UIPart;
  writer: string | undefined;
  target: ModelRef | undefined;
  resolve: (model: string) => string;
}): boolean {
  if (!target) return true;

  const name =
    taggedModel('providerMetadata' in part ? part.providerMetadata : undefined) ?? writer;

  if (name === undefined) return target.claude && namespaceOf(part) === target.provider;

  const author = parseModel(resolve(name));

  return author !== undefined && sameFamily(author, target);
}

function sameFamily(author: ModelRef, target: ModelRef): boolean {
  return (
    author.provider === target.provider &&
    (author.id === target.id || (author.claude && target.claude))
  );
}

/**
 * The messages for one step of a turn, without the reasoning another model family wrote, as a steer
 * that switches the model mid-turn leaves behind. A part's author is the model recorded on it by
 * {@link tagReasoning}; the chat history before the turn is `promptModel`'s. An assistant message
 * left with no parts is omitted.
 */
export function stepReasoning({
  messages,
  promptModel,
  model,
  resolve,
}: {
  messages: ModelMessage[];
  promptModel: string;
  model: string;
  resolve: (model: string) => string;
}): ModelMessage[] {
  const target = parseModel(resolve(model));

  if (!target) return messages;

  const foreign = (author: string) => {
    if (author === model) return false;

    const ref = parseModel(resolve(author));

    return !ref || !sameFamily(ref, target);
  };

  const sent = messages.flatMap((message) => {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) return [message];

    const content = message.content.filter(
      (part) => !isReasoning(part) || !foreign(taggedModel(part.providerOptions) ?? promptModel),
    );

    if (content.length === message.content.length) return [message];

    return content.length === 0 ? [] : [{ ...message, content }];
  });

  const unchanged =
    sent.length === messages.length && sent.every((message, index) => message === messages[index]);

  return unchanged ? messages : sent;
}

/**
 * Records `model` as the author of a reasoning part, in its `frogbot` provider metadata, so a turn
 * that a steer switched between models keeps track of who wrote each part. A streamed chunk without
 * provider metadata keeps the one already recorded, so only the start is always tagged.
 */
export function tagReasoning<T extends { type: string; providerMetadata?: ProviderMetadata }>(
  part: T,
  model: string,
): T {
  const content = isReasoning(part);

  if (!content && !part.type.startsWith('reasoning-')) return part;

  if (!content && part.type !== 'reasoning-start' && !part.providerMetadata) return part;

  return { ...part, providerMetadata: { ...part.providerMetadata, frogbot: { model } } };
}

/** Tags every reasoning part a step's model writes, on both `generate` and `stream`. */
export function reasoningAuthor(model: string): LanguageModelMiddleware {
  return {
    specificationVersion: 'v4',
    wrapGenerate: async ({ doGenerate }) => {
      const result = await doGenerate();

      return { ...result, content: result.content.map((part) => tagReasoning(part, model)) };
    },
    wrapStream: async ({ doStream }) => {
      const { stream, ...rest } = await doStream();

      return {
        ...rest,
        stream: stream.pipeThrough(
          new TransformStream({
            transform: (part, controller) => controller.enqueue(tagReasoning(part, model)),
          }),
        ),
      };
    },
  };
}

function taggedModel(metadata: ProviderMetadata | undefined): string | undefined {
  const model = metadata?.frogbot?.model;

  return typeof model === 'string' ? model : undefined;
}

function authorOf(message: UIMessage): string | undefined {
  const metadata = message.metadata as { usage?: { model?: unknown } } | null | undefined;
  const model = metadata?.usage?.model;

  return typeof model === 'string' ? model : undefined;
}

function parseModel(model: string): ModelRef | undefined {
  const separator = model.indexOf('/');

  if (separator <= 0) return undefined;

  const id = model.slice(separator + 1);

  return { provider: model.slice(0, separator), id, claude: id.toLowerCase().includes('claude') };
}

function namespaceOf(part: UIPart): string | undefined {
  const metadata = 'providerMetadata' in part ? part.providerMetadata : undefined;

  return metadata ? Object.keys(metadata).find((key) => key !== 'frogbot') : undefined;
}

function isReasoning<T extends { type: string }>(
  part: T,
): part is Extract<T, { type: 'reasoning' | 'reasoning-file' }> {
  return part.type === 'reasoning' || part.type === 'reasoning-file';
}
