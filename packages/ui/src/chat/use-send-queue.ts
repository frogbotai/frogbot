'use client';

import { generateId } from 'ai';
import { type RefObject, useRef, useState } from 'react';

import type { ComposerAttachment } from './attachments.js';
import type { ComposerHandle } from './composer/composer.js';
import type { ComposerQueued } from './composer/context.js';
import type { ComposerPrompt } from './composer/prompt.js';

/** The start of the key a chat has until the server gives it an id. */
export const NEW_CHAT_KEY = 'new:';

export type QueueEntry = {
  id: string;
  chatKey: string;
  queued: ComposerQueued;
  paused: boolean;
  steering: boolean;
};

/** The sends and commands the chat holds while a turn runs, in order, each for the chat it was typed in. */
export function useSendQueue({
  chatKey,
  composer,
  onError,
  send,
  steer: steerMessage,
}: {
  chatKey: string;
  composer: RefObject<ComposerHandle | null>;
  onError: (error: Error, source: 'command' | 'message' | 'steer') => void;
  send: (prompt: ComposerPrompt, attachments: ComposerAttachment[]) => Promise<void>;
  /** Adds a message to the running turn; `false` when there is no turn to add it to. */
  steer: (
    id: string,
    prompt: ComposerPrompt,
    attachments: ComposerAttachment[],
  ) => Promise<boolean>;
}) {
  const [all, setAll] = useState<QueueEntry[]>([]);
  const [running, setRunning] = useState(false);
  const latest = useRef(all);
  const isRunning = useRef(false);

  const entries = all.filter((entry) => entry.chatKey === chatKey);
  const next = entries.find(({ paused, steering }) => !paused && !steering);

  function update(change: (current: QueueEntry[]) => QueueEntry[]) {
    latest.current = change(latest.current);
    setAll(latest.current);
  }

  function mark(match: (entry: QueueEntry) => boolean, state: Partial<QueueEntry>) {
    update((current) => current.map((entry) => (match(entry) ? { ...entry, ...state } : entry)));
  }

  function take(entry: QueueEntry) {
    update((current) => current.filter(({ id }) => id !== entry.id));
  }

  function enqueue(queued: ComposerQueued) {
    update((current) => [
      ...current,
      { id: generateId(), chatKey, queued, paused: false, steering: false },
    ]);
  }

  function drop(match: (entry: QueueEntry) => boolean) {
    const gone = latest.current.filter(match);

    if (gone.length === 0) return;

    for (const entry of gone) composer.current?.discard(entry.queued);

    update((current) => current.filter((entry) => !match(entry)));
  }

  function pause() {
    mark(() => true, { paused: true });
  }

  function leaveChat() {
    drop((entry) => entry.chatKey.startsWith(NEW_CHAT_KEY));
    pause();
  }

  function moveNewChat(created: string) {
    mark((entry) => entry.chatKey.startsWith(NEW_CHAT_KEY), { chatKey: created });
  }

  async function run(entry: QueueEntry) {
    const { queued } = entry;

    isRunning.current = true;
    setRunning(true);
    take(entry);

    try {
      if (queued.kind === 'message') {
        await send(queued.prompt, queued.attachments);
        composer.current?.discard(queued);
      } else {
        await queued.command.execute(queued.input);
      }
    } catch (error) {
      if (queued.kind === 'message') update((current) => [entry, ...current]);

      pause();
      onError(error instanceof Error ? error : new Error(String(error)), queued.kind);
    } finally {
      isRunning.current = false;
      setRunning(false);
    }
  }

  function runNext() {
    if (next && !isRunning.current) void run(next);
  }

  function sendNow(entry: QueueEntry) {
    if (isRunning.current) return;

    mark((candidate) => candidate.chatKey === entry.chatKey, { paused: false });
    void run(entry);
  }

  function edit(entry: QueueEntry) {
    if (composer.current?.edit(entry.queued)) take(entry);
  }

  async function steer(entry: QueueEntry) {
    const { id, queued } = entry;

    if (queued.kind !== 'message') return;

    const setSteering = (steering: boolean) =>
      mark((candidate) => candidate.id === id, { steering });

    setSteering(true);

    try {
      if (!(await steerMessage(id, queued.prompt, queued.attachments))) setSteering(false);
    } catch (error) {
      setSteering(false);
      onError(error instanceof Error ? error : new Error('Failed to steer'), 'steer');
    }
  }

  return {
    entries,
    running,
    drop,
    edit,
    enqueue,
    leaveChat,
    moveNewChat,
    pause,
    runNext,
    sendNow,
    steer: (entry: QueueEntry) => void steer(entry),
  };
}
