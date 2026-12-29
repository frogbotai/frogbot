'use client';

import type { LexicalEditor } from 'lexical';
import { type FormEvent, type RefObject, useRef } from 'react';

import type { ComposerAttachment, useAttachments } from '../attachments.js';
import type { ComposerCommand, ComposerQueued, ComposerSubmission } from './context.js';
import type { createComposerDictation } from './dictation-node.js';
import type { ComposerHistory } from './history.js';
import {
  $readPrompt,
  $writePrompt,
  type ComposerPrompt,
  emptyPrompt,
  hasContent,
} from './prompt.js';
import { matchCommand } from './slash-menu.js';

interface ComposerSendState {
  attachments: ReturnType<typeof useAttachments>;
  pending: boolean;
  queue?: (entry: ComposerQueued) => void;
}

/**
 * What Send does with the prompt: runs its `/` command, queues it while a turn runs, or sends it,
 * and puts it back in the box when the send fails.
 */
export function useComposerSend({
  commands,
  dictation,
  disabled,
  editorRef,
  fail,
  history,
  onBeforeSubmit,
  onSubmit,
  state,
}: {
  commands?: readonly ComposerCommand[];
  dictation: ReturnType<typeof createComposerDictation>;
  disabled?: boolean;
  editorRef: RefObject<LexicalEditor | null>;
  fail: (source: 'command' | 'message') => (error: unknown) => void;
  history: ComposerHistory;
  onBeforeSubmit?: (prompt: ComposerSubmission) => boolean | Promise<boolean>;
  onSubmit: (prompt: ComposerPrompt, attachments: ComposerAttachment[]) => void | Promise<void>;
  state: RefObject<ComposerSendState>;
}) {
  const submitting = useRef(false);

  const clearText = () => editorRef.current?.update(() => $writePrompt(emptyPrompt));

  const runCommand = (command: ComposerCommand, input: string) => {
    const { queue } = state.current;

    if (command.queue && queue) {
      queue({
        kind: 'command',
        command,
        input,
        text: input ? `/${command.id} ${input}` : `/${command.id}`,
      });

      return;
    }

    void Promise.resolve()
      .then(() => command.execute(input))
      .catch(fail('command'));
  };

  const enqueue = (next: ComposerPrompt) => {
    const { attachments, queue } = state.current;

    if (!queue) return false;

    if (!hasContent(next, attachments.toSend) || attachments.uploading) return true;

    const keys = attachments.sendableKeys;

    attachments.hold(keys);
    history.add(next);
    clearText();
    queue({ kind: 'message', prompt: next, attachments: attachments.toSend, keys });

    return true;
  };

  const send = (next: ComposerPrompt) => {
    const current = state.current;
    const sent = current.attachments.sendableKeys;
    const filled = hasContent(next, current.attachments.toSend);

    if (!filled || current.pending || current.attachments.uploading) return;

    submitting.current = true;
    history.add(next);
    clearText();
    current.attachments.hold(sent);

    void new Promise<void>((resolve) => resolve(onSubmit(next, current.attachments.toSend)))
      .then(
        () => state.current.attachments.clear(sent),
        (error: unknown) => {
          fail('message')(error);
          restore(next, sent);
        },
      )
      .finally(() => {
        submitting.current = false;
      });
  };

  const restore = (next: ComposerPrompt, sent: number[]) => {
    const { attachments } = state.current;
    const typed = editorRef.current?.getEditorState().read($readPrompt) ?? emptyPrompt;
    const touched =
      Boolean(typed.text.trim()) ||
      attachments.items.some(
        (item) =>
          (Boolean(item.attachment) || item.state === 'uploading') && !sent.includes(item.key),
      );

    if (touched) {
      attachments.clear(sent);

      return;
    }

    attachments.release(sent);
    editorRef.current?.update(() => $writePrompt(next));
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();

    const editor = editorRef.current;

    if (!editor || disabled) return;

    if (dictation.finish()) {
      queueMicrotask(() => {
        editor.read(() => undefined);
        submit();
      });

      return;
    }

    const next = editor.getEditorState().read($readPrompt);
    const command = matchCommand(next.text, commands);

    if (command) {
      clearText();
      runCommand(command.command, command.input);

      return;
    }

    if (enqueue(next) || submitting.current) return;

    if (!onBeforeSubmit) {
      send(next);

      return;
    }

    submitting.current = true;

    void Promise.resolve()
      .then(() => onBeforeSubmit({ ...next, attachments: state.current.attachments.toSend }))
      .then(
        (handled) => {
          submitting.current = false;

          if (handled) clearText();
          else send(next);
        },
        (error: unknown) => {
          submitting.current = false;
          fail('command')(error);
        },
      );
  };

  return { runCommand, submit };
}
