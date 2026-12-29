import type { CollectionOverrides, FrogBotRequest, ModelId, PieceAction } from 'frogbot';

/**
 * Your own search: any async function called with the query that returns `[{ url, title, text }]`, `{ results: [...] }`
 * or Brave's `{ web: { results } }`. Results without an http(s) URL are skipped.
 */
export type DeepResearchSearch = (args: {
  input: { query: string; count: number; numResults: number };
  req: FrogBotRequest;
  overrideAccess: boolean;
}) => Promise<unknown>;

/** Options for `deepResearchPlugin`. */
export type DeepResearchPluginOptions = {
  /** Searches the web: Brave Search's `searchWeb`, Exa's `search`, or your own function. */
  search: PieceAction | DeepResearchSearch;
  /** The model that writes queries, learnings and the report. Defaults to `ai.defaultModel`. */
  model?: ModelId;
  /** The most tokens the report may use. Unset, the report's call sends no limit. */
  maxOutputTokens?: number;
  /** Search queries per round. The next round uses half. @default 3 */
  breadth?: number;
  /** Rounds of follow-up searches. @default 3 */
  depth?: number;
  /** The folder reports are saved in when the person names none. @default 'Research' */
  folder?: string;
  /** The most runs one person can have queued or running at once. @default 2 */
  maxActiveRuns?: number;
  /** The most searches one run can make, whatever `breadth` and `depth` allow. @default 40 */
  maxSearches?: number;
  /** Minutes a run may research before it writes its report from what it has. @default 20 */
  timeoutMinutes?: number;
  /** Lets the page reader reach private addresses, passed to the HTTP piece. @default false */
  allowPrivateNetwork?: boolean;
  /**
   * Changes to the hidden `deep-research-runs` collection. By default people read and delete their
   * own runs, and only the plugin creates and updates them.
   */
  overrides?: Omit<CollectionOverrides, 'slug'>;
};

/** A run's status, read by its chat card and by `read_research`. */
export type DeepResearchStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
