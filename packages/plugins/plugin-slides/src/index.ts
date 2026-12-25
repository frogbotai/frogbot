import {
  type AgentConfig,
  type ArtifactKind,
  definePlugin,
  type FrogBotConfig,
  type Plugin,
} from 'frogbot';

import { SLIDES_ARTIFACT_INSTRUCTIONS, slidesSkill } from './instructions.js';
import { createStarterDeck } from './layouts.js';
import { deckToModel, slidesContentSchema, type SlidesDeck } from './schema.js';
import { createSlidesTools } from './tools.js';

export { slidesSkill } from './instructions.js';
export type { SlideRecord, SlidesDeck } from './schema.js';

export type SlidesPluginOptions = {
  /**
   * Agent slugs that should receive the `slides` artifact kind and authoring skill.
   * When omitted, every primary/all non-hidden agent in `config.agents` receives them.
   * Pass `false` to register nothing automatically and attach `slidesArtifact` manually per agent.
   */
  agents?: readonly string[] | false;
  /**
   * Whether to also attach `slidesSkill` (the on-demand design craft, layout, diagram, and motion
   * reference skill) to enabled agents.
   * @default true
   */
  skill?: boolean;
};

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-slides': SlidesPluginOptions;
  }
}

/**
 * The `slides` artifact kind: interactive 16:9 / 4:3 HTML+CSS presentation decks that agents
 * create and edit incrementally (`slides_upsert`, `slides_edit`, `slides_reorder`) and people
 * view, edit visually, theme, present, and export in the chat side panel.
 */
export const slidesArtifact: Omit<ArtifactKind<typeof slidesContentSchema>, 'defaultContent'> & {
  defaultContent: () => SlidesDeck;
} = {
  slug: 'slides',
  label: 'Slides',
  icon: 'tile',
  component: '@frogbotai/plugin-slides/client#SlidesArtifact',
  content: slidesContentSchema,
  defaultContent: () => createStarterDeck(),
  instructions: SLIDES_ARTIFACT_INSTRUCTIONS,
  toModel: deckToModel,
  tools: [],
};

slidesArtifact.tools = createSlidesTools(() => slidesArtifact);

function shouldAttachToAgent(agent: AgentConfig, option: SlidesPluginOptions['agents']): boolean {
  if (option === false) return false;

  if (Array.isArray(option)) {
    return option.includes(agent.slug);
  }

  return agent.mode !== 'subagent' && agent.hidden !== true;
}

function attachSlidesToAgent(agent: AgentConfig, includeSkill: boolean): AgentConfig {
  const existingArtifacts = agent.artifacts ?? [];
  const hasSlidesArtifact = existingArtifacts.some((kind) => kind.slug === slidesArtifact.slug);
  const nextArtifacts = hasSlidesArtifact
    ? existingArtifacts
    : [...existingArtifacts, slidesArtifact];

  if (!includeSkill) {
    return { ...agent, artifacts: nextArtifacts };
  }

  const existingSkills = agent.skills ?? [];
  const hasSlidesSkill = existingSkills.some((skill) => skill.slug === slidesSkill.slug);
  const nextSkills = hasSlidesSkill ? existingSkills : [...existingSkills, slidesSkill];

  return {
    ...agent,
    artifacts: nextArtifacts,
    skills: nextSkills,
  };
}

const plugin = definePlugin<SlidesPluginOptions | undefined>({
  slug: 'plugin-slides',
  plugin: ({ config, options = {} }): FrogBotConfig => {
    const includeSkill = options.skill !== false;
    const agents = config.agents?.map((agent) =>
      shouldAttachToAgent(agent, options.agents) ? attachSlidesToAgent(agent, includeSkill) : agent,
    );

    return {
      ...config,
      ...(agents ? { agents } : {}),
    };
  },
});

/**
 * Interactive slide decks for FrogBot agents: attaches the `slides` artifact kind, incremental
 * editing tools (`slides_upsert`, `slides_edit`, `slides_reorder`), and the `slides` design-craft
 * skill to your chat agents, and renders a full visual editor, Theme tab, Presenter mode, and
 * PPTX/PDF/HTML/PNG exporter in the side panel.
 */
export function slidesPlugin(options?: SlidesPluginOptions): Plugin {
  return plugin(options);
}
