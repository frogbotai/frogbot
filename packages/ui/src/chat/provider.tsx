'use client';

import type { ChatDetail, ChatManifest } from '@frogbotai/protocol';
import {
  type ComponentType,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useState,
} from 'react';

import type { ChatPlatformAdapter } from './adapter.js';
import { ArtifactToolCard, artifactToolRenderers } from './artifacts/artifact-tool-card.js';
import { ArtifactsProvider } from './artifacts/context.js';
import type { ArtifactKinds } from './artifacts/types.js';
import type { ComposerCommand, MentionSource } from './composer/context.js';
import type { ComposerFeature } from './composer/features.js';
import type { ComposerHistoryStorage } from './composer/history.js';
import type { DataRenderer } from './data-part.js';
import { useChatExtensions } from './extensions.js';
import type { ChatRecordPanelProps } from './panel/entries.js';
import type { FileViewer } from './panel/file-viewers.js';
import { ToolViewsProvider } from './panel/tool-views.js';
import type { SourceRecord } from './source-part.js';
import type { ToolRenderer } from './tool-registry.js';

export type ChatProviderValue = {
  adapter: ChatPlatformAdapter;
  manifest?: ChatManifest | null;
  error?: Error;
  /** The component that shows each artifact kind, so a provider inside another can pass them on. */
  artifactKinds: ArtifactKinds;
  loading: boolean;
  toolRenderers: readonly ToolRenderer[];
  dataRenderers: readonly DataRenderer[];
  commands?: readonly ComposerCommand[];
  mentionSources?: readonly MentionSource[];
  /**
   * The composer's editor features. A list replaces the defaults, and the last feature with a key
   * wins: spread `defaultComposerFeatures` to add one, `[...defaultComposerFeatures, tabs]`.
   */
  composerFeatures?: readonly ComposerFeature[];
  composerHistory?: ComposerHistoryStorage;
  detail?: ChatDetail;
  faviconUrl?: (pageUrl: string) => string | undefined;
  fileViewers?: readonly FileViewer[];
  recordPanel?: ComponentType<ChatRecordPanelProps>;
  recordFromHref?: (href: string) => SourceRecord | undefined;
  recordPreview?: (record: SourceRecord) => boolean;
  sourceHref?: (source: SourceRecord) => string | undefined;
};

const NO_KINDS: ArtifactKinds = {};

const ChatContext = createContext<ChatProviderValue | undefined>(undefined);

/**
 * Gives the chat its adapter, manifest and renderers. A provider inside another inherits the
 * side panel's props it doesn't set (`fileViewers`, `recordPanel`, `recordFromHref`,
 * `recordPreview`, `sourceHref`, `faviconUrl` and `artifactKinds`), and with the same adapter it shares the outer chat's
 * artifacts, so a custom admin `Chat` that wraps its own provider to add mention sources keeps the
 * admin's record panel, record links, file viewers and artifact kinds.
 */
export function ChatProvider({
  adapter: baseAdapter,
  artifactKinds,
  children,
  commands,
  composerFeatures,
  composerHistory,
  dataRenderers = [],
  detail,
  faviconUrl,
  fileViewers,
  mentionSources: ownMentionSources,
  recordFromHref,
  recordPanel,
  recordPreview,
  sourceHref,
  toolRenderers = [],
}: {
  adapter: ChatPlatformAdapter;
  /** The component that shows each artifact kind, by slug: `{ slides: SlidesPanel }`. */
  artifactKinds?: ArtifactKinds;
  children: ReactNode;
  commands?: readonly ComposerCommand[];
  /**
   * The composer's editor features. A list replaces the defaults, and the last feature with a key
   * wins: spread `defaultComposerFeatures` to add one, `[...defaultComposerFeatures, tabs]`.
   */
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
  /** Viewers for files opened in the side panel, tried before core's. */
  fileViewers?: readonly FileViewer[];
  mentionSources?: readonly MentionSource[];
  /** Shows a record in the side panel, with its own bar; without it, records open by `sourceHref`. */
  recordPanel?: ComponentType<ChatRecordPanelProps>;
  /** The record a link in an answer points at, if any; with `recordPanel`, a click opens it in the side panel. */
  recordFromHref?: (href: string) => SourceRecord | undefined;
  /**
   * Whether a record can show in a live preview. With it and `recordPanel`, a record the agent
   * saves opens beside the answer in the preview while the reply streams, once per reply and only
   * when the side panel is closed. The admin chat checks the collection's Live Preview.
   */
  recordPreview?: (record: SourceRecord) => boolean;
  /** The link for a record a tool cited, such as its admin edit page; without it, sources are plain text. */
  sourceHref?: (source: SourceRecord) => string | undefined;
  toolRenderers?: readonly ToolRenderer[];
}) {
  const parent = use(ChatContext);
  const kinds = artifactKinds ?? parent?.artifactKinds ?? NO_KINDS;
  const extensions = useChatExtensions();
  const adapter = useMemo(
    () => (extensions.saveFile ? { ...baseAdapter, saveFile: extensions.saveFile } : baseAdapter),
    [baseAdapter, extensions.saveFile],
  );

  const mentionSources = useMemo(
    () =>
      extensions.mentionSources?.length
        ? [...(ownMentionSources ?? []), ...extensions.mentionSources]
        : ownMentionSources,
    [ownMentionSources, extensions.mentionSources],
  );

  const [state, setState] = useState<Pick<ChatProviderValue, 'manifest' | 'error' | 'loading'>>({
    loading: true,
  });

  useEffect(() => {
    let controller: AbortController | undefined;

    const load = () => {
      controller?.abort();

      const current = new AbortController();

      controller = current;

      baseAdapter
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
  }, [baseAdapter]);

  const kindToolRenderers = useMemo(() => {
    const slugs = new Set(state.manifest?.agents.flatMap((agent) => agent.artifactTools ?? []));

    return [...slugs].map((kind) => ({ kind, render: ArtifactToolCard }));
  }, [state.manifest]);

  return (
    <ChatContext
      value={{
        adapter,
        ...state,
        artifactKinds: kinds,
        toolRenderers: [...toolRenderers, ...artifactToolRenderers, ...kindToolRenderers],
        dataRenderers,
        commands,
        mentionSources,
        composerFeatures,
        composerHistory,
        detail: detail ?? parent?.detail,
        faviconUrl: faviconUrl ?? parent?.faviconUrl,
        fileViewers: fileViewers ?? parent?.fileViewers,
        recordFromHref: recordFromHref ?? parent?.recordFromHref,
        recordPanel: recordPanel ?? parent?.recordPanel,
        recordPreview: recordPreview ?? parent?.recordPreview,
        sourceHref: sourceHref ?? parent?.sourceHref,
      }}
    >
      <ArtifactsProvider adapter={baseAdapter} kinds={kinds}>
        <ToolViewsProvider>{children}</ToolViewsProvider>
      </ArtifactsProvider>
    </ChatContext>
  );
}

export function useChatProvider(): ChatProviderValue | undefined {
  return use(ChatContext);
}
