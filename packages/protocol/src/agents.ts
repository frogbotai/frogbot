import type { ModelModality } from './ai.js';
import type { ChatDetail } from './chat.js';

/** The `code` an agent endpoint error carries, so a caller can branch on it instead of the message. */
export type AgentErrorCode =
  | 'agent.access-denied'
  | 'agent.access-error'
  | 'agent.not-found'
  | 'agent.model-not-allowed'
  | 'agent.no-model-available'
  | 'agent.reasoning-unavailable'
  | 'agent.primary-only'
  | 'agent.subagent-only'
  | 'auth.unauthenticated';

/** Who can start a chat with an agent: people (`primary`), only other agents (`subagent`), or both (`all`). */
export type AgentMode = 'primary' | 'subagent' | 'all';

export type AgentProfile = {
  name?: string;
  avatar?: string;
  description?: string;
  /** Prompts offered on the agent's page before the first message; a click puts one in the composer. */
  starters?: string[];
};

export type AgentReasoningOption = {
  key: string;
  label: string;
};

/** A line shown with one provider's models in the model picker, such as "Using ChatGPT plan". */
export type AgentModelNotice = {
  text: string;
  link?: { label: string; url: string };
};

/** One agent in the chat manifest. `TModel` narrows model ids to an app's generated union. */
export type AgentManifestEntry<TModel extends string = string> = {
  slug: string;
  label: string;
  source: 'config' | 'collection';
  /** Who can chat with the agent. A listed agent is `primary` or `all`. */
  mode?: AgentMode;
  /** Set on an agent kept out of pickers and @mentions. It is listed so its existing chats still open. */
  hidden?: true;
  defaultModel: TModel;
  models: TModel[];
  names?: Partial<Record<TModel, string>>;
  reasoning?: Partial<Record<TModel, AgentReasoningOption[]>>;
  inputs?: Partial<Record<TModel, ModelModality[]>>;
  /** Notices by provider, the part of a model ID before `/`, for the user's linked accounts. */
  notices?: Partial<Record<string, AgentModelNotice>>;
  /** Set when a tool of the agent, or an MCP `tools` entry, may ask for approval. */
  approval?: true;
  /** The names people see for the agent's tools that set a `label`, by tool slug. */
  toolLabels?: Record<string, string>;
  /** The built-in icon names of the agent's piece tools, from the piece's `icon`, by tool slug. */
  toolIcons?: Record<string, string>;
  /** The agent's default detail level, from its `chat.detail`. */
  detail?: ChatDetail;
  /** The slugs of the agent's tools whose card stays out of folded lines (`ownRow`). */
  ownRowTools?: string[];
  /** The agent's tools that change an artifact (`artifact: true`), drawn with the artifact card. */
  artifactTools?: string[];
  /**
   * The exact names of the agent's tools whose waiting card shows in the composer's place
   * (`position: 'composer'`). An MCP server's tools are listed from its catalog.
   */
  composerTools?: string[];
};
