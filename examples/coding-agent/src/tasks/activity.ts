import type { ToolCtx } from 'frogbot';

const text = (value: unknown) =>
  typeof value === 'string' ? value.split('\n')[0] : undefined;

function describe(slug: string, input: unknown): string {
  const { command, path, pattern } = (input ?? {}) as Record<string, unknown>;

  return `${slug} ${text(command) ?? text(path) ?? text(pattern) ?? ''}`
    .trim()
    .slice(0, 80);
}

async function report(
  activity: string,
  { agent, req }: ToolCtx,
): Promise<void> {
  if (agent.chatId === undefined) return;

  await req.frogbot.update({
    collection: 'tasks',
    where: { chat: { equals: String(agent.chatId) } },
    data: { activity },
    overrideAccess: true,
  });
}

/** Wraps a tool so its task's card says what the agent is doing right now. */
export function reportActivity<
  T extends { slug: string; execute: (input: never, ctx: ToolCtx) => unknown },
>(tool: T): T {
  const execute = async (input: never, ctx: ToolCtx) => {
    await report(describe(tool.slug, input), ctx);

    return tool.execute(input, ctx);
  };

  return { ...tool, execute };
}
