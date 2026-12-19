/**
 * A part `Chat` sends with every message, out of sight: the composer shows no chip for it.
 * `data.label` names it for the agent. The side panel's own part is `data-panel-context`.
 */
export type ChatContextPart = {
  type: `data-${string}`;
  data: { label: string } & Record<string, unknown>;
};
