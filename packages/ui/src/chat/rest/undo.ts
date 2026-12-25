import { type FrogBotSDK, FrogBotSDKError } from '@frogbotai/sdk';

import type { UndoChangeOutcome, UndoChangeTarget } from '../adapter.js';
import { chatRequest } from './request.js';

const UNAVAILABLE = new Set(['chat.undo-unavailable', 'chat.undo-forged']);

function conflictOf(data: unknown): UndoChangeOutcome {
  const { reason, current, currentLabel } = (data ?? {}) as {
    reason?: unknown;
    current?: unknown;
    currentLabel?: unknown;
  };

  if (reason === 'deleted' || reason === 'unreadable') return { status: 'conflict', reason };

  return {
    status: 'conflict',
    reason: 'changed',
    current,
    ...(typeof currentLabel === 'string' ? { currentLabel } : {}),
  };
}

/** `POST /frogbot/chat/undo`, with its conflict and "no longer available" answers as outcomes. */
export async function undoChange(
  sdk: FrogBotSDK,
  { chatId, messageId, changeId }: UndoChangeTarget,
): Promise<UndoChangeOutcome> {
  try {
    await chatRequest(sdk, '/frogbot/chat/undo', {
      method: 'POST',
      body: JSON.stringify({ chatId, messageId, changeId }),
      headers: { 'Content-Type': 'application/json' },
    });

    return { status: 'undone' };
  } catch (error) {
    if (!(error instanceof FrogBotSDKError)) throw error;
    if (error.code === 'chat.undo-conflict') return conflictOf(error.problem?.data);
    if (UNAVAILABLE.has(error.code)) return { status: 'unavailable' };

    throw error;
  }
}
