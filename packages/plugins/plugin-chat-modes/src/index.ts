import {
  type AgentHooks,
  type AIChatMode,
  definePlugin,
  type FrogBotConfig,
  type Plugin,
  type Tool,
} from 'frogbot';
import { z } from 'zod';

export type ChatModesPluginOptions = {
  /**
   * The tools that may run in plan mode, by slug: tools that only read, such as `search`. Plan mode
   * denies every other tool. Default: none.
   */
  planTools?: string[];
  /**
   * The agents the modes apply to, which also get `approve_plan`. Other agents ignore the mode.
   * Default: every agent in the config.
   */
  agents?: string[];
};

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-chat-modes': ChatModesPluginOptions;
  }
}

/** The tool an agent in plan mode calls to ask the person to approve its plan. */
export const APPROVE_PLAN = 'approve_plan';

/** What the model reads when plan mode blocks a tool. */
export const PLAN_DENIED =
  'Plan mode: this tool is off. Describe the change in your plan, then call approve_plan.';

/** What the model reads once the plan is approved and the chat is out of plan mode. */
export const PLAN_APPROVED =
  'The plan is approved and the chat is in build mode. Carry it out now.';

/** What the model reads when the person approved the plan but kept plan mode. */
export const STILL_PLANNING =
  'The person approved the plan but kept plan mode. Refine it, or wait for them to switch to build.';

/** What plan mode adds to each turn's model input. */
export const PLAN_CONTEXT = [
  'You are in plan mode. Read and research, but change nothing.',
  'Write a short, numbered plan, then call approve_plan with it.',
  'The person approves it to switch to build mode, or tells you what to change.',
].join(' ');

const modes: AIChatMode[] = [
  { value: 'plan', label: 'Plan', icon: 'map' },
  { value: 'build', label: 'Build', icon: 'wrench' },
  { value: 'auto', label: 'Auto', icon: 'bolt' },
];

const approvePlanInput = z.object({
  plan: z.string().min(1).describe('The plan, as a short numbered list.'),
});

const approvePlan: Tool<typeof approvePlanInput, string> = {
  slug: APPROVE_PLAN,
  label: 'Approve plan',
  description:
    'Ask the person to approve your plan. Call it once the plan is written, in plan mode only.',
  inputSchema: approvePlanInput,
  execute: (_input, ctx) => (ctx.mode === 'plan' ? STILL_PLANNING : PLAN_APPROVED),
};

function fail(message: string): never {
  throw new Error(`[plugin-chat-modes] ${message}`);
}

function modeHooks({
  planTools,
  agents,
}: {
  planTools: ReadonlySet<string>;
  agents: ReadonlySet<string>;
}): AgentHooks {
  return {
    beforeToolCall: [
      ({ agent, mode, tool }) => {
        if (!agents.has(agent.slug)) return undefined;

        if (tool.slug === APPROVE_PLAN) {
          return mode === 'plan'
            ? {
                decision: 'ask',
                reason: 'Approve the plan and start building?',
                switchMode: 'build',
              }
            : undefined;
        }

        if (mode === 'plan') {
          return planTools.has(tool.slug) ? undefined : { decision: 'deny', reason: PLAN_DENIED };
        }

        return mode === 'auto' ? { decision: 'allow' } : undefined;
      },
    ],
    beforeTurn: [
      ({ agent, mode }) =>
        mode === 'plan' && agents.has(agent.slug) ? { context: PLAN_CONTEXT } : undefined,
    ],
  };
}

function withModes(ai: FrogBotConfig['ai']): FrogBotConfig['ai'] {
  if (!ai) fail('needs `ai` configured: modes are for agent chats.');

  const listed = ai.chat?.modes ?? [];
  const taken = listed.find(({ value }) => modes.some((mode) => mode.value === value));

  if (taken) fail(`ai.chat.modes already has a '${taken.value}' mode.`);

  return { ...ai, chat: { ...ai.chat, modes: [...listed, ...modes] } };
}

const chatModes = definePlugin<ChatModesPluginOptions | undefined>({
  slug: 'plugin-chat-modes',
  plugin: ({ config, options = {} }) => {
    const agentSlugs = new Set(options.agents ?? (config.agents ?? []).map(({ slug }) => slug));

    for (const slug of agentSlugs) {
      if (!config.agents?.some((agent) => agent.slug === slug)) {
        fail(`agents names "${slug}", which isn't an agent.`);
      }
    }

    const hooks = modeHooks({ planTools: new Set(options.planTools ?? []), agents: agentSlugs });

    return {
      ...config,
      ai: withModes(config.ai),
      hooks: {
        ...config.hooks,
        beforeToolCall: [...(config.hooks?.beforeToolCall ?? []), ...hooks.beforeToolCall!],
        beforeTurn: [...(config.hooks?.beforeTurn ?? []), ...hooks.beforeTurn!],
      },
      agents: (config.agents ?? []).map((agent) => {
        if (!agentSlugs.has(agent.slug)) return agent;

        const own = agent.tools ?? [];

        if (own.some((tool) => 'slug' in tool && tool.slug === APPROVE_PLAN)) {
          fail(`agent "${agent.slug}" already has a tool named "${APPROVE_PLAN}".`);
        }

        return { ...agent, tools: [...own, approvePlan] };
      }),
    };
  },
});

/**
 * Plan, build and auto modes for the chat composer, built only on FrogBot's tool and turn hooks.
 * Plan denies every tool but `planTools` and asks the agent for a plan, which the person approves
 * through `approve_plan` to switch to build. Build leaves tools as they are. Auto allows every
 * tool that would ask, but never one marked `approval: 'required'`.
 */
export function chatModesPlugin(options?: ChatModesPluginOptions): Plugin {
  return chatModes(options);
}
