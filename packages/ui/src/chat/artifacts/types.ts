import type { ComponentType } from 'react';

import type { IconName } from '../../icons/registry.js';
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

/** Where the person's edits stand, for a status such as `Saved`. */
export type ArtifactSaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';

/** What an action acts on: the artifact's content and title when the person picks it. */
export type ArtifactActionContext<TContent = unknown> = {
  content: TContent | undefined;
  title: string | null;
};

/** An item for the panel bar: in the ••• menu, or a button of its own when `primary`. */
export type ArtifactAction<TContent = unknown> = {
  label: string;
  onSelect: (context: ArtifactActionContext<TContent>) => void | Promise<void>;
  /** Shown on a `primary` action's button, which then shows `label` as its name. */
  icon?: IconName;
  /** Shown as a button in the bar instead of in the ••• menu, such as Copy. */
  primary?: boolean;
  disabled?: boolean;
};

/** What the open artifact sends with the next message, shown as the composer chip. */
export type ArtifactPanelContext = { label?: string; selection?: string };

/** Every field optional, at any depth: what a streaming write has sent so far. */
export type ArtifactPartial<T> = T extends readonly (infer Item)[]
  ? readonly ArtifactPartial<Item>[]
  : T extends object
    ? { [Key in keyof T]?: ArtifactPartial<T[Key]> }
    : T;

/** The view props that don't depend on whether the agent is streaming. */
export type ArtifactViewBase<TContent> = {
  /** When true the host permits viewing, but the editor must not offer mutations. */
  readOnly?: boolean;
  artifact: Pick<StoredArtifact, 'id' | 'kind' | 'title' | 'revision' | 'updatedBy'>;
  setContent(content: TContent): void;
  /** Where the person's edits stand: `unsaved`, `saving`, `saved`, `error` (retrying) or `idle`. */
  status: ArtifactSaveStatus;
  setPanelContext: (context: ArtifactPanelContext | undefined) => void;
  /** Sets the kind's own actions, such as a Source view or Download. Set them once: each gets the content when picked. */
  setActions: (actions: readonly ArtifactAction<TContent>[]) => void;
  /** Sends a message to the agent as the person, such as "Ask agent to fix"; unset while the agent is busy. */
  askAgent?: (text: string) => void;
  /** Moves focus to the chat's message box, so the person can ask about what they selected; unset in a read-only chat. */
  focusComposer?: () => void;
};

/**
 * What an artifact kind's component gets. While the agent streams a write, `streaming` is true and
 * `content` is its partial input, read-only, with any field missing. Otherwise `content` is the
 * latest content and `setContent` autosaves after a pause.
 */
export type ArtifactViewProps<TContent = unknown> =
  | (ArtifactViewBase<TContent> & {
      streaming: true;
      content: ArtifactPartial<TContent> | undefined;
    })
  | (ArtifactViewBase<TContent> & { streaming: false; content: TContent });

/** An artifact kind's component, by the kind's slug: `{ slides: SlidesPanel }`. */
export type ArtifactKinds = Readonly<Record<string, ComponentType<ArtifactViewProps<never>>>>;
