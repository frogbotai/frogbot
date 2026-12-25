import { getToolName } from 'ai';
import { commitTransaction, initTransaction, killTransaction, NotFound } from 'payload';

import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { FrogBotError } from '../errors/FrogBotError.js';
import { toPayloadRequest } from '../seams/request.js';
import {
  findChange,
  type RecordChange,
  sameValue,
  storedValue,
  verifyChange,
} from '../tools/records/changes.js';
import type { FrogBotRequest } from '../types/request.js';
import { relationID } from '../utilities/relationID.js';
import { findWritableChat } from './findChat.js';
import {
  isToolPart,
  messagesConfig,
  OUTPUT_UPDATED,
  type ToolPart,
  type TurnMessageDocument,
  updateMessageIfVersion,
} from './turn/messages.js';

export type UndoChangeProps = {
  req: FrogBotRequest;
  chatId: DocID;
  messageId: DocID;
  /** A `RecordChange`'s `id`, from the `update_records` call's output in that message. */
  changeId: string;
};

export type UndoChangeResult = { change: RecordChange };

const TOOL = 'update_records';

type Found = { message: TurnMessageDocument; part: ToolPart; change: RecordChange };

async function findStoredChange({
  req,
  chatId,
  messageId,
  changeId,
}: UndoChangeProps): Promise<Found> {
  const message = (await req.frogbot
    .findByID({
      collection: messagesConfig(req).messagesSlug,
      id: messageId,
      depth: 0,
      disableErrors: true,
      req,
      overrideAccess: true,
    })
    .catch(() => null)) as TurnMessageDocument | null;

  if (!message || String(relationID(message.chat)) !== String(chatId)) throw unavailable();

  for (const part of message.parts) {
    if (!isToolPart(part) || getToolName(part) !== TOOL || part.state !== 'output-available') {
      continue;
    }

    const change = findChange(part.output, changeId);

    if (change) return { message, part, change };
  }

  throw unavailable();
}

function unavailable() {
  return frogbotError('chat.undo-unavailable');
}

function conflict(change: RecordChange, detail: string, data: Record<string, unknown>) {
  return frogbotError('chat.undo-conflict', {
    detail,
    data: { field: change.field, ...data },
  });
}

function asConflict(error: unknown, change: RecordChange): unknown {
  if (
    error instanceof NotFound ||
    (error instanceof FrogBotError && error.code === 'doc.not-found')
  ) {
    return conflict(change, 'The record no longer exists.', { reason: 'deleted' });
  }

  if (!(error instanceof FrogBotError) || error.code !== 'doc.conflict') return error;

  const data = error.data ?? {};

  return 'current' in data
    ? conflict(change, `'${change.field}' changed since the agent's edit.`, {
        reason: 'changed',
        current: data.current,
      })
    : conflict(change, `'${change.field}' can't be read or checked any more.`, {
        reason: 'unreadable',
      });
}

const MARK_ATTEMPTS = 5;

async function markUndone(props: UndoChangeProps): Promise<RecordChange> {
  for (let attempt = 0; attempt < MARK_ATTEMPTS; attempt++) {
    const { message, part, change } = await findStoredChange(props);
    const output = part.output as Record<string, unknown>;
    const changes = (output.changes as RecordChange[]).map((candidate) =>
      candidate.id === change.id ? { ...candidate, state: 'undone' as const } : candidate,
    );

    const marked = {
      ...part,
      output: { ...output, changes },
      toolMetadata: { ...part.toolMetadata, [OUTPUT_UPDATED]: true },
    };

    const written = await updateMessageIfVersion({
      req: props.req,
      message,
      data: { parts: message.parts.map((candidate) => (candidate === part ? marked : candidate)) },
    });

    if (written) return { ...change, state: 'undone' };
  }

  throw unavailable();
}

/**
 * Sets one field an agent's `update_records` call changed back to its value before the call, and
 * marks the change `undone` in the chat. The write runs as the signed-in user through an ordinary
 * update, with `ifUnchanged`, so it throws `chat.undo-conflict` and writes nothing when the field
 * no longer holds what the agent saved. A change already undone returns as it is.
 */
export async function undoChange(props: UndoChangeProps): Promise<UndoChangeResult> {
  const { req, chatId } = props;

  if (!req.frogbot.config.chat.enabled) throw new NotFound(req.t);

  await findWritableChat({ req, chatId });

  const { part, change } = await findStoredChange(props);

  if (!verifyChange(req.frogbot.secret, { chatId, toolCallId: part.toolCallId }, change)) {
    throw frogbotError('chat.undo-forged');
  }

  if (change.state === 'undone') return { change };
  if (change.state !== 'undoable') throw unavailable();

  const payloadReq = toPayloadRequest(req);
  const drafts = Boolean(
    payloadReq.payload.collections[change.collection]?.config.versions?.drafts,
  );

  const ownsTransaction = await initTransaction(payloadReq);

  try {
    const saved = await req.frogbot.update({
      collection: change.collection,
      id: change.recordId,
      data: { [change.field]: change.old },
      draft: drafts,
      ...(change.locale ? { locale: change.locale } : {}),
      depth: 0,
      req,
      overrideAccess: false,
      ifUnchanged: { [change.field]: storedValue(change.new) },
    });

    if (!sameValue(saved[change.field], change.old)) {
      throw frogbotError('auth.forbidden', {
        detail: `'${change.field}' didn't save its earlier value, so Undo left it as it is: this user may not change it, or a hook changed the value.`,
      });
    }

    const undone = await markUndone(props);

    if (ownsTransaction) await commitTransaction(payloadReq);

    return { change: undone };
  } catch (error) {
    if (ownsTransaction) await killTransaction(payloadReq);

    const again = await findStoredChange(props).catch(() => undefined);

    if (again?.change.state === 'undone') return { change: again.change };

    throw asConflict(error, change);
  }
}
