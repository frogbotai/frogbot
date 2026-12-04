import type { ModelId, PieceAction } from 'frogbot';

/** Options for `deepResearchPlugin`. */
export type DeepResearchPluginOptions = {
  /** The piece action that searches the web, such as Brave Search's `searchWeb` or Exa's `search`. */
  search: PieceAction;
  /** The model that writes queries, learnings and the report. Defaults to `ai.defaultModel`. */
  model?: ModelId;
  /** Search queries per round. The next round uses half. @default 3 */
  breadth?: number;
  /** Rounds of follow-up searches. @default 3 */
  depth?: number;
  /** The folder reports are saved in when the person names none. @default 'Research' */
  folder?: string;
  /** The agents that get the tools, by slug. Defaults to every agent. */
  agents?: string[];
  /** The most runs one person can have queued or running at once. @default 2 */
  maxActiveRuns?: number;
  /** The most searches one run can make, whatever `breadth` and `depth` allow. @default 40 */
  maxSearches?: number;
  /** Minutes a run may research before it writes its report from what it has. @default 20 */
  timeoutMinutes?: number;
  /** Lets the page reader reach private addresses, passed to the HTTP piece. @default false */
  allowPrivateNetwork?: boolean;
};

/** A run's status, read by its chat card and by `deep_research_status`. */
export type DeepResearchStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
