import type { SlideFace, SlideRecord, SlidesDeck } from './schema.js';
import { uniqueSlideId } from './schema.js';

export type SlideLayoutId =
  | 'title'
  | 'section'
  | 'title-body'
  | 'bullets'
  | 'two-columns'
  | 'table'
  | 'quote'
  | 'image-caption'
  | 'closing'
  | 'blank';

export type SlideLayoutDefinition = {
  id: SlideLayoutId;
  label: string;
  description: string;
  createHtml: (id: string) => string;
};

/** Default Google Fonts faces matching Claude Slides (`SKILL.md:117`). */
export const DEFAULT_DECK_FACES: Record<string, SlideFace> = {
  'space-grotesk': {
    family: 'Space Grotesk',
    href: 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&display=swap',
  },
  inter: {
    family: 'Inter',
    href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
  },
};

/** Shared default deck stylesheet using CSS custom properties so Themes update deck-wide cleanly. */
export const DEFAULT_DECK_CSS = `:root {
  --bg: #f8f7f4;
  --bg-dark: #141821;
  --surface: #ffffff;
  --ink: #141821;
  --ink-muted: #525b6c;
  --ink-on-dark: #f8f7f4;
  --ink-on-dark-muted: #b4bcc9;
  --accent: #2563eb;
  --accent-soft: #dbeafe;
  --line: #e2e5ec;
  --font-display: 'Space Grotesk', system-ui, sans-serif;
  --font-body: 'Inter', system-ui, sans-serif;
}

section {
  box-sizing: border-box;
  font-family: var(--font-body);
  color: var(--ink);
  background: var(--bg);
  padding: 128px;
  display: flex;
  flex-direction: column;
  gap: 36px;
}

section.slide-dark {
  background: var(--bg-dark);
  color: var(--ink-on-dark);
}

section.slide-accent {
  background: var(--accent);
  color: #ffffff;
}

h1, h2, h3 {
  font-family: var(--font-display);
  margin: 0;
  font-weight: 600;
  letter-spacing: -0.02em;
}

h1 { font-size: 96px; line-height: 1.05; }
h2 { font-size: 64px; line-height: 1.1; }
h3 { font-size: 40px; line-height: 1.2; }
p { font-size: 32px; line-height: 1.45; margin: 0; }

.eyebrow {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--accent);
}

.slide-dark .eyebrow { color: var(--accent-soft); }

.lead {
  font-size: 36px;
  line-height: 1.4;
  color: var(--ink-muted);
  max-width: 1120px;
}

.slide-dark .lead { color: var(--ink-on-dark-muted); }

.cards {
  display: flex;
  gap: 32px;
  flex: 1;
}

.card {
  flex: 1;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 20px;
  padding: 40px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.bullets {
  margin: 0;
  padding-left: 44px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  font-size: 34px;
  line-height: 1.45;
  max-width: 1200px;
}

.quote-mark {
  font-family: var(--font-display);
  font-size: 64px;
  line-height: 1.2;
  font-weight: 500;
  max-width: 1360px;
}

.attribution {
  font-size: 28px;
  color: var(--ink-muted);
}

.slide-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 28px;
  background: var(--surface);
  border-radius: 16px;
  overflow: hidden;
}

.slide-table th {
  text-align: left;
  padding: 22px 28px;
  background: var(--bg-dark);
  color: var(--ink-on-dark);
  font-weight: 600;
}

.slide-table td {
  padding: 20px 28px;
  border-top: 1px solid var(--line);
}

.caption {
  font-size: 26px;
  color: var(--ink-muted);
}

.footer {
  position: absolute;
  left: 128px;
  bottom: 64px;
  font-size: 24px;
  color: var(--ink-muted);
}
`;

/**
 * All 10 starter layouts matching Claude Desktop 19.39161.1 Slides (`editor.js:96:26914`,
 * `app.js:831:73985`).
 */
export const SLIDE_LAYOUTS: readonly SlideLayoutDefinition[] = [
  {
    id: 'title',
    label: 'Title',
    description: 'Dark cover slide with title and subtitle',
    createHtml: (id) =>
      `<section id="${id}" class="slide-dark" style="justify-content:center; gap:28px">
  <p class="eyebrow">PRESENTATION</p>
  <h1 style="max-width:1360px">Presentation title</h1>
  <p class="lead">A one-line subtitle for the presentation.</p>
</section>`,
  },
  {
    id: 'section',
    label: 'Section',
    description: 'Section divider with eyebrow and title',
    createHtml: (id) =>
      `<section id="${id}" class="slide-dark" style="justify-content:center; gap:24px">
  <p class="eyebrow">SECTION 01</p>
  <h1>Section title</h1>
</section>`,
  },
  {
    id: 'title-body',
    label: 'Title + body',
    description: 'Heading with focused body copy',
    createHtml: (id) =>
      `<section id="${id}">
  <h2>Slide heading</h2>
  <p class="lead" style="max-width:1040px">Body copy goes here. Double-click any text to edit it in place.</p>
</section>`,
  },
  {
    id: 'bullets',
    label: 'Bullets',
    description: 'Heading with key bullet points',
    createHtml: (id) =>
      `<section id="${id}">
  <h2>Key points</h2>
  <ul class="bullets">
    <li>First point — clear, concise, and concrete.</li>
    <li>Second point — focus on one takeaway per line.</li>
    <li>Third point — put extra detail in speaker notes.</li>
  </ul>
</section>`,
  },
  {
    id: 'two-columns',
    label: 'Two columns',
    description: 'Side-by-side comparison cards',
    createHtml: (id) =>
      `<section id="${id}">
  <h2>Compare</h2>
  <div class="cards">
    <div class="card">
      <h3>Left column</h3>
      <p>Left column copy.</p>
    </div>
    <div class="card">
      <h3>Right column</h3>
      <p>Right column copy.</p>
    </div>
  </div>
</section>`,
  },
  {
    id: 'table',
    label: 'Table',
    description: 'Structured comparison table',
    createHtml: (id) =>
      `<section id="${id}">
  <h2>Overview</h2>
  <table class="slide-table">
    <thead>
      <tr>
        <th style="width:34%">Metric</th>
        <th style="width:33%">Current</th>
        <th style="width:33%">Target</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Adoption</td>
        <td>42%</td>
        <td>75%</td>
      </tr>
      <tr>
        <td>Cycle time</td>
        <td>6 days</td>
        <td>2 days</td>
      </tr>
      <tr>
        <td>Retention</td>
        <td>88%</td>
        <td>94%</td>
      </tr>
    </tbody>
  </table>
</section>`,
  },
  {
    id: 'quote',
    label: 'Quote',
    description: 'Centered pull quote with attribution',
    createHtml: (id) =>
      `<section id="${id}" style="justify-content:center; gap:32px">
  <p class="quote-mark">&ldquo;A memorable line worth a whole slide.&rdquo;</p>
  <p class="attribution">&mdash; Attribution</p>
</section>`,
  },
  {
    id: 'image-caption',
    label: 'Image + caption',
    description: 'Visual showcase frame with caption',
    createHtml: (id) =>
      `<section id="${id}" style="gap:28px">
  <h2>Visual highlight</h2>
  <div style="flex:1; display:flex; align-items:center; justify-content:center; background:var(--surface); border:1px dashed var(--line); border-radius:20px; overflow:hidden">
    <p class="caption">Drop an image here or insert one from the toolbar.</p>
  </div>
  <p class="caption">Caption for the image.</p>
</section>`,
  },
  {
    id: 'closing',
    label: 'Closing',
    description: 'Centered closing statement slide',
    createHtml: (id) =>
      `<section id="${id}" class="slide-dark" style="justify-content:center; align-items:center; text-align:center; gap:24px">
  <h1>Thank you</h1>
  <p class="lead">Questions &amp; next steps</p>
</section>`,
  },
  {
    id: 'blank',
    label: 'Blank',
    description: 'Empty canvas ready for custom elements',
    createHtml: (id) => `<section id="${id}"></section>`,
  },
];

export function getSlideLayout(layoutId: SlideLayoutId): SlideLayoutDefinition {
  return SLIDE_LAYOUTS.find((layout) => layout.id === layoutId) ?? SLIDE_LAYOUTS[0];
}

export function createSlideFromLayout(
  layoutId: SlideLayoutId,
  existingIds: readonly string[],
): SlideRecord {
  const id = uniqueSlideId(existingIds, layoutId);
  const layout = getSlideLayout(layoutId);

  return {
    id,
    html: layout.createHtml(id),
  };
}

export function createStarterDeck(
  layoutId: SlideLayoutId = 'title',
  title = 'Untitled deck',
): SlidesDeck {
  const slide = createSlideFromLayout(layoutId, []);

  return {
    v: 5,
    title,
    size: '16:9',
    css: DEFAULT_DECK_CSS,
    faces: { ...DEFAULT_DECK_FACES },
    cover: slide.id,
    slides: [slide],
  };
}
