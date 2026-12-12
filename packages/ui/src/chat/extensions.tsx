'use client';

import { createContext, type ReactNode, use, useMemo } from 'react';

import type { MentionSource } from './composer/context.js';

/** What a plugin adds to every chat inside it, such as Drive's `@` files and its Save to Drive. */
export type ChatExtensions = {
  /** More `@` sources, after the chat's own. */
  mentionSources?: readonly MentionSource[];
  /**
   * Replaces saving a file to the app's files, as from a document's ••• menu or an open
   * attachment. It may ask where first; it resolves once saved, and rejects with an `AbortError`
   * `DOMException` when the person cancels.
   */
  saveFile?: (file: File) => Promise<void>;
  /** The menu label for `saveFile`, such as `Save to Drive`. Defaults to `Save to Files`. */
  saveFileLabel?: string;
};

const ChatExtensionsContext = createContext<ChatExtensions>({});

/**
 * Adds `mentionSources` and a `saveFile` to every chat inside it. Providers nest: mention sources
 * add up and the innermost `saveFile` wins.
 */
export function ChatExtensionsProvider({
  children,
  mentionSources,
  saveFile,
  saveFileLabel,
}: ChatExtensions & { children: ReactNode }) {
  const parent = use(ChatExtensionsContext);
  const value = useMemo<ChatExtensions>(
    () => ({
      mentionSources: [...(parent.mentionSources ?? []), ...(mentionSources ?? [])],
      saveFile: saveFile ?? parent.saveFile,
      saveFileLabel: saveFile ? saveFileLabel : parent.saveFileLabel,
    }),
    [mentionSources, parent, saveFile, saveFileLabel],
  );

  return <ChatExtensionsContext value={value}>{children}</ChatExtensionsContext>;
}

/** The extensions of the nearest `ChatExtensionsProvider`, or none. */
export function useChatExtensions(): ChatExtensions {
  return use(ChatExtensionsContext);
}

/** The label for saving a file to the app's files. */
export function saveFileLabel(extensions: ChatExtensions): string {
  return extensions.saveFileLabel ?? 'Save to Files';
}

/** Whether a `saveFile` failure means the person cancelled, such as closing its folder picker. */
export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
