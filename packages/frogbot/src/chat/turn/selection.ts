import type { ResolvedAgentSelection } from '../../agents/service.js';
import { assertAgentSelection } from '../../agents/service.js';
import type { AgentInstance, AgentModelId, AgentSelection } from '../../agents/types.js';
import type { SanitizedAIConfig } from '../../ai/types.js';
import type { DocID } from '../../collections/config/types.js';
import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/FrogBotError.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { TurnMessageDocument } from './messages.js';
import { messagesConfig } from './messages.js';

export function readSelection(
  message: Pick<TurnMessageDocument, 'model' | 'reasoning' | 'mode'>,
): AgentSelection {
  return {
    ...(message.model ? { model: message.model as AgentModelId } : {}),
    ...(message.reasoning ? { reasoning: message.reasoning } : {}),
    ...(message.mode ? { mode: message.mode } : {}),
  };
}

export function selectionData(selection: AgentSelection) {
  return {
    model: selection.model ?? null,
    reasoning: selection.reasoning ?? null,
    mode: selection.mode ?? null,
  };
}

export async function findGoverningSelection({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<AgentSelection> {
  const message = await findGoverningMessage({ req, chatId });

  return message ? readSelection(message) : {};
}

async function findGoverningMessage({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<TurnMessageDocument | undefined> {
  const result = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: {
      and: [
        { chat: { equals: chatId } },
        { role: { equals: 'user' } },
        { status: { not_equals: 'queued' } },
      ],
    },
    sort: ['-createdAt', '-id'],
    limit: 1,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return result.docs[0] as TurnMessageDocument | undefined;
}

/** Refuses a `mode` outside `ai.chat.modes` when the app lists modes. */
export function assertChatMode({
  config,
  mode,
}: {
  config: SanitizedAIConfig | undefined;
  mode: string | undefined;
}): void {
  const modes = config?.chat?.modes;

  if (mode === undefined || !modes || modes.some(({ value }) => value === mode)) return;

  throw frogbotError('request.invalid', {
    detail: `Mode '${mode}' is not one of this app's modes: ${modes.map(({ value }) => `'${value}'`).join(', ')}.`,
    fields: [{ path: 'mode', message: 'must be one of `ai.chat.modes`' }],
  });
}

/** Sets the mode of the chat's governing message, the newest one not queued, so later runs use it. */
export async function saveGoverningMode({
  req,
  chatId,
  mode,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  mode: string;
}): Promise<void> {
  const message = await findGoverningMessage({ req, chatId });

  if (!message) return;

  await req.frogbot.update({
    collection: messagesConfig(req).messagesSlug,
    id: message.id,
    data: { mode },
    req,
    overrideAccess: true,
  });
}

export async function assertStoredSelection({
  agent,
  config,
  selection,
  req,
}: {
  agent: AgentInstance;
  config: SanitizedAIConfig;
  selection: AgentSelection;
  req: FrogBotRequest;
}): Promise<ResolvedAgentSelection> {
  try {
    return await assertAgentSelection({ agent, config, selection, req });
  } catch (error) {
    if (isFrogBotError(error) && error.code.startsWith('agent.')) {
      throw frogbotError('turn.selection-unavailable', error.message);
    }

    throw error;
  }
}
