import type { FrogBotConfig, ToolCtx } from 'frogbot';
import { describe, expect, it } from 'vitest';

import {
  buildStandaloneHtml,
  parseSlideRange,
  selectExportSlides,
} from '../../../packages/plugins/plugin-slides/src/export.js';
import {
  applyThemeLook,
  contrastRatio,
  createStarterDeck,
  CURATED_GOOGLE_FONTS,
  deckToModel,
  extractDeckColors,
  extractSlideTitle,
  extractSpeakerNotes,
  hydrateSlideHtmlString,
  normalizeDeck,
  replaceDeckColor,
  replaceDeckFont,
  sanitizeSlideHtml,
  SLIDE_LAYOUTS,
  SLIDE_LIMITS,
  SLIDE_THEMES,
  slideDimensions,
  slidesArtifact,
  type SlidesDeck,
  slidesPlugin,
  slidesSkill,
  suggestReadableShade,
  withSpeakerNotes,
} from '../../../packages/plugins/plugin-slides/src/index.js';

describe('@frogbotai/plugin-slides schema & normalization', () => {
  it('normalizes legacy title/body/notes slides into v:5 HTML sections', () => {
    const deck = normalizeDeck({
      slides: [
        { title: 'Why now', body: '- Customers asked\n- Costs fell', notes: 'Pause for effect' },
        { title: 'Next steps', body: 'Ship Q2' },
      ],
    });

    expect(deck.v).toBe(5);
    expect(deck.size).toBe('16:9');
    expect(deck.slides).toHaveLength(2);
    expect(deck.slides[0].html).toContain('<section id=');
    expect(deck.slides[0].html).toContain('Why now');
    expect(deck.slides[0].html).toContain('<li>Customers asked</li>');
    expect(deck.slides[0].notes).toBe('Pause for effect');
    expect(extractSlideTitle(deck.slides[0], 0)).toBe('Why now');
  });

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

  it('returns exact canvas dimensions for 16:9 and 4:3', () => {
    expect(slideDimensions('16:9')).toEqual({ width: 1920, height: 1080, margin: 128 });
    expect(slideDimensions('4:3')).toEqual({ width: 1440, height: 1080, margin: 128 });
  });
});

describe('@frogbotai/plugin-slides agent edits', () => {
  async function runTool(slug: string, slide: { html: string; notes?: string }, input: object) {
    const doc = {
      id: 7,
      kind: 'slides',
      revision: 2,
      chat: 8,
      content: normalizeDeck({ slides: [{ id: 's1', ...slide }] }),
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
    const [slide] = await runTool(
      'slides_edit',
      { html, notes: 'Internal price' },
      { target: 'slide', slideId: 's1', find, replace },
    );

    return slide;
  }

  it('stores the notes an agent writes in the slide as plain text', async () => {
    const [changed, added] = await runTool(
      'slides_upsert',
      { html: '<section id="s1"><h1>Old</h1></section>' },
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
    expect(added.notes).toBe("It's last");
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
        runTool(
          'slides_upsert',
          { html: '<section id="s1"><h1>Old</h1></section>' },
          { slides: [{ id: 's1', html }] },
        ),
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

  it('hydrates x-shape, x-icon, x-connector, and sandboxed x-embed', () => {
    const html = `<section id="s1">
      <x-shape kind="diamond" style="width:120px;height:120px"></x-shape>
      <x-icon name="Star" style="width:48px;height:48px"></x-icon>
      <x-connector x1="100" y1="100" x2="400" y2="200" route="elbow" head="end"></x-connector>
      <x-embed style="position:absolute;left:0;top:0;width:300px;height:200px"><p>Hello widget</p></x-embed>
    </section>`;

    const sanitized = sanitizeSlideHtml(html, 's1');
    const hydrated = hydrateSlideHtmlString(sanitized.html, 's1');

    expect(hydrated).toContain('<polygon points="50,2 98,50 50,98 2,50"');
    expect(hydrated).toContain('viewBox="0 0 24 24"');
    expect(hydrated).toContain('<marker id="fb-conn-s1-0-end"');
    expect(hydrated).toContain('sandbox="allow-scripts"');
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
  it('omits speaker notes from the entire web file when excluded', () => {
    const deck = createStarterDeck('title', 'Export Test');
    deck.slides[0] = withSpeakerNotes(deck.slides[0], 'Internal price');

    expect(buildStandaloneHtml(deck, { includeNotes: false }).html).not.toContain('Internal price');
    expect(buildStandaloneHtml(deck, { includeNotes: true }).html).toContain('Internal price');
  });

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

    const { html, slideCount } = buildStandaloneHtml(deck, { includeNotes: true });

    expect(slideCount).toBe(2);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('data-speaker-notes=');
    expect(html).not.toContain('<h2>Hidden</h2>');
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
