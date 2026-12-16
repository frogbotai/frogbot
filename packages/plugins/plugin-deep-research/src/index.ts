import { definePlugin, type FrogBotConfig, type Plugin } from 'frogbot';
import { question } from 'frogbot/tools';

import { researchTask } from './job.js';
import { runsCollection } from './runs.js';
import { CARD, deepResearchStatusTool, deepResearchTool } from './tools.js';
import type { DeepResearchPluginOptions } from './types.js';

export { type SearchResult, searchResults } from './search.js';
export type { DeepResearchStarted } from './tools.js';
export type { DeepResearchPluginOptions, DeepResearchSearch, DeepResearchStatus } from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-deep-research': DeepResearchPluginOptions;
  }
}

const FOLDER_FIELD = '_h_folders';

function fail(message: string): never {
  throw new Error(`[plugin-deep-research] ${message}`);
}

function userSlug(config: FrogBotConfig): string {
  const auth = config.collections.filter((collection) => Boolean(collection.auth));
  if (auth.length === 1) return auth[0].slug;
  if (config.admin?.user && auth.some((collection) => collection.slug === config.admin?.user)) {
    return config.admin.user;
  }

  return fail(
    auth.length === 0
      ? 'needs an auth collection.'
      : 'set admin.user when several auth collections exist.',
  );
}

function whole(name: string, value: number | undefined, fallback: number, max: number): number {
  const resolved = value ?? fallback;
  if (!Number.isInteger(resolved) || resolved < 1 || resolved > max) {
    fail(`${name} must be a whole number from 1 to ${max}.`);
  }

  return resolved;
}

function atLeastOne(name: string, value: number | undefined): number | undefined {
  if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
    fail(`${name} must be a whole number of at least 1.`);
  }

  return value;
}

const deepResearch = definePlugin<DeepResearchPluginOptions>({
  slug: 'plugin-deep-research',
  plugin: ({ config, options }) => {
    if (typeof options.search !== 'function') {
      fail('pass a search piece action, such as createBraveSearch(...).searchWeb, as `search`.');
    }

    const files = config.collections.find((collection) => collection.file === true)?.slug;
    if (!files) {
      fail(
        'needs a files collection for Save to Files and for runs started outside a chat; mark an upload collection with `file: true`.',
      );
    }

    const model = options.model ?? config.ai?.defaultModel;
    if (!model) {
      fail('set `model`, or `ai.defaultModel`, for the model that researches and writes.');
    }

    const folders = config.collections.find((collection) => collection.folders)?.slug ?? 'folders';
    const folder = options.folder?.trim() || 'Research';
    const agentSlugs = new Set(options.agents ?? (config.agents ?? []).map((agent) => agent.slug));

    for (const slug of agentSlugs) {
      if (!config.agents?.some((agent) => agent.slug === slug)) {
        fail(`agents names "${slug}", which isn't an agent.`);
      }
    }

    const users = userSlug(config);
    const store = { files, folders, folderField: FOLDER_FIELD };
    const maxActiveRuns = whole('maxActiveRuns', options.maxActiveRuns, 2, 100);
    const tools = [
      deepResearchTool({ defaultFolder: folder, maxActiveRuns, users }),
      deepResearchStatusTool,
    ];

    for (const agent of config.agents ?? []) {
      if (!agentSlugs.has(agent.slug)) continue;
      const taken = (agent.tools ?? []).find(
        (tool) => 'slug' in tool && tools.some((own) => own.slug === tool.slug),
      );

      if (taken && 'slug' in taken) {
        fail(`agent "${agent.slug}" already has a tool named "${taken.slug}".`);
      }
    }

    return {
      ...config,
      admin: withToolComponents(config.admin),
      collections: [...config.collections, runsCollection({ folder, maxActiveRuns, store, users })],
      agents: (config.agents ?? []).map((agent) => {
        if (!agentSlugs.has(agent.slug)) return agent;
        const own = agent.tools ?? [];
        const has = (slug: string) => own.some((tool) => 'slug' in tool && tool.slug === slug);

        return { ...agent, tools: [...own, ...tools, ...(has('question') ? [] : [question])] };
      }),
      jobs: {
        ...config.jobs,
        tasks: [
          ...(config.jobs?.tasks ?? []),
          researchTask({
            allowPrivateNetwork: options.allowPrivateNetwork ?? false,
            breadth: whole('breadth', options.breadth, 3, 10),
            depth: whole('depth', options.depth, 3, 10),
            folder,
            maxOutputTokens: atLeastOne('maxOutputTokens', options.maxOutputTokens),
            maxSearches: whole('maxSearches', options.maxSearches, 40, 500),
            model,
            search: options.search,
            store,
            timeoutMinutes: whole('timeoutMinutes', options.timeoutMinutes, 20, 240),
            users,
          }),
        ],
      },
    };
  },
});

type Admin = NonNullable<FrogBotConfig['admin']> & {
  dependencies?: Record<string, { path: string; type: 'component' }>;
};

function withToolComponents(admin: FrogBotConfig['admin']): Admin {
  const current: Admin | undefined = admin;
  const paths = [CARD, question.component].filter((path): path is string => Boolean(path));

  return {
    ...current,
    dependencies: {
      ...current?.dependencies,
      ...Object.fromEntries(paths.map((path) => [path, { path, type: 'component' as const }])),
    },
  };
}

/**
 * Deep research for agents. Adds `deep_research`, which researches a question on the web in a background job and writes
 * a cited markdown report, kept as a file of the chat it started from, and `deep_research_status`, which reads a run and
 * its report.
 */
export function deepResearchPlugin(options: DeepResearchPluginOptions): Plugin {
  return deepResearch(options);
}
