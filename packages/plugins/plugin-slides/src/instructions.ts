import type { SkillConfig, SkillResource } from 'frogbot';

import { SLIDE_ICON_NAMES } from './icons.js';
import { SLIDE_LIMITS } from './limits.js';

/**
 * Concise always-on instructions attached to `slidesArtifact.instructions`.
 * Distilled from Claude Desktop 19.39161.1 `SKILL.md` so agents build high-craft 16:9 / 4:3 decks
 * right out of the gate and know when to load the deeper `slides` skill references.
 */
export const SLIDES_ARTIFACT_INSTRUCTIONS = `Interactive presentation decks (1920x1080 16:9 canvas, or 1440x1080 when \`size: "4:3"\`).

Workflow:
- Create the deck with \`artifact_create\` (kind: \`"slides"\`, \`v: 5\`, shared \`css\`, Google Fonts \`faces\`, \`sections\`, and the opening 1–3 slides), then add or refine slides incrementally with \`slides_upsert\` (2–4 slides per call) instead of rewriting the whole deck.
- Use \`slides_edit\` for targeted text/CSS edits on one slide or \`deck.css\`, and \`slides_reorder\` to reorder, duplicate, skip, or delete slides.
- Before revising a deck the user may have edited, call \`artifact_read\` and preserve any human edits (\`data-locked\`, inline \`transform:translate(...)\`, custom \`data-*\` attributes, and existing slide \`id\`s).
- Load the \`slides\` skill (and its reference files: \`format.md\`, \`layout.md\`, \`craft.md\`, \`diagrams.md\`, \`motion.md\`) before building complex decks, diagrams, or animations.

Slide design rules:
- Each slide is ONE \`<section id="...">...</section>\` with \`padding:128px\` (1664x824 safe area). Never include \`<html>\`, \`<head>\`, \`<style>\`, or \`<script>\`.
- Shared tokens, typography, card styles, \`@keyframes\`, and \`.fragment\` rules go in \`css\` (\`deck.css\`). Style slides with classes on \`<section>\`, never \`#id\` rules.
- Presentation typography: smallest text is 24px (body 28–34px, headings 56–96px). One idea per slide; mix dark covers, light content, accent statement slides, KPI tiles, card rows, tables, quotes, and diagrams.
- Supported primitives: standard semantic HTML (\`h1\`–\`h3\`, \`p\`, \`ul\`/\`ol\`/\`li\`, \`div\` flex/grid, \`table\`, \`img\`, \`svg\` <=52KB without \`<text>\`, \`hr\`), \`<x-shape kind="rect|rounded|ellipse|diamond|arrow-right|arrow-left|arrow-up|arrow-down|line">\`, \`<x-icon name="...">\`, \`<x-connector x1 y1 x2 y2 route="straight|hv|vh|elbow" head="end|both|none">\`, and pinned \`<x-embed>\` (<=16KB).
- Speaker notes: plain text in a trailing \`<aside>\` (or \`notes\` field, max 4,000 chars).
- Transitions: set \`transition\` or \`data-transition="fade|push|magic"\` on \`<section>\`. Click reveals: use \`class="fragment"\` (optional \`data-fragment-index\`).`;

const FORMAT_REFERENCE = `# Slide HTML & CSS Format

- Canvas: 1920x1080 px (16:9) or 1440x1080 px (4:3, \`size: "4:3"\`). Standard margins: \`padding: 128px\` (1664x824 inside).
- Footer band: ONE pinned 24px row at \`bottom: 64px\`; when present, use \`padding: 128px 128px 160px\` so flow stops at y=920.
- Stacking: paint order is HTML source order (no \`z-index\`). Put full-bleed pinned backdrops first.
- Allowed tags: \`section\`, \`h1\`-\`h3\`, \`p\`, \`ul\`, \`ol\`, \`li\`, \`br\`, \`b\`, \`i\`, \`u\`, \`s\`, \`a\` (http/https only), \`span\`, \`div\`, \`img\`, \`table\`/\`thead\`/\`tbody\`/\`tr\`/\`th\`/\`td\`, \`svg\` (<=52 KB, no script/foreignObject/external URLs; use pinned \`<p>\` over SVGs for crisp labels), \`hr\`, \`<x-shape>\`, \`<x-icon>\`, \`<x-connector>\`, \`<x-embed>\` (<=16 KB, <=8/slide), trailing \`<aside>\` for speaker notes.
- ${SLIDE_ICON_NAMES.length} \`<x-icon name="...">\` icons: ${SLIDE_ICON_NAMES.join(', ')}.
- Caps: <=${SLIDE_LIMITS.maxElementsPerSlide} elements/slide (table cells count), <=${SLIDE_LIMITS.maxDivNesting} nested \`<div>\`s, <=${SLIDE_LIMITS.maxNotesLength}-char speaker notes, <=${SLIDE_LIMITS.maxFaces} font faces (\`https://fonts.googleapis.com/css2?...\`).
- Never use \`@import\`, \`expression()\`, \`javascript:\`, or \`<script>\` outside \`<x-embed>\`.`;

const LAYOUT_REFERENCE = `# Slide Layout Idioms

1. **Flow vs. Pinned**:
   - Flow children stack inside \`<section style="display:flex; flex-direction:column; gap:36px">\`.
   - Pin with \`position:absolute\` ONLY for full-bleed backdrops (listed first), footer bands (\`bottom:64px\`), corner badges, diagram callout labels over images/SVGs, and Magic Move elements.
2. **Heading Stability**:
   - Keep headings at the top margin (128px) across consecutive content slides so titles never jump vertically when paging.
   - Spread content below with \`justify-content:space-between\` or a \`<div style="flex:1"></div>\` spacer. Reserve \`justify-content:center\` for covers, section dividers, quotes, and closing slides.
3. **Cards & Grids**:
   - Card row: \`display:flex; gap:32px\` with \`flex:1\` cards.
   - KPI / feature matrix: \`display:grid; grid-template-columns:repeat(3, 1fr); gap:32px\` in row-major order so rows stay aligned across columns.
   - Bar charts: place bars in a fixed-height track with \`align-items:flex-end\` so every bar stands on one baseline.
4. **Width & Vertical Budget**:
   - Inside 128px margins you have 1664x824 px. Body prose should stay 800-1040px wide.
   - Estimate vertical height: 2-line 96px heading ≈ 210px, table row ≈ 2.1 * font-size. Never cram: split across two slides instead of shrinking text below 24px.`;

const CRAFT_REFERENCE = `# Presentation Design Craft

- **Outline first**: Share a concise slide-title outline before or as you build. Keep title grammar consistent across the deck (either topic titles or action titles). Avoid dramatic AI clichés ("It's not X, it's Y").
- **Palette discipline**: Pick one toned dark, one toned light (avoid pure #000/#fff), and 1-2 accents. Declare them as CSS variables in \`deck.css\` (\`--bg\`, \`--bg-dark\`, \`--surface\`, \`--ink\`, \`--ink-muted\`, \`--accent\`, \`--line\`, \`--font-display\`, \`--font-body\`) so the Theme editor can restyle the entire deck cleanly.
- **Contrast**: Maintain >=4.5:1 text contrast (>=3:1 for 44px+ display headings).
- **Type scale**: Use 4-5 consistent sizes (e.g., 24px eyebrow/footer, 30px body, 40px card heading, 64px slide title, 96px cover title). Pair one display face (e.g. Space Grotesk, Source Serif 4, Fraunces, Plus Jakarta Sans) with one crisp body face (e.g. Inter, DM Sans, Work Sans).
- **Visual variety**: Alternate dark covers/dividers, light content layouts, accent statement slides, KPI tiles, comparison tables, and structured diagrams.
- **Speaker notes**: When asked for notes, write natural spoken scripts in \`<aside>\` and make slides more visual (headlines, big figures, diagrams) rather than paragraphs.`;

const DIAGRAMS_REFERENCE = `# Diagrams, Connectors & Data Visuals

- **Flowcharts & architecture**: Use flex rows for linear 3-4 step chains with flow \`<x-connector style="width:72px; color:var(--accent)">\` between cards. For branching architectures, pin nodes inside a \`position:relative\` diagram frame and join them with coordinate \`<x-connector x1="..." y1="..." x2="..." y2="..." route="straight|hv|vh|elbow" head="end|both|none" style="color:...; border-width:3px">\`.
- **Charts & custom visuals**: Draw bars, sparklines, donut rings, or area curves with inline \`<svg viewBox="...">\` (<=52 KB). Never put \`<text>\` inside SVGs—pin real \`<p>\` labels over the SVG inside a \`position:relative\` wrapper so deck fonts load and PowerPoint export keeps labels editable.
- **Icons**: Pair \`<x-icon name="..." style="width:40px; height:40px; color:var(--accent)">\` inside KPI cards, process steps, or callout badges.`;

const MOTION_REFERENCE = `# Motion, Fragments & Transitions

- **Slide transitions**: Add \`data-transition="fade|push|magic"\` (and/or \`transition\`) on the slide being left. For \`magic\`, give matching pinned elements on consecutive slides the exact same \`id\` attribute.
- **Entrance motion**: Use CSS \`@keyframes\` and \`animation\` in \`deck.css\`, animating only \`opacity\`, \`transform\`, \`background-color\`, \`border-color\`, \`filter\`, or \`box-shadow\`. Make the plain rule the finished state (so editor, PDF, and PPTX look right) and put the starting state in \`from\` or \`@starting-style\`. Stage arrivals with \`animation-delay\` so the slide settles within ~1 second.
- **Click-paced reveals**: Add \`class="fragment"\` (optional \`data-fragment-index="1"\`) to elements that should reveal step-by-step in Present mode. Style hidden state on \`.fragment\` and revealed state on \`.fragment.visible\` / \`.fragment.current-fragment\`.`;

const REFERENCES: SkillResource[] = [
  {
    path: 'format.md',
    description:
      'Slide HTML/CSS format, canvas dimensions, allowed tags, custom elements, and limits',
    content: FORMAT_REFERENCE,
  },
  {
    path: 'layout.md',
    description:
      'Flow vs. pinned placement, flex/grid idioms, heading stability, and space budgeting',
    content: LAYOUT_REFERENCE,
  },
  {
    path: 'craft.md',
    description:
      'Presentation design craft: outlines, palettes, typography, contrast, and speaker notes',
    content: CRAFT_REFERENCE,
  },
  {
    path: 'diagrams.md',
    description: 'Diagrams, connectors, SVG charts with real text labels, and icons',
    content: DIAGRAMS_REFERENCE,
  },
  {
    path: 'motion.md',
    description:
      'Slide transitions (fade/push/magic), entrance keyframes, and reveal.js click fragments',
    content: MOTION_REFERENCE,
  },
];

/**
 * Full on-demand authoring skill (`SkillConfig`) modeled directly on Claude Desktop 19.39161.1's
 * Slides `SKILL.md` and `reference/*.md`.
 */
export const slidesSkill: SkillConfig = {
  slug: 'slides',
  description:
    'Presentation design and authoring guide for creating, styling, and revising 16:9 / 4:3 HTML/CSS slide decks.',
  instructions: `Load the reference file for what you are building:\n${REFERENCES.map(({ path, description }) => `- ${path}: ${description}`).join('\n')}`,
  resources: REFERENCES,
};
