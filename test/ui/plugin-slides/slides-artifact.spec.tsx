import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { strFromU8, unzipSync } from 'fflate';
import PptxGenJS from 'pptxgenjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExportDialog } from '../../../packages/plugins/plugin-slides/src/client/ExportDialog';
import { PresentMode } from '../../../packages/plugins/plugin-slides/src/client/PresentMode';
import { SlideCanvas } from '../../../packages/plugins/plugin-slides/src/client/SlideCanvas';
import { SlidesArtifact } from '../../../packages/plugins/plugin-slides/src/client/SlidesArtifact';
import { buildSlideSvg } from '../../../packages/plugins/plugin-slides/src/export';
import type { SlidesDeck } from '../../../packages/plugins/plugin-slides/src/index';
import { createStarterDeck } from '../../../packages/plugins/plugin-slides/src/layouts';
import type {
  ArtifactAction,
  ArtifactViewBase,
  ArtifactViewProps,
} from '../../../packages/ui/src/chat/artifacts/types';
import {
  type SidePanelContextValue,
  SidePanelHost,
  SidePanelProvider,
  useSidePanel,
} from '../../../packages/ui/src/index';

const artifact = {
  id: '42',
  kind: 'slides',
  title: 'Launch Deck',
  revision: 1,
  updatedBy: 'agent' as const,
};

function makeDeck(): SlidesDeck {
  const starter = createStarterDeck('title', 'Launch Deck');

  return {
    ...starter,
    slides: [
      {
        id: 'cover',
        html: '<section id="cover" class="slide-dark"><h1>Why Now</h1><p class="lead">Ship faster</p><aside>Opening remarks</aside></section>',
        notes: 'Opening remarks',
      },
      {
        id: 'plan',
        html: '<section id="plan"><h2>Launch Plan</h2><p class="fragment">Step one</p><p class="fragment">Step two</p></section>',
      },
    ],
  };
}

function makeProps(
  overrides: Partial<ArtifactViewBase<SlidesDeck>> & {
    content?: SlidesDeck;
    streaming?: boolean;
  } = {},
): ArtifactViewProps<SlidesDeck> {
  const { content = makeDeck(), streaming = false, ...rest } = overrides;
  const base = {
    artifact,
    setActions: vi.fn(),
    setContent: vi.fn(),
    setPanelContext: vi.fn(),
    status: 'idle' as const,
    ...rest,
  };

  return streaming ? { ...base, streaming: true, content } : { ...base, streaming: false, content };
}

function chooseViewItem(role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox', name: RegExp) {
  fireEvent.keyDown(screen.getByRole('button', { name: 'View' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole(role, { name }));
}

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

describe('@frogbotai/plugin-slides SlidesArtifact UI', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps host card styles out of slides while honoring deck and inline layout', () => {
    const slide = {
      id: 'story',
      html: '<section id="story"><div class="card">42%</div><div class="card" style="display:flex">Target</div></section>',
    };

    render(
      <div style={{ fontSize: '13px', lineHeight: '20px' }}>
        <style>{'.card { display: flex; }'}</style>
        <div className="card">App</div>
        <SlideCanvas css=".card { padding: 28px; }" mode="edit" slide={slide} />
        <SlideCanvas css=".card { display: grid; }" mode="present" slide={slide} />
        <SlideCanvas mode="thumbnail" slide={slide} />
      </div>,
    );

    const cards = screen.getAllByText('42%').map((card) => getComputedStyle(card));
    const stage = getComputedStyle(screen.getByRole('button', { name: 'Current slide' }));

    expect(stage.lineHeight).toBe('normal');
    expect(stage.fontSize).toBe('16px');
    expect(cards.map((card) => card.display)).toEqual(['block', 'grid', 'block']);
    expect(cards[0]?.padding).toBe('28px');
    expect(getComputedStyle(screen.getByText('App')).display).toBe('flex');
    expect(
      screen.getAllByText('Target').every((el) => getComputedStyle(el).display === 'flex'),
    ).toBe(true);
  });

  it('shows Claude-style empty deck picker and creates a starter deck on click', () => {
    const setContent = vi.fn();

    render(
      <SlidesArtifact
        {...makeProps({ content: { v: 5, size: '16:9', slides: [] }, setContent })}
      />,
    );

    expect(screen.getByText('Start your deck')).toBeTruthy();
    expect(screen.getByText('Pick a first slide, or ask the agent.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Bullets/i }));

    expect(setContent).toHaveBeenCalledTimes(1);

    const created = setContent.mock.calls[0][0] as SlidesDeck;

    expect(created.v).toBe(5);
    expect(created.slides).toHaveLength(1);
    expect(created.slides[0].html).toContain('Key points');
  });

  it('shows writing skeleton before first streamed slide and live follow banner while streaming', () => {
    const { rerender } = render(
      <SlidesArtifact
        {...makeProps({ content: { v: 5, size: '16:9', slides: [] }, streaming: true })}
      />,
    );

    expect(screen.getByText('Writing slides…')).toBeTruthy();

    rerender(<SlidesArtifact {...makeProps({ content: makeDeck(), streaming: true })} />);

    expect(screen.getByText(/Following new slides/)).toBeTruthy();
    expect(screen.getByRole('button', { current: true, name: /^Slide 2,/ })).toBeTruthy();

    chooseViewItem('menuitemcheckbox', /Speaker notes/);

    expect(screen.getByLabelText<HTMLTextAreaElement>(/Speaker notes/i).readOnly).toBe(true);
  });

  it('holds the current slide during agent edits, including partial deck rewrites', () => {
    const content = makeDeck();
    const { rerender } = render(<SlidesArtifact {...makeProps({ content })} />);
    const stream = (slides: SlidesDeck['slides']) =>
      rerender(
        <SlidesArtifact {...makeProps({ content: { ...content, slides }, streaming: true })} />,
      );

    stream(content.slides);

    expect(screen.getByRole('button', { current: true, name: /^Slide 1,/ })).toBeTruthy();
    expect(screen.queryByText(/Agent is adding/)).toBeNull();

    stream([]);
    stream(content.slides.slice(0, 1));
    stream([{ ...content.slides[0], notes: 'Revised' }, content.slides[1]]);

    expect(screen.getByRole('button', { current: true, name: /^Slide 1,/ })).toBeTruthy();
  });

  it('follows a new deck opened mid-stream until the reader picks a slide in Grid', () => {
    const content = makeDeck();
    const stream = (deck: SlidesDeck) => (
      <SlidesArtifact
        {...makeProps({ content: deck, streaming: true, artifact: { ...artifact, revision: 0 } })}
      />
    );

    const { rerender } = render(stream(content));

    expect(screen.getByRole('button', { current: true, name: /^Slide 2,/ })).toBeTruthy();

    chooseViewItem('menuitemradio', /Grid/);
    fireEvent.click(screen.getByRole('button', { name: /^Open slide 1,/ }));

    rerender(
      stream({
        ...content,
        slides: [...content.slides, { id: 'next', html: '<section id="next">Next</section>' }],
      }),
    );

    expect(screen.getByRole('button', { current: true, name: /^Slide 1,/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Follow agent' })).toBeTruthy();
  });

  it('follows appends delivered by a later agent refresh and honors manual navigation until resumed', () => {
    const content = makeDeck();
    const append = (deck: SlidesDeck, id: string) => ({
      ...deck,
      slides: [...deck.slides, { id, html: `<section id="${id}"><h1>${id}</h1></section>` }],
    });

    const { rerender } = render(<SlidesArtifact {...makeProps({ content })} />);
    const update = (next: SlidesDeck, streaming: boolean, revision: number) =>
      rerender(
        <SlidesArtifact
          {...makeProps({ content: next, streaming, artifact: { ...artifact, revision } })}
        />,
      );

    update(content, true, 1);
    update(content, false, 1);
    const three = append(content, 'budget');
    update(three, false, 2);

    expect(screen.getByRole('button', { current: true, name: /^Slide 3,/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Slide 1,/ }));
    const four = append(three, 'goals');
    update(four, true, 2);

    expect(screen.getByRole('button', { current: true, name: /^Slide 1,/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Follow agent' }));

    expect(screen.getByRole('button', { current: true, name: /^Slide 4,/ })).toBeTruthy();

    update(append(four, 'schedule'), true, 2);

    expect(screen.getByRole('button', { current: true, name: /^Slide 5,/ })).toBeTruthy();
  });

  it('enters Present mode, steps through fragments & slides, toggles B/W blank, and exits on Esc without closing side panel', () => {
    vi.useFakeTimers();

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    let actions: readonly ArtifactAction<SlidesDeck>[] = [];

    render(
      <SidePanelProvider param={false}>
        <Capture />
        <SidePanelHost label="Chat panel">
          <SlidesArtifact {...makeProps({ setActions: (next) => void (actions = next) })} />
        </SidePanelHost>
      </SidePanelProvider>,
    );

    act(() => void panel.open({ id: 'artifact:42', kind: 'artifact', label: 'Launch Deck' }));

    expect(actions[0]?.label).toBe('Present');
    expect(actions[0]?.icon).toBeUndefined();
    expect(actions[0]?.primary).toBe(true);

    act(() => void actions[0]?.onSelect({ content: undefined, title: 'Launch Deck' }));

    const dialog = screen.getByRole('dialog', { name: 'Presenting' });

    expect(dialog).toBeTruthy();
    expect(screen.getByText('1 / 2')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'ArrowRight' });

    expect(screen.getByText('2 / 2')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'b' });

    expect(screen.getByLabelText('Black screen')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByLabelText('Black screen')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Presenting' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });

    expect(screen.getByText('End of presentation.')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.queryByRole('dialog', { name: 'Presenting' })).toBeNull();
    expect(screen.getByRole('toolbar', { name: 'Slide tools' })).toBeTruthy();
  });

  it('blocks both Present actions, shortcuts and export until a slide is visible', () => {
    const content = makeDeck();
    content.slides[0].skipped = true;
    content.slides[1].html = '<section id="plan" hidden><p>Internal price</p></section>';
    let actions: readonly ArtifactAction<SlidesDeck>[] = [];
    const setActions = (next: readonly ArtifactAction<SlidesDeck>[]) => {
      actions = next;
    };

    const { rerender } = render(<SlidesArtifact {...makeProps({ content, setActions })} />);
    const presentationActions = () =>
      actions.filter(({ label }) =>
        ['Present', 'Present from beginning', 'Export…'].includes(label),
      );

    expect(presentationActions().map(({ disabled }) => disabled)).toEqual([true, true, true]);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Export' }).disabled).toBe(true);

    for (const shortcut of [
      { key: 'F5' },
      { key: 'F5', shiftKey: true },
      { key: 'Enter', metaKey: true },
    ]) {
      fireEvent.keyDown(window, shortcut);

      expect(screen.queryByRole('dialog', { name: 'Presenting' })).toBeNull();
    }

    const partial = makeDeck();
    partial.slides[0].skipped = true;
    rerender(<SlidesArtifact {...makeProps({ content: partial, setActions })} />);

    expect(presentationActions().every(({ disabled }) => !disabled)).toBe(true);

    for (const action of presentationActions().slice(0, 2)) {
      act(() => void action.onSelect({ content: partial, title: 'Launch Deck' }));
      const player = within(screen.getByRole('dialog', { name: 'Presenting' }));

      expect(player.getByText('Launch Plan')).toBeTruthy();
      expect(player.queryByText('Why Now')).toBeNull();

      fireEvent.keyDown(window, { key: 'Escape' });
    }

    fireEvent.keyDown(window, { key: 'F5' });

    expect(screen.getByRole('dialog', { name: 'Presenting' })).toBeTruthy();
    expect(screen.getByText('1 / 1')).toBeTruthy();
  });

  it('never reveals skipped slides when the last visible slide is skipped during playback', () => {
    const deck = makeDeck();
    const { rerender } = render(<PresentMode deck={deck} onExit={vi.fn()} />);
    const skipped = { ...deck, slides: deck.slides.map((slide) => ({ ...slide, skipped: true })) };

    rerender(<PresentMode deck={skipped} onExit={vi.fn()} />);

    expect(screen.queryByText('Why Now')).toBeNull();
    expect(screen.queryByText('Launch Plan')).toBeNull();
  });

  it('keeps notes off the audience screen when the speaker window is blocked', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(<PresentMode deck={makeDeck()} onExit={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Speaker notes' }));

    expect(screen.getByRole('status').textContent).toMatch(/pop-ups/);
    expect(screen.queryByText('Opening remarks')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show notes below slide' }));

    expect(screen.getByText('Opening remarks')).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Pause' }), { key: 'Enter' });

    expect(screen.getByText('1 / 2')).toBeTruthy();
  });

  it('steps from the speaker window, starting from the slide on screen', () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const speaker = frame.contentWindow!;

    vi.spyOn(window, 'open').mockReturnValue(speaker);
    render(<PresentMode deck={makeDeck()} onExit={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Speaker notes' }));

    const click = (name: string) =>
      act(() => within(speaker.document.body).getByRole('button', { name }).click());

    const heading = () => speaker.document.getElementById('fb-sn-head')?.textContent;

    click('Next');

    expect(heading()).toBe('Speaker notes · 2 / 2 · step 0 of 2');

    click('Next');

    expect(heading()).toBe('Speaker notes · 2 / 2 · step 1 of 2');

    click('Previous');
    click('Previous');

    expect(heading()).toBe('Speaker notes · 1 / 2');

    frame.remove();
  });

  it('reveals fragments in the order the slide numbers them, unnumbered ones last', () => {
    const slide = {
      id: 's',
      html: '<section id="s"><p class="fragment">Third</p><p class="fragment" data-fragment-index="2">Second</p><p class="fragment" data-fragment-index="1">First</p></section>',
    };

    render(<PresentMode deck={{ ...makeDeck(), slides: [slide] }} onExit={vi.fn()} />);

    const shown = ['First', 'Second', 'Third'].map(() => {
      fireEvent.keyDown(window, { key: 'ArrowRight' });

      return document.querySelector('.current-fragment')?.textContent;
    });

    expect(shown).toEqual(['First', 'Second', 'Third']);
  });

  it('loads a deck font once for all of its slides, and only from Google Fonts', () => {
    const href = 'https://fonts.googleapis.com/css2?family=Lora&display=swap';
    const deck = {
      ...makeDeck(),
      faces: { lora: { family: 'Lora', href }, other: { family: 'X', href: 'https://evil.test/' } },
    };

    render(
      deck.slides.map((slide) => (
        <SlideCanvas faces={deck.faces} key={slide.id} mode="thumbnail" slide={slide} />
      )),
    );

    const added = [...document.head.querySelectorAll('link')].filter((link) =>
      /Lora|evil/.test(link.href),
    );

    expect(added.map((link) => link.href)).toEqual([href]);
  });

  it('edits speaker notes and updates composer context when switching slides', () => {
    const setContent = vi.fn();
    const setPanelContext = vi.fn();

    render(<SlidesArtifact {...makeProps({ setContent, setPanelContext })} />);

    expect(screen.queryByLabelText('Speaker notes for slide 1')).toBeNull();

    chooseViewItem('menuitemcheckbox', /Speaker notes/);
    const notesBox = screen.getByLabelText<HTMLTextAreaElement>('Speaker notes for slide 1');

    expect(notesBox.value).toBe('Opening remarks');

    fireEvent.change(notesBox, { target: { value: 'New spoken script' } });

    expect(setContent).toHaveBeenCalledTimes(1);

    const saved = setContent.mock.calls[0][0] as SlidesDeck;

    expect(saved.slides[0].notes).toBe('New spoken script');
    expect(saved.slides[0].html).toContain('<aside>New spoken script</aside>');

    fireEvent.click(screen.getByRole('button', { name: /^Slide 2,/ }));

    expect(setPanelContext).toHaveBeenLastCalledWith(
      expect.objectContaining({
        label: 'Slide 2',
        selection: expect.stringContaining('Launch Plan'),
      }),
    );
  });

  it('counts and replaces only editable matches, including HTML entities and nested locks', async () => {
    const content = makeDeck();

    content.slides[0].html =
      '<section id="cover"><h1>R&amp;D</h1><div data-locked><p>R&amp;D</p></div><aside>R&amp;D</aside></section>';

    content.slides[0].notes = 'R&D';

    content.slides[1].html =
      '<section id="plan"><p data-locked>R&amp;D</p><aside>R&amp;D</aside></section>';

    const setContent = vi.fn();
    render(<SlidesArtifact {...makeProps({ content, setContent })} />);
    chooseViewItem('menuitem', /^Find/);
    fireEvent.change(await screen.findByLabelText('Find text'), { target: { value: 'R&D' } });

    expect(screen.getByText('1 match')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Replace with'), { target: { value: 'Research' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }));
    const saved = setContent.mock.calls[0][0] as SlidesDeck;

    expect(saved.slides[0].html).toContain('<h1>Research</h1>');
    expect(saved.slides[0].html).toContain('<p>R&amp;D</p>');
    expect(saved.slides[0].html).toContain('<aside>R&amp;D</aside>');
    expect(saved.slides[0].notes).toBe('R&D');
    expect(saved.slides[1]).toEqual(content.slides[1]);
  });

  it('opens Theme tab, Find & Replace bar, Grid view, and Export dialog', async () => {
    const setContent = vi.fn();

    render(<SlidesArtifact {...makeProps({ setContent })} />);

    fireEvent.click(screen.getByRole('button', { name: 'Theme' }));

    expect(screen.getByText('Executive Serif')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Executive Serif/i }));

    expect(setContent).toHaveBeenCalledTimes(1);

    chooseViewItem('menuitem', /^Find/);

    const findInput = await screen.findByLabelText('Find text');

    fireEvent.change(findInput, { target: { value: 'Ship faster' } });

    expect(screen.getByText('1 match')).toBeTruthy();

    chooseViewItem('menuitemradio', /^Grid/);

    expect(screen.getByRole('region', { name: 'Slide grid' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    expect(screen.getByRole('dialog', { name: 'Export presentation' })).toBeTruthy();
    expect(screen.getByText('PowerPoint — current fonts (.pptx)')).toBeTruthy();
    expect(screen.getByText('PowerPoint — basic fonts (.pptx)')).toBeTruthy();
  });
});

describe('Export presentation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function openExport(deck = makeDeck()) {
    render(
      <ExportDialog
        deck={deck}
        currentSlideIndex={0}
        title="Launch Deck"
        streaming={false}
        onClose={vi.fn()}
      />,
    );

    const dialog = within(screen.getByRole('dialog', { name: 'Export presentation' }));
    fireEvent.click(dialog.getByRole('radio', { name: /^PDF/ }));

    return dialog;
  }

  it('rasterizes valid XML even with HTML line breaks and entities, keeping notes private', () => {
    const deck = makeDeck();

    deck.slides[0].html =
      '<section id="cover"><h1>Q1<br>R&amp;D&nbsp;plan</h1><aside>Internal price</aside></section>';

    const svg = buildSlideSvg(deck, 0);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');

    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('h1 br')).toBeTruthy();
    expect(doc.querySelector('h1')?.textContent).toContain('R&D');
    expect(svg).not.toContain('Internal price');
  });

  it('requires an independent opt-in to share notes for each format', () => {
    const dialog = openExport();

    for (const name of [/^PDF/, /^Web page/, /PowerPoint — current/, /PowerPoint — basic/]) {
      fireEvent.click(dialog.getByRole('radio', { name }));
      const notes = dialog.getByRole<HTMLInputElement>('checkbox', {
        name: /Include speaker notes/,
      });

      expect(notes.checked).toBe(false);

      fireEvent.click(notes);

      expect(notes.checked).toBe(true);
    }
  });

  it('exports editable PowerPoint text and adds speaker notes only on request', async () => {
    let files: Record<string, Uint8Array> = {};

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 500, 120),
    );

    vi.spyOn(PptxGenJS.prototype, 'writeFile').mockImplementation(async function (this: PptxGenJS) {
      const archive = await this.write({ outputType: 'uint8array' });
      files = unzipSync(archive as Uint8Array);

      return 'Launch Deck.pptx';
    });

    const deck = makeDeck();

    deck.slides[0].html =
      '<section id="cover" style="background-image:linear-gradient(135deg, rgb(18, 59, 45), rgb(15, 47, 36))"><h1>Why Now</h1><aside>Opening remarks</aside></section>';

    deck.slides[1].html =
      '<section id="plan"><h2>Launch Plan</h2><div class="card" style="background:rgba(255,255,255,.52)"><div>42%</div><div>Target <strong>60%</strong></div><div>18 percentage points</div></div></section>';

    const dialog = openExport(deck);
    fireEvent.click(dialog.getByRole('radio', { name: /PowerPoint — current/ }));
    const download = async () => {
      fireEvent.click(dialog.getByRole('button', { name: 'Export' }));
      await dialog.findByText('Launch Deck.pptx');

      return Object.values(files)
        .map((bytes) => strFromU8(bytes))
        .join('');
    };

    const withoutNotes = await download();

    const cover = strFromU8(files['ppt/slides/slide1.xml']);
    const plan = strFromU8(files['ppt/slides/slide2.xml']);

    expect(cover).toContain('<a:t>Why Now</a:t>');
    expect(cover).toContain('val="123B2D"');
    expect(plan).toContain('<a:alpha val="52000"');
    expect(plan.match(/<a:t>.*?<\/a:t>/g)).toEqual([
      '<a:t>Launch Plan</a:t>',
      '<a:t>42%</a:t>',
      '<a:t>Target 60%</a:t>',
      '<a:t>18 percentage points</a:t>',
    ]);
    expect(withoutNotes).not.toContain('Opening remarks');

    fireEvent.click(dialog.getByLabelText('Include speaker notes'));

    expect(await download()).toContain('Opening remarks');
  });

  it('prints speaker notes on separate PDF pages only after explicit opt-in', () => {
    const write = vi.fn();

    vi.spyOn(window, 'open').mockReturnValue({
      document: { write, close: vi.fn() },
    } as unknown as Window);

    const dialog = openExport();
    const notes = dialog.getByRole<HTMLInputElement>('checkbox', { name: /Include speaker notes/ });
    const submit = dialog.getByRole('button', { name: 'Print or save PDF' });

    expect(notes.checked).toBe(false);

    fireEvent.click(submit);

    expect(write.mock.calls[0][0]).not.toContain('Opening remarks');

    fireEvent.click(notes);
    fireEvent.click(submit);
    const printed = new DOMParser().parseFromString(write.mock.calls[1][0], 'text/html');

    expect(printed.querySelector('.pdf-notes p')?.textContent).toBe('Opening remarks');
    expect(printed.querySelectorAll('.pdf-slide')).toHaveLength(2);
  });

  it('blocks blank, malformed and entirely skipped ranges, and a skipped current image', () => {
    const deck = makeDeck();
    deck.slides[0].skipped = true;
    const dialog = openExport(deck);

    expect(dialog.getByRole<HTMLInputElement>('radio', { name: /Current slide/ }).disabled).toBe(
      true,
    );

    const submit = dialog.getByRole<HTMLButtonElement>('button', {
      name: 'Print or save PDF',
    });

    fireEvent.click(dialog.getByLabelText('Only some slides'));
    const range = dialog.getByRole('textbox', { name: /Slide range/ });

    for (const value of ['', '1', '2, 3']) {
      fireEvent.change(range, { target: { value } });

      expect(submit.disabled).toBe(true);
    }

    fireEvent.change(range, { target: { value: '1-2' } });

    expect(submit.disabled).toBe(false);
    expect(
      dialog.getByRole<HTMLInputElement>('checkbox', { name: /Include speaker notes/ }).disabled,
    ).toBe(true);
  });

  it('reports a blocked pop-up without claiming that a PDF was saved', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const dialog = openExport();
    fireEvent.click(dialog.getByRole('button', { name: 'Print or save PDF' }));

    expect(dialog.getByRole('alert').textContent).toMatch(/pop-ups/i);
    expect(dialog.queryByText(/Exported/)).toBeNull();
  });
});
