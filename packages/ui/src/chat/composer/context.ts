'use client';

import { createContext, type ReactNode, type RefObject, use } from 'react';

import type { ComposerAttachment } from '../attachments.js';
import type { TranscriptionUpdate } from '../dictation.js';
import type { ComposerHistory } from './history.js';
import type { ComposerPrompt } from './prompt.js';

/** A `/` command. Picking one without `arguments` runs it; with `arguments`, `/id rest` runs it on send. */
export interface ComposerCommand {
  id: string;
  title: string;
  description?: string;
  arguments?: boolean;
  disabled?: boolean;
  /** Mid-turn, waits in the chat's queue as its `/` text instead of running at once. */
  queue?: boolean;
  execute: (input: string) => void | Promise<void>;
}

/** A prompt about to be sent, with the attachments that go with it. */
export type ComposerSubmission = ComposerPrompt & { attachments: readonly ComposerAttachment[] };

/**
 * A send held back while a turn runs. A message's `keys` name the attachment cards the composer
 * keeps, hidden, until the entry is sent, edited back or removed.
 */
export type ComposerQueued =
  | {
      kind: 'message';
      prompt: ComposerPrompt;
      attachments: ComposerAttachment[];
      keys: number[];
    }
  | { kind: 'command'; command: ComposerCommand; input: string; text: string };

/** One result an `@` mention source offers. */
export interface MentionItem {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  data?: Record<string, unknown>;
}

/** Where `@` mentions come from; `search` runs on each keystroke and is aborted by the next. */
export interface MentionSource {
  id: string;
  search: (
    query: string,
    options: { signal: AbortSignal },
  ) => readonly MentionItem[] | Promise<readonly MentionItem[]>;
}

export interface ComposerEditorContextValue {
  submit: () => void;
  escape: () => boolean;
  commands?: readonly ComposerCommand[];
  runCommand?: (command: ComposerCommand, input: string) => void;
  mentionSources?: readonly MentionSource[];
  history?: ComposerHistory;
  attachments?: {
    add: (files: File[]) => void;
    addPaste: (text: string) => void;
    storage: boolean;
  };
}

export const ComposerEditorContext = createContext<RefObject<ComposerEditorContextValue>>({
  current: { submit: () => undefined, escape: () => false },
});

export function useComposerEditor() {
  return use(ComposerEditorContext);
}

/** Links the mic to the composer: open while the mic is on, so a send can end the dictation first. */
export interface ComposerDictation {
  open: (finish: () => void) => void;
  close: () => void;
  write: (update: TranscriptionUpdate) => void;
}

export const ComposerDictationContext = createContext<ComposerDictation | undefined>(undefined);
