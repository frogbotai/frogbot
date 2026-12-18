import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SlidesArtifact } from '../../../packages/plugins/plugin-slides/src/client/SlidesArtifact';
import {
  createStarterDeck,
  type SlidesDeck,
} from '../../../packages/plugins/plugin-slides/src/index';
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

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

describe('@frogbotai/plugin-slides SlidesArtifact UI', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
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

    expect(
      screen.getByText(/Agent is adding 2 slides · Your view follows the agent\./),
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>(/Speaker notes/i).readOnly).toBe(true);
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

  it('edits speaker notes and updates composer context when switching slides', () => {
    const setContent = vi.fn();
    const setPanelContext = vi.fn();

    render(<SlidesArtifact {...makeProps({ setContent, setPanelContext })} />);

    const notesBox = screen.getByLabelText<HTMLTextAreaElement>('Speaker notes for slide 1');

    expect(notesBox.value).toBe('Opening remarks');

    fireEvent.change(notesBox, { target: { value: 'New spoken script' } });

    expect(setContent).toHaveBeenCalledTimes(1);

    const saved = setContent.mock.calls[0][0] as SlidesDeck;

    expect(saved.slides[0].notes).toBe('New spoken script');
    expect(saved.slides[0].html).toContain('<aside>New spoken script</aside>');

    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));

    expect(setPanelContext).toHaveBeenLastCalledWith(
      expect.objectContaining({
        label: 'Slide 2',
        selection: expect.stringContaining('Launch Plan'),
      }),
    );
  });

  it('opens Theme tab, Find & Replace bar, Grid view, and Export dialog', () => {
    const setContent = vi.fn();

    render(<SlidesArtifact {...makeProps({ setContent })} />);

    fireEvent.click(screen.getByRole('button', { name: 'Theme' }));

    expect(screen.getByText('Executive Serif')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Executive Serif/i }));

    expect(setContent).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Find' }));

    const findInput = screen.getByLabelText('Find text');

    fireEvent.change(findInput, { target: { value: 'Ship faster' } });

    expect(screen.getByText('1 match')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Grid' }));

    expect(screen.getByRole('region', { name: 'Slide grid' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    expect(screen.getByRole('dialog', { name: 'Export presentation' })).toBeTruthy();
    expect(screen.getByText('PowerPoint — current fonts (.pptx)')).toBeTruthy();
    expect(screen.getByText('PowerPoint — basic fonts (.pptx)')).toBeTruthy();
  });
});
