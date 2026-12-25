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

export { scopeDeckCss } from './css-scope.js';
export {
  deleteElementAtPath,
  duplicateElementAtPath,
  type ElementPath,
  elementPathFrom,
  insertElementIntoSlide,
  type InsertElementSpec,
  isElementLocked,
  mutateTableElement,
  patchElementAttributes,
  patchElementInnerHtml,
  patchElementStyles,
  patchSlideTransition,
  reorderElementZOrder,
  resolveElementByPath,
  toggleElementLock,
  type ZOrderDirection,
} from './html-patch.js';
export {
  hydrateSlideCustomElements,
  hydrateSlideHtmlString,
  renderConnectorSvg,
  renderShapeSvg,
} from './hydrate.js';
export {
  resolveSlideIconName,
  SLIDE_ICON_NAMES,
  type SlideIconName,
  slideIconSvgMarkup,
} from './icons.js';
export { SLIDES_ARTIFACT_INSTRUCTIONS, slidesSkill } from './instructions.js';
export {
  createSlideFromLayout,
  createStarterDeck,
  DEFAULT_DECK_CSS,
  DEFAULT_DECK_FACES,
  getSlideLayout,
  SLIDE_LAYOUTS,
  type SlideLayoutDefinition,
  type SlideLayoutId,
} from './layouts.js';
export { SLIDE_LIMITS } from './limits.js';
export {
  ALLOWED_HTML_TAGS,
  ALLOWED_SHAPE_KINDS,
  isSafeHref,
  isSafeImageSrc,
  type SanitizedSlideResult,
  sanitizeSlideHtml,
  type SlideDiagnostic,
  type SlideShapeKind,
} from './sanitizer.js';
export {
  deckToModel,
  extractSlideTitle,
  extractSpeakerNotes,
  FONT_FAMILY_PATTERN,
  GOOGLE_FONTS_PREFIX,
  isSlideSkipped,
  normalizeDeck,
  resolveSlideTransition,
  SLIDE_DIMENSIONS,
  SLIDE_ID_PATTERN,
  slideDimensions,
  type SlideFace,
  slideFaceSchema,
  type SlideRecord,
  slideRecordSchema,
  slidesContentSchema,
  type SlidesDeck,
  type SlideSection,
  slideSectionSchema,
  type SlideSize,
  slideSizeSchema,
  type SlideTransition,
  slideTransitionSchema,
  slugifySlideId,
  uniqueSlideId,
  withSpeakerNotes,
} from './schema.js';
export {
  applyThemeLook,
  contrastRatio,
  CURATED_GOOGLE_FONTS,
  type DeckColorUsage,
  extractDeckColors,
  normalizeHex,
  parseCssColorToHex,
  parseHexColor,
  replaceDeckColor,
  replaceDeckFont,
  type RgbColor,
  SLIDE_THEMES,
  type SlideThemeLook,
  suggestReadableShade,
} from './themes.js';

export const SLIDES_ARTIFACT_COMPONENT = '@frogbotai/plugin-slides/client#SlidesArtifact';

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
  component: SLIDES_ARTIFACT_COMPONENT,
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
