export type ChatPicks = {
  agent: string;
  model: string;
  reasoning?: Record<string, string>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readChatPicks(value: unknown) {
  const picks = isRecord(value) ? value : {};

  const reasoning = isRecord(picks.reasoning)
    ? Object.entries(picks.reasoning).filter(
        (level): level is [string, string] => typeof level[1] === 'string',
      )
    : [];

  return {
    agent: typeof picks.agent === 'string' ? picks.agent : undefined,
    model: typeof picks.model === 'string' ? picks.model : undefined,
    reasoning: Object.fromEntries(reasoning),
  };
}

export function rememberReasoning(
  levels: Record<string, string>,
  model: string,
  key: string | undefined,
): Record<string, string> {
  const { [model]: _previous, ...rest } = levels;

  return key === undefined ? rest : { ...rest, [model]: key };
}
