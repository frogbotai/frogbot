import { getToolName } from 'ai';
import { commitTransaction, initTransaction, killTransaction, NotFound } from 'payload';

import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import { FrogBotError } from '../errors/FrogBotError.js';
import { toPayloadRequest } from '../seams/request.js';
import {
  currentLabel,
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
  type ToolPart,
  type TurnMessageDocument,
} from './turn/messages.js';
import { updateToolOutput } from './updateToolOutput.js';

export type UndoChangeProps = {
  req: FrogBotRequest;
  chatId: DocID;
  messageId: DocID;
  /** A `RecordChange`'s `id`, from the `update_records` call's output in that message. */
  changeId: string;
};

export type UndoChangeResult = { change: RecordChange };

const TOOL = 'update_records';

type Found = { part: ToolPart; change: RecordChange };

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

    if (change) return { part, change };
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

async function exists(req: FrogBotRequest, change: RecordChange): Promise<boolean> {
  const doc = await req.frogbot
    .findByID({
      collection: change.collection,
      id: change.recordId,
      depth: 0,
      disableErrors: true,
      overrideAccess: true,
    })
    .catch(() => null);

  return Boolean(doc);
}

async function asConflict(
  req: FrogBotRequest,
  error: unknown,
  change: RecordChange,
): Promise<unknown> {
  const unreadable = () =>
    conflict(change, `'${change.field}' can't be read or checked any more.`, {
      reason: 'unreadable',
    });

  if (
    error instanceof NotFound ||
    (error instanceof FrogBotError && error.code === 'doc.not-found')
  ) {
    return (await exists(req, change))
      ? unreadable()
      : conflict(change, 'The record no longer exists.', { reason: 'deleted' });
  }

  if (!(error instanceof FrogBotError) || error.code !== 'doc.conflict') return error;

  const data = error.data ?? {};
  const label = 'current' in data ? currentLabel(req, change, data.current) : undefined;

  return 'current' in data
    ? conflict(change, `'${change.field}' changed since the agent's edit.`, {
        reason: 'changed',
        current: data.current,
        ...(label ? { currentLabel: label } : {}),
      })
    : unreadable();
}

type Mark = 'marked' | 'already' | 'gone';

async function mark(
  { req, chatId, changeId }: UndoChangeProps,
  part: ToolPart,
  state: RecordChange['state'],
): Promise<Mark> {
  let result: Mark = 'gone';

  const written = await updateToolOutput({
    req,
    chatId,
    toolCallId: part.toolCallId,
    toolName: TOOL,
    matches: (output) => findChange(output, changeId) !== undefined,
    output: (current: unknown) => {
      const output = current as Record<string, unknown>;

      result = findChange(output, changeId)?.state === state ? 'already' : 'marked';

      return {
        ...output,
        changes: (output.changes as RecordChange[]).map((candidate) =>
          candidate.id === changeId ? { ...candidate, state } : candidate,
        ),
      };
    },
  });

  return written ? result : 'gone';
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

  const undone: RecordChange = { ...change, state: 'undone' };
  const ownsTransaction = await initTransaction(payloadReq);

  let claimed = false;

  try {
    const marked = await mark(props, part, 'undone');

    if (marked === 'gone') throw unavailable();
    if (marked === 'already') {
      if (ownsTransaction) await commitTransaction(payloadReq);

      return { change: undone };
    }

    claimed = true;

    const saved = await req.frogbot.update({
      collection: change.collection,
      id: change.recordId,
      data: { [change.field]: change.old },
      draft: drafts,
      ...(change.locale ? { locale: change.locale } : {}),
      fallbackLocale: 'none',
      depth: 0,
      req,
      overrideAccess: false,
      ifUnchanged: { [change.field]: storedValue(change.new) },
    });

    if (!sameValue(saved[change.field], change.old)) {
      throw frogbotError('chat.undo-refused', {
        detail: `'${change.field}' didn't save its earlier value, so Undo left it as it is: this user may not change it, or a hook changed the value.`,
      });
    }

    if (ownsTransaction) await commitTransaction(payloadReq);

    return { change: undone };
  } catch (error) {
    if (ownsTransaction) await killTransaction(payloadReq);
    else if (claimed) await mark(props, part, 'undoable').catch(() => undefined);

    const again = await findStoredChange(props).catch(() => undefined);

    if (again?.change.state === 'undone') return { change: again.change };

    throw await asConflict(req, error, change);
  }
}
