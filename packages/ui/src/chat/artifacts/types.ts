import type { ComponentType } from 'react';

import type { ChatId } from '../adapter.js';

/** Who saved an artifact last. */
export type ArtifactAuthor = 'agent' | 'person';

/** An artifact as the server stores it. */
export type StoredArtifact = {
  id: ChatId;
  kind: string;
  title: string | null;
  content: unknown;
  revision: number;
  updatedBy: ArtifactAuthor;
};

/** What a save gets back: the saved artifact, or the newer one it would have overwritten. */
export type ArtifactSaveResult =
  | { saved: StoredArtifact }
  | { conflict: { currentRevision: number; updatedBy: ArtifactAuthor; latestContent: unknown } };

/** An item for the panel bar's ••• menu. */
export type ArtifactAction = { label: string; onSelect: () => void };

/** What the open artifact sends with the next message, shown as the composer chip. */
export type ArtifactPanelContext = { label?: string; selection?: string };

/**
 * What an artifact kind's component gets. `content` is the latest content: partial while the
 * agent streams a write (`streaming: true`, read-only), then the saved content. `setContent`
 * autosaves after a pause.
 */
export type ArtifactViewProps<TContent = unknown> = {
  artifact: Pick<StoredArtifact, 'id' | 'kind' | 'title' | 'revision' | 'updatedBy'>;
  content: TContent;
  setContent(content: TContent): void;
  streaming: boolean;
  setPanelContext: (context: ArtifactPanelContext | undefined) => void;
  /** Sets the kind's own items in the bar's ••• menu, such as a Source view or Download. */
  setActions: (actions: readonly ArtifactAction[]) => void;
};

/** An artifact kind's component, by the kind's slug: `{ slides: SlidesPanel }`. */
export type ArtifactKinds = Readonly<Record<string, ComponentType<ArtifactViewProps<never>>>>;
