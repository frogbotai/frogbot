'use client';

import type { ChatDetail, ChatManifest } from '@frogbotai/protocol';
import { createContext, type ReactNode, use, useEffect, useState } from 'react';

import type { ChatPlatformAdapter } from './adapter.js';
import { ArtifactProvider } from './artifact.js';
import type { ArtifactPersistence, ArtifactRegistryItem } from './artifact-registry.js';
import type { ComposerCommand, MentionSource } from './composer/context.js';
import type { ComposerFeature } from './composer/features.js';
import type { ComposerHistoryStorage } from './composer/history.js';
import type { DataRenderer } from './data-part.js';
import type { SourceRecord } from './source-part.js';
import type { ToolRenderer } from './tool-registry.js';

export type ChatProviderValue = {
  adapter: ChatPlatformAdapter;
  manifest?: ChatManifest | null;
  error?: Error;
  loading: boolean;
  toolRenderers: readonly ToolRenderer[];
  dataRenderers: readonly DataRenderer[];
  commands?: readonly ComposerCommand[];
  mentionSources?: readonly MentionSource[];
  composerFeatures?: readonly ComposerFeature[];
  composerHistory?: ComposerHistoryStorage;
  detail?: ChatDetail;
  faviconUrl?: (pageUrl: string) => string | undefined;
  sourceHref?: (source: SourceRecord) => string | undefined;
};

const ChatContext = createContext<ChatProviderValue | undefined>(undefined);

export function ChatProvider({
  adapter,
  artifactKinds = [],
  artifactPersistence,
  children,
  commands,
  composerFeatures,
  composerHistory,
  dataRenderers = [],
  detail,
  faviconUrl,
  mentionSources,
  sourceHref,
  toolRenderers = [],
}: {
  adapter: ChatPlatformAdapter;
  artifactKinds?: readonly ArtifactRegistryItem[];
  artifactPersistence?: ArtifactPersistence;
  children: ReactNode;
  commands?: readonly ComposerCommand[];
  composerFeatures?: readonly ComposerFeature[];
  composerHistory?: ComposerHistoryStorage;
  dataRenderers?: readonly DataRenderer[];
  /**
   * How much of a turn's work every chat under the provider shows, over each agent's
   * `chat.detail`. A `<Chat detail>` wins over it.
   */
  detail?: ChatDetail;
  /** The favicon to show for a page in `LinkList`; without it, no favicon is requested. */
  faviconUrl?: (pageUrl: string) => string | undefined;
  mentionSources?: readonly MentionSource[];
  /** The link for a record a tool cited, such as its admin edit page; without it, sources are plain text. */
  sourceHref?: (source: SourceRecord) => string | undefined;
  toolRenderers?: readonly ToolRenderer[];
}) {
  const [state, setState] = useState<Pick<ChatProviderValue, 'manifest' | 'error' | 'loading'>>({
    loading: true,
  });

  useEffect(() => {
    let controller: AbortController | undefined;

    const load = () => {
      controller?.abort();

      const current = new AbortController();

      controller = current;

      adapter
        .loadManifest({ signal: current.signal })
        .then((manifest) => {
          if (current.signal.aborted) return;

          setState((previous) =>
            !previous.loading && JSON.stringify(previous.manifest) === JSON.stringify(manifest)
              ? previous
              : { manifest, loading: false },
          );
        })
        .catch((error: unknown) => {
          if (current.signal.aborted) return;

          setState((previous) =>
            !previous.loading && !previous.error
              ? previous
              : {
                  error: error instanceof Error ? error : new Error(String(error)),
                  loading: false,
                },
          );
        });
    };

    load();
    window.addEventListener('focus', load);

    return () => {
      window.removeEventListener('focus', load);
      controller?.abort();
    };
  }, [adapter]);

  return (
    <ChatContext
      value={{
        adapter,
        ...state,
        toolRenderers,
        dataRenderers,
        commands,
        mentionSources,
        composerFeatures,
        composerHistory,
        detail,
        faviconUrl,
        sourceHref,
      }}
    >
      <ArtifactProvider persistence={artifactPersistence} registry={artifactKinds}>
        {children}
      </ArtifactProvider>
    </ChatContext>
  );
}

export function useChatProvider(): ChatProviderValue | undefined {
  return use(ChatContext);
}
