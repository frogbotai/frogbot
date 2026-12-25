import type { z } from 'zod';

import type { FrogBotComponent } from '../admin/types.js';
import type { AnyTool } from '../tools/types.js';
import type { FrogBotRequest } from '../types/request.js';

/** Who saved an artifact last. */
export type ArtifactAuthor = 'agent' | 'person';

/** What an edit does in a mode: change the content, become a suggestion, or lock the person's editor only. */
export type ArtifactEdits = 'direct' | 'suggest' | 'none';

/** A way of working on an artifact, such as Editing or Suggesting. The person picks one in the panel. */
export type ArtifactMode = {
  /** Unique within the kind. Saved as the person's choice and sent with each chat message. */
  slug: string;
  /** The name people see, such as `Suggesting`. */
  label: string;
  /** One line under the label in the mode menu. */
  description?: string;
  /** An icon name from `@frogbotai/ui`'s icon set. */
  icon?: string;
  /**
   * What an edit does: `'direct'` (the default) saves it, `'suggest'` saves the agent's and the
   * person's edits as suggestions to accept or reject, and `'none'` locks the person's editor while
   * the agent still writes directly. `'suggest'` needs a text kind.
   */
  edits?: ArtifactEdits;
};

/** Where a suggestion applies: the text it replaces, with a little of the text around it. */
export type ArtifactSuggestionAnchor = {
  quote: string;
  before: string;
  after: string;
  /** Set by the server when an edit loses the original target, even if its words occur elsewhere. */
  orphaned?: true;
};

/** A proposed change to a text artifact, waiting for a person to accept or reject it. */
export type ArtifactSuggestion = {
  id: string;
  /** Set by the server from who saved it, never from the request body. */
  author: ArtifactAuthor;
  createdAt: string;
  anchor: ArtifactSuggestionAnchor;
  /** The text to put in place of `anchor.quote`. Empty deletes it; an empty quote inserts. */
  change: string;
};

/** Builds a kind's instructions once per run from that run's request. */
export type ArtifactKindInstructions = ({
  req,
}: {
  req: FrogBotRequest;
}) => string | Promise<string>;

/**
 * A kind of artifact the agent and the person edit together in the chat's side panel, such as a
 * markdown document or a slide deck. List kinds in an agent's `artifacts`, as you list `tools`.
 */
export type ArtifactKind<TContent extends z.ZodType = z.ZodType> = {
  /** Unique across the app, URL-safe. The agent names it in `artifact_create`. */
  slug: string;
  /** The name people see, such as `Document`. */
  label: string;
  /** An icon name from `@frogbotai/ui`'s icon set. */
  icon?: string;
  /**
   * A client component path that shows and edits the content. It gets `{ artifact, content,
   * setContent, streaming, setPanelContext, setActions }`.
   */
  component: FrogBotComponent;
  /** The shape of `content`; every write is checked against it. A `z.string()` kind also gets `artifact_edit`. */
  content: TContent;
  /** Starter content when someone creates an empty artifact of this kind outside chat (e.g. from Drive). */
  defaultContent?: () => z.input<TContent>;
  /** Tells the agent when and how to use this kind. Fixed text, or a function called once per run. */
  instructions: string | ArtifactKindInstructions;
  /** What `artifact_read` returns to the model. Defaults to the content itself. */
  toModel?: (content: z.output<TContent>) => string;
  /**
   * The modes the panel's mode menu offers, such as Editing, Suggesting and Viewing. The first is
   * the default. Without `modes` there is no menu and every edit saves directly.
   */
  modes?: readonly ArtifactMode[];
  /** More tools the agent gets while it has this kind. */
  tools?: readonly AnyTool[];
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a type-erased container, like AnyTool
export type AnyArtifactKind = ArtifactKind<any>;

/** What a stale `artifact_write` or `artifact_edit` returns: the person saved since the agent read it. */
export type ArtifactConflict = {
  code: 'version_conflict';
  currentRevision: number;
  updatedBy: ArtifactAuthor;
  latestContent: unknown;
};

/** An artifact as stored in the chat's artifacts collection. */
export type ArtifactDocument = {
  id: number | string;
  kind: string;
  title?: string | null;
  content: unknown;
  chat?: number | string | { id: number | string } | null;
  revision: number;
  updatedBy: ArtifactAuthor;
  /** Open suggestions on a text artifact; `content` never has them applied. */
  suggestions?: ArtifactSuggestion[] | null;
};
