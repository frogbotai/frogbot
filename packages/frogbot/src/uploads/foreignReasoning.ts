import type { ModelMessage, UIMessage } from 'ai';

type UIPart = UIMessage['parts'][number];

type ModelRef = { provider: string; id: string; claude: boolean };

/**
 * Leaves out the reasoning parts another model family wrote, because a provider rejects reasoning
 * signed by a model it can't verify. Claude keeps reasoning from any Claude on the same provider,
 * and every other model keeps only its own. The input messages are not changed.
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

    const author = authorOf(message, resolve);
    const parts = message.parts.filter(
      (part) => !isReasoning(part) || keeps({ author, part, target }),
    );

    if (parts.length === message.parts.length) return [message];

    return parts.length === 0 ? [] : [{ ...message, parts }];
  });
}

function keeps({
  author,
  part,
  target,
}: {
  author: ModelRef | undefined;
  part: UIPart;
  target: ModelRef | undefined;
}): boolean {
  if (!target) return true;

  if (!author) return target.claude && namespaceOf(part) === target.provider;

  return sameFamily(author, target);
}

function sameFamily(author: ModelRef, target: ModelRef): boolean {
  return (
    author.provider === target.provider &&
    (author.id === target.id || (author.claude && target.claude))
  );
}

/**
 * The messages for one step of a turn: without reasoning when a model of another family wrote part
 * of them, as a steer that switches the model mid-turn does. `writers` are the turn's earlier models.
 */
export function stepReasoning({
  messages,
  writers,
  model,
  resolve,
}: {
  messages: ModelMessage[];
  writers: Array<string | undefined>;
  model: string;
  resolve: (model: string) => string;
}): ModelMessage[] {
  const target = parseModel(resolve(model));
  const foreign = writers.some((writer) => {
    if (!writer || writer === model) return false;

    const author = parseModel(resolve(writer));

    return !author || !target || !sameFamily(author, target);
  });

  if (!foreign) return messages;

  return messages.map((message) =>
    message.role === 'assistant' && Array.isArray(message.content)
      ? { ...message, content: message.content.filter(({ type }) => type !== 'reasoning') }
      : message,
  );
}

function authorOf(message: UIMessage, resolve: (model: string) => string): ModelRef | undefined {
  const metadata = message.metadata as { usage?: { model?: unknown } } | null | undefined;
  const model = metadata?.usage?.model;

  return typeof model === 'string' ? parseModel(resolve(model)) : undefined;
}

function parseModel(model: string): ModelRef | undefined {
  const separator = model.indexOf('/');

  if (separator <= 0) return undefined;

  const id = model.slice(separator + 1);

  return { provider: model.slice(0, separator), id, claude: id.toLowerCase().includes('claude') };
}

function namespaceOf(part: UIPart): string | undefined {
  const metadata = 'providerMetadata' in part ? part.providerMetadata : undefined;

  return metadata ? Object.keys(metadata)[0] : undefined;
}

function isReasoning(part: UIPart): boolean {
  return part.type === 'reasoning';
}
