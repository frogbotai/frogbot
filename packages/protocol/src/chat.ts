import type { AgentManifestEntry, AgentProfile } from './agents.js';

/**
 * How much of a turn's work the chat shows: `verbose` every tool call and thinking block,
 * `normal` each run of them folded into one line, `focus` only the answer.
 */
export type ChatDetail = 'verbose' | 'normal' | 'focus';

export type TurnState = 'idle' | 'running' | 'awaiting';

export type TurnErrorCode =
  | 'turn.already-settled'
  | 'turn.call-not-found'
  | 'turn.channel-chat'
  | 'turn.compaction-failed'
  | 'turn.forbidden'
  | 'turn.invalid-output'
  | 'turn.not-awaiting'
  | 'turn.not-found'
  | 'turn.not-queued'
  | 'turn.nothing-to-compact'
  | 'turn.pending-calls'
  | 'turn.selection-unavailable'
  | 'turn.in-progress'
  | 'turn.write-conflict';

/** One mode an app offers in the chat's composer, such as `plan` or `auto`. FrogBot never reads it. */
export type ChatMode = {
  /** What a message stores and hooks and tools read as `mode`. */
  value: string;
  label: string;
  /** An icon name from the admin icon set. */
  icon?: string;
};

/** What the chat UI loads from a backend before it renders: its agents and features. */
export type ChatManifest<TModel extends string = string> = {
  defaultAgent: string;
  agents: (AgentManifestEntry<TModel> & { profile?: AgentProfile })[];
  transcribe: boolean;
  /** `false` hides the agent, model and reasoning pickers and opens `defaultAgent` with its default model. */
  pickers?: false;
  /** Read aloud is available: the adapter's `speak` may be called. */
  speak?: boolean;
  /** The person's detail level, saved on their account page; it wins over every default set in code. */
  detail?: ChatDetail;
  /** The app has a file store: the adapter's `saveFile` may be called. */
  files?: boolean;
};

/**
 * The `data-panel-context` part a chat message carries for what the side panel showed when it was
 * sent: a pointer the model can read through its tools, never the content itself.
 */
export type PanelContextPartData = {
  /** What it is, for example `file` or `record`. */
  kind: string;
  /** Its id within its kind; a record's is `<collection>/<id>`. */
  id: string;
  label: string;
  /** Text the person selected in it, if any. */
  selection?: string;
};

/**
 * What the person's browser answers an `open_record` call with: `shown` when the panel shows the
 * record; `held` when unsaved edits kept the record it shows now, named by `showing`; `unavailable`
 * when there's no record panel (`no-panel`), the call wasn't made while the person watched
 * (`not-live`), or the panel couldn't load the record (`unreadable`).
 */
export type OpenRecordOutput = {
  status: 'shown' | 'held' | 'unavailable';
  collection: string;
  id: number | string;
  reason?: 'unsaved-changes' | 'not-live' | 'no-panel' | 'unreadable';
  /** The record the panel kept showing, when the call was held. */
  showing?: string;
};
