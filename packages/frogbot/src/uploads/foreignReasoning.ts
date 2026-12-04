import type { ModelMessage, ProviderMetadata, UIMessage } from 'ai';

type UIPart = UIMessage['parts'][number];

type ModelRef = { provider: string; id: string; claude: boolean };

/**
 * Leaves out the reasoning parts another model family wrote, because a provider rejects reasoning
 * signed by a model it can't verify. Claude keeps reasoning from any Claude on the same provider,
 * and every other model keeps only its own. A part's author is the model recorded on the part by
 * {@link tagReasoning}, else the model that wrote its message. The input messages are not changed.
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
      (part) =>
        part.type !== 'reasoning' || !foreign(taggedModel(part.providerOptions) ?? promptModel),
    );

    if (content.length === message.content.length) return [message];

    return content.length === 0 ? [] : [{ ...message, content }];
  });

  const unchanged =
    sent.length === messages.length && sent.every((message, index) => message === messages[index]);

  return unchanged ? messages : sent;
}

/**
 * Records `model` as the author of a streamed reasoning part, in its `frogbot` provider metadata,
 * so a turn that a steer switched between models keeps track of who wrote each part. A chunk
 * without provider metadata keeps the one already recorded, so only the start is always tagged.
 */
export function tagReasoning<T extends { type: string; providerMetadata?: ProviderMetadata }>(
  part: T,
  model: string,
): T {
  if (!part.type.startsWith('reasoning-')) return part;

  if (part.type !== 'reasoning-start' && !part.providerMetadata) return part;

  return { ...part, providerMetadata: { ...part.providerMetadata, frogbot: { model } } };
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

function isReasoning(part: UIPart): boolean {
  return part.type === 'reasoning';
}
