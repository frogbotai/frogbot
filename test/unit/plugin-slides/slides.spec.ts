import type { FrogBotConfig, SkillResource, ToolCtx } from 'frogbot';
import { describe, expect, it } from 'vitest';

import {
  parseSlideRange,
  selectExportSlides,
} from '../../../packages/plugins/plugin-slides/src/export.js';
import {
  decodeEntities,
  escapeAttr,
} from '../../../packages/plugins/plugin-slides/src/html-entities.js';
import {
  slidesArtifact,
  type SlidesDeck,
  slidesPlugin,
  slidesSkill,
} from '../../../packages/plugins/plugin-slides/src/index.js';
import {
  createStarterDeck,
  SLIDE_LAYOUTS,
} from '../../../packages/plugins/plugin-slides/src/layouts.js';
import { sanitizeSlideHtml } from '../../../packages/plugins/plugin-slides/src/sanitizer.js';
import {
  deckToModel,
  duplicateSlide,
  extractSlideTitle,
  extractSpeakerNotes,
  isSlideSkipped,
  normalizeDeck,
  SLIDE_LIMITS,
  slideDimensions,
  withSpeakerNotes,
} from '../../../packages/plugins/plugin-slides/src/schema.js';
import {
  CURATED_GOOGLE_FONTS,
  SLIDE_THEMES,
} from '../../../packages/plugins/plugin-slides/src/theme-presets.js';
import {
  applyThemeLook,
  contrastRatio,
  extractDeckColors,
  replaceDeckColor,
  replaceDeckFont,
  suggestReadableShade,
} from '../../../packages/plugins/plugin-slides/src/themes.js';

describe('@frogbotai/plugin-slides schema & normalization', () => {
  it('extracts and updates speaker notes in trailing <aside>', () => {
    const base = {
      id: 's1',
      html: '<section id="s1"><h1>Hello</h1><aside>First note</aside></section>',
    };

    expect(extractSpeakerNotes(base)).toBe('First note');

    const updated = withSpeakerNotes(base, 'Updated talking point');

    expect(extractSpeakerNotes(updated)).toBe('Updated talking point');
    expect(updated.html).toContain('<aside>Updated talking point</aside>');

    const cleared = withSpeakerNotes(updated, '');

    expect(extractSpeakerNotes(cleared)).toBe('');
    expect(cleared.html).not.toContain('<aside>');
  });

  it('reads and replaces speaker notes that sit above other content', () => {
    const slide = {
      id: 's1',
      html: '<section id="s1"><aside>Old words</aside><p>Last</p></section>',
    };

    expect(extractSpeakerNotes(slide)).toBe('Old words');
    expect(withSpeakerNotes(slide, 'We raised $1M').html).toBe(
      '<section id="s1"><aside>We raised $1M</aside><p>Last</p></section>',
    );
  });

  it.each([
    ['an embed', '<x-embed><aside class="nav">Menu</aside><h1>Page</h1></x-embed><h2>Real</h2>'],
    ['a comment', '<!-- <aside>Menu</aside><h1>Page</h1> --><h2>Real</h2>'],
    ['an attribute', '<h2 title="<aside>Menu</aside><h1>Page</h1>">Real</h2>'],
  ])('leaves an aside and a heading inside %s alone', (_name, inner) => {
    const slide = { id: 's1', html: `<section id="s1">${inner}</section>` };
    const updated = withSpeakerNotes(slide, 'It costs $&');

    expect(extractSpeakerNotes(slide)).toBe('');
    expect(withSpeakerNotes(slide, '').html).toBe(slide.html);
    expect(extractSpeakerNotes({ html: updated.html })).toBe('It costs $&');
    expect(updated.html).toContain(inner);
    expect(extractSlideTitle(slide)).toBe('Real');
  });

  it('reads speaker notes from the last aside', () => {
    const slide = {
      id: 's1',
      html: '<section><aside><h2>Agenda</h2></aside><h2>Real</h2><aside>Say hi</aside></section>',
    };

    expect(extractSpeakerNotes(slide)).toBe('Say hi');
    expect(extractSlideTitle(slide)).toBe('Real');
  });

  it('cuts speaker notes at the limit', () => {
    const { maxNotesLength } = SLIDE_LIMITS;
    const html = `<section><aside>${'a'.repeat(maxNotesLength + 1)}</aside></section>`;

    expect(extractSpeakerNotes({ html })).toHaveLength(maxNotesLength);
  });

  it('reads speaker notes from an aside left open', () => {
    expect(extractSpeakerNotes({ html: '<section><p>One</p><aside>Say hi</section>' })).toBe(
      'Say hi',
    );
  });

  it('produces readable model output via deckToModel', () => {
    const starter = createStarterDeck('title', 'Q3 Strategy');
    const summary = deckToModel(starter);

    expect(summary).toContain('# Deck: Q3 Strategy');
    expect(summary).toContain('### 1.');
    expect(summary).toContain('Presentation title');
  });

  it('gives a copied slide a free id, in the record and in the HTML', () => {
    const slides = [
      { id: 'a', html: '<section id="a"><p>One</p></section>', transition: 'fade' as const },
      { id: 'a-copy', html: '<section id="a-copy"></section>' },
    ];

    expect(duplicateSlide(slides, 0)).toEqual([
      slides[0],
      { id: 'a-copy-2', html: '<section id="a-copy-2"><p>One</p></section>', transition: 'fade' },
      slides[1],
    ]);
  });

  it('undoes one level of HTML escaping', () => {
    const text = `Fish & "chips" <b>it's</b> &lt;`;

    expect(decodeEntities('&amp;lt;')).toBe('&lt;');
    expect(decodeEntities(escapeAttr(text))).toBe(text);
  });

  it('returns exact canvas dimensions for 16:9 and 4:3', () => {
    expect(slideDimensions('16:9')).toEqual({ width: 1920, height: 1080, margin: 128 });
    expect(slideDimensions('4:3')).toEqual({ width: 1440, height: 1080, margin: 128 });
  });
});

describe('@frogbotai/plugin-slides agent edits', () => {
  async function runTool(slug: string, slides: object[], input: object) {
    const doc = {
      id: 7,
      kind: 'slides',
      revision: 2,
      chat: 8,
      content: normalizeDeck({ slides }),
    };

    const ctx = {
      agent: { chatId: doc.chat },
      req: {
        frogbot: {
          findByID: () => Promise.resolve(doc),
          update: ({ data }: { data: { content: SlidesDeck } }) => {
            doc.content = data.content;
            doc.revision += 1;

            return Promise.resolve(doc);
          },
        },
      },
    } as unknown as ToolCtx;

    const tool = slidesArtifact.tools!.find((entry) => entry.slug === slug)!;

    await tool.execute!({ id: 7, baseRevision: 2, ...input }, ctx);

    expect(doc.revision).toBe(3);

    return normalizeDeck(doc.content).slides;
  }

  async function editSlide(html: string, find: string, replace: string) {
    const [slide] = await runTool('slides_edit', [{ id: 's1', html, notes: 'Internal price' }], {
      target: 'slide',
      slideId: 's1',
      find,
      replace,
    });

    return slide;
  }

  const abc = ['a', 'b', 'c'].map((id) => ({ id, html: `<section id="${id}"></section>` }));
  const added = { id: 'new', html: '<section id="new"></section>' };

  it.each([
    ['after a slide', { insertAfter: 'a' }, ['a', 'new', 'b', 'c']],
    ['at an index', { insertAt: 0 }, ['new', 'a', 'b', 'c']],
    ['at the end when the slide to follow is gone', { insertAfter: 'x' }, ['a', 'b', 'c', 'new']],
    ['at the end by default', {}, ['a', 'b', 'c', 'new']],
  ])('adds a slide %s', async (_name, place, order) => {
    const slides = await runTool('slides_upsert', abc, { slides: [{ ...added, ...place }] });

    expect(slides.map((slide) => slide.id)).toEqual(order);
  });

  it('changes only what an update names', async () => {
    const before = {
      id: 'a',
      html: '<section id="a"><h1>Plan</h1></section>',
      notes: 'Say hi',
      section: 'intro',
      transition: 'fade',
    };

    const [slide] = await runTool('slides_upsert', [before], {
      slides: [{ id: 'a', transition: 'push' }],
    });

    expect(slide).toMatchObject({ section: 'intro', transition: 'push', notes: 'Say hi' });
    expect(slide.html).toContain('<h1>Plan</h1>');
  });

  it('shows a slide again wherever the skip was stored', async () => {
    const hidden = {
      id: 'a',
      html: '<section id="a" data-skipped><p>One</p></section>',
      skipped: true,
    };

    const [slide] = await runTool('slides_upsert', [hidden], {
      slides: [{ id: 'a', skipped: false }],
    });

    expect(isSlideSkipped(slide)).toBe(false);
  });

  it('reorders, copies, deletes and skips in one call', async () => {
    const slides = await runTool('slides_reorder', abc, {
      order: ['c', 'a'],
      deleteIds: ['b'],
      duplicateId: 'a',
      skipIds: ['c'],
      transitions: { a: 'magic' },
    });

    expect(slides.map(({ id, skipped, transition }) => ({ id, skipped, transition }))).toEqual([
      { id: 'c', skipped: true },
      { id: 'a', transition: 'magic' },
      { id: 'a-copy' },
    ]);
  });

  it('stores the notes an agent writes in the slide as plain text', async () => {
    const [changed, inserted] = await runTool(
      'slides_upsert',
      [{ id: 's1', html: '<section id="s1"><h1>Old</h1></section>' }],
      {
        slides: [
          {
            id: 's1',
            html: '<section id="s1"><aside>Don&#39;t rush &mdash; breathe</aside><h1>One</h1></section>',
          },
          { id: 's2', html: '<section id="s2"><h1>Two</h1><aside>It&#39;s last</aside></section>' },
        ],
      },
    );

    expect(changed.notes).toBe("Don't rush — breathe");
    expect(inserted.notes).toBe("It's last");
  });

  it.each(['<aside>Internal price</aside>', 'Internal price'])(
    'clears both stored copies when the agent removes %s',
    async (find) => {
      const slide = await editSlide(
        '<section id="s1"><h1>Proposal</h1><aside>Internal price</aside></section>',
        find,
        '',
      );

      expect(slide.notes).toBeUndefined();
      expect(slide.html).not.toContain('<aside');
      expect(extractSpeakerNotes(slide)).toBe('');
    },
  );

  it.each([
    ['tags nested too deep', '<span>'.repeat(120), 'levels deep'],
    ['too many elements', '<p>a</p>'.repeat(201), '202 elements'],
    ['an unknown shape', '<x-shape kind="blob"></x-shape>', 'kind="blob"'],
  ])(
    'tells the agent about a slide with %s, and keeps the old one',
    async (_name, body, reason) => {
      const html = `<section id="s1">${body}Old</section>`;

      await expect(editSlide(html, 'Old', 'New')).rejects.toThrow(reason);
      await expect(
        runTool('slides_upsert', [{ id: 's1', html: '<section id="s1"><h1>Old</h1></section>' }], {
          slides: [{ id: 's1', html }],
        }),
      ).rejects.toThrow(reason);
    },
  );

  it('preserves notes stored only in metadata during an unrelated edit', async () => {
    const slide = await editSlide(
      '<section id="s1"><h1>Proposal</h1></section>',
      'Proposal',
      'Plan',
    );

    expect(slide.html).toContain('<h1>Plan</h1>');
    expect(extractSpeakerNotes(slide)).toBe('Internal price');
  });
});

describe('@frogbotai/plugin-slides sanitizer & custom elements', () => {
  it('strips scripts, iframes, event handlers, and javascript: URLs', () => {
    const dirty =
      '<section id="s1"><h1 onclick="alert(1)">Title</h1><script>evil()</script><iframe src="https://x.com"></iframe><a href="javascript:alert(1)">bad</a></section>';

    const clean = sanitizeSlideHtml(dirty, 's1');

    expect(clean.html).not.toContain('<script');
    expect(clean.html).not.toContain('<iframe');
    expect(clean.html).not.toContain('onclick');
    expect(clean.html).not.toContain('javascript:');
    expect(clean.html).toContain('<h1>Title</h1>');
  });
});

describe('@frogbotai/plugin-slides themes & contrast', () => {
  it('extracts and replaces colors deck-wide across css and slides', () => {
    const deck = createStarterDeck('title', 'Theme Test');
    const extracted = extractDeckColors(deck);

    expect(extracted.tooMany).toBe(false);
    expect(extracted.colors.some((c) => c.hex === '#2563eb')).toBe(true);

    const recolored = replaceDeckColor(deck, '#2563eb', '#dc2626');

    expect(recolored.css).toContain('#dc2626');
    expect(recolored.css).not.toContain('#2563eb');
  });

  it('computes WCAG contrast and suggests a readable shade', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);

    const poor = contrastRatio('#94a3b8', '#f8fafc')!;

    expect(poor).toBeLessThan(4.5);

    const fixed = suggestReadableShade('#94a3b8', '#f8fafc', 4.5);

    expect(contrastRatio(fixed, '#f8fafc')!).toBeGreaterThanOrEqual(4.5);
  });

  it('applies curated looks and font swaps deck-wide', () => {
    const deck = createStarterDeck('title', 'Look Test');
    const themed = applyThemeLook(deck, SLIDE_THEMES[1]);

    expect(themed.css).toContain(SLIDE_THEMES[1].palette.accent);
    expect(themed.faces?.['source-serif-4']?.family).toBe('Source Serif 4');

    const withMono = replaceDeckFont(themed, 'display', CURATED_GOOGLE_FONTS[11]);

    expect(withMono.css).toContain('Roboto Mono');
  });

  it('ships all 10 starter layouts', () => {
    expect(SLIDE_LAYOUTS).toHaveLength(10);

    for (const layout of SLIDE_LAYOUTS) {
      const html = layout.createHtml(`slide-${layout.id}`);

      expect(html).toContain(`<section id="slide-${layout.id}"`);
    }
  });
});

describe('@frogbotai/plugin-slides export helpers', () => {
  it.each(['2-1', '0-2', '1, 4', '1, two', '1-4', '1,,2'])(
    'rejects the whole range if any part is invalid (%s)',
    (range) => {
      expect(parseSlideRange(range, 3)).toEqual([]);
    },
  );

  it('parses slide ranges and excludes skipped slides', () => {
    expect(parseSlideRange('1-2, 4', 5)).toEqual([0, 1, 3]);
    expect(parseSlideRange('', 3)).toEqual([0, 1, 2]);

    const deck = createStarterDeck('title', 'Export Test');

    deck.slides.push(
      { id: 's2', html: '<section id="s2"><h2>Hidden</h2></section>', skipped: true },
      { id: 's3', html: '<section id="s3"><h2>Shown</h2></section>' },
    );

    const selected = selectExportSlides(deck);

    expect(selected.map((s) => s.id)).toEqual([deck.slides[0].id, 's3']);
  });
});

describe('@frogbotai/plugin-slides plugin registration', () => {
  it('attaches slidesArtifact and slidesSkill to non-subagent visible agents', () => {
    const baseConfig = {
      collections: [],
      agents: [
        { slug: 'assistant', instructions: 'Help users' },
        { slug: 'worker', mode: 'subagent', instructions: 'Background helper' },
        { slug: 'secret', hidden: true, instructions: 'Hidden helper' },
      ],
    } as unknown as FrogBotConfig;

    const result = slidesPlugin()(baseConfig) as FrogBotConfig;
    const assistant = result.agents?.find((a) => a.slug === 'assistant');
    const worker = result.agents?.find((a) => a.slug === 'worker');
    const secret = result.agents?.find((a) => a.slug === 'secret');

    expect(assistant?.artifacts?.some((k) => k.slug === 'slides')).toBe(true);
    expect(assistant?.skills?.some((s) => s.slug === slidesSkill.slug)).toBe(true);
    expect(worker?.artifacts).toBeUndefined();
    expect(secret?.artifacts).toBeUndefined();
    expect(slidesArtifact.tools?.map((t) => t.slug)).toEqual([
      'slides_upsert',
      'slides_edit',
      'slides_reorder',
    ]);
  });

  it('names every reference file in the skill instructions', () => {
    const resources = slidesSkill.resources as SkillResource[];

    expect(resources).toHaveLength(5);

    for (const { path } of resources) expect(slidesSkill.instructions).toContain(path);
  });

  it('respects explicit agents list and agents: false', () => {
    const baseConfig = {
      collections: [],
      agents: [
        { slug: 'a', instructions: 'A' },
        { slug: 'b', instructions: 'B' },
      ],
    } as unknown as FrogBotConfig;

    const scoped = slidesPlugin({ agents: ['b'], skill: false })(baseConfig) as FrogBotConfig;

    expect(scoped.agents?.[0].artifacts).toBeUndefined();
    expect(scoped.agents?.[1].artifacts?.some((k) => k.slug === 'slides')).toBe(true);
    expect(scoped.agents?.[1].skills).toBeUndefined();

    const none = slidesPlugin({ agents: false })(baseConfig) as FrogBotConfig;

    expect(none.agents?.[0].artifacts).toBeUndefined();
    expect(none.agents?.[1].artifacts).toBeUndefined();
  });
});
