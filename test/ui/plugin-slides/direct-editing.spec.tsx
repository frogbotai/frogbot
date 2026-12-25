import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SlidesArtifact } from '../../../packages/plugins/plugin-slides/src/client/SlidesArtifact.js';
import {
  slidesArtifact,
  type SlidesDeck,
} from '../../../packages/plugins/plugin-slides/src/index.js';

function deck(text: string): SlidesDeck {
  return {
    ...slidesArtifact.defaultContent(),
    slides: [
      {
        id: 'story',
        html: `<section id="story"><h2>Bookings</h2><div class="card"><div class="metric">${text}</div><div>Goal</div></div><aside>Private cue</aside></section>`,
      },
      { id: 'close', html: '<section id="close"><h2>Decision</h2></section>' },
    ],
  };
}

function editor(initial = deck('42%'), start = 1) {
  const setContent = vi.fn<(content: SlidesDeck) => void>();
  const setPanelContext = vi.fn();
  const askAgent = vi.fn();
  const focusComposer = vi.fn();
  const setActions = vi.fn();
  const view = (
    content: SlidesDeck,
    revision: number,
    updatedBy: 'agent' | 'person' = 'agent',
    streaming = false,
  ) => (
    <SlidesArtifact
      artifact={{ id: '1', title: 'Pilot', kind: 'slides', revision, updatedBy }}
      askAgent={askAgent}
      content={content}
      focusComposer={focusComposer}
      setActions={setActions}
      setContent={setContent}
      setPanelContext={setPanelContext}
      status="idle"
      streaming={streaming}
    />
  );

  const { container, rerender } = render(view(initial, start));
  const stage = within(container.querySelector<HTMLElement>('.fb-slides-stage-frame')!);
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

  return {
    askAgent,
    focusComposer,
    setContent,
    setPanelContext,
    stage,
    button,
    container,
    update: (...args: Parameters<typeof view>) => rerender(view(...args)),
  };
}

describe('Direct slide edits', () => {
  it('edits a generated metric without turning its surrounding layout into text', () => {
    const { stage, button, setContent } = editor();
    const metric = stage.getByText('42%');

    fireEvent.doubleClick(metric.parentElement!);

    expect(screen.queryByRole('toolbar', { name: 'Text formatting' })).toBeNull();

    fireEvent.doubleClick(metric);

    expect(metric.getAttribute('contenteditable')).toBe('true');

    metric.textContent = '44%';
    fireEvent.click(button('Align center'));
    fireEvent.click(button('Bigger text'));
    fireEvent.click(button('Done editing'));

    expect(setContent).toHaveBeenCalledOnce();

    const saved = setContent.mock.calls[0][0].slides[0].html;

    expect(saved).toContain('text-align: center');
    expect(saved).toContain('font-size:');
    expect(saved).toContain('44%</div><div>Goal</div>');
    expect(saved).toContain('<aside>Private cue</aside>');
    expect(saved).not.toContain('contenteditable');
  });

  it('keeps link cancellation inside the active text edit', () => {
    const { button, stage, setContent } = editor();
    const heading = stage.getByText('Bookings');

    fireEvent.doubleClick(heading);
    fireEvent.click(button('Insert link'));
    const link = screen.getByRole('textbox', { name: 'Link URL' });

    fireEvent.keyDown(link, { key: 'Escape' });

    expect(screen.queryByRole('textbox', { name: 'Link URL' })).toBeNull();
    expect(heading.hasAttribute('contenteditable')).toBe(true);
    expect(setContent).not.toHaveBeenCalled();
  });

  it('saves the chosen font and the updated element together, with one undo', () => {
    const { button, stage, setContent, update } = editor();

    fireEvent.click(stage.getByText('Bookings'));
    fireEvent.click(button('Inspect'));
    const fonts = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Font' });

    expect(within(fonts).getAllByRole('option', { name: 'Inter' })).toHaveLength(1);

    fireEvent.change(fonts, { target: { value: 'Manrope' } });

    expect(setContent).toHaveBeenCalledOnce();

    const saved = setContent.mock.calls[0][0];

    expect(saved.slides[0].html).toContain('Manrope');
    expect(saved.faces?.manrope.family).toBe('Manrope');

    update(saved, 2, 'person');
    fireEvent.click(button('Undo'));

    expect(setContent.mock.lastCall?.[0].slides[0].html).not.toContain('Manrope');
    expect(button('Undo').disabled).toBe(true);
  });

  it('lets the owner describe the change before the inspector sends anything', () => {
    const { stage, button, askAgent, focusComposer } = editor();

    fireEvent.click(stage.getByText('Bookings'));
    fireEvent.click(button('Inspect'));

    const panel = within(screen.getByLabelText('Slide inspector'));

    fireEvent.click(panel.getByRole('button', { name: 'Ask agent about this heading' }));

    expect(focusComposer).toHaveBeenCalledOnce();
    expect(askAgent).not.toHaveBeenCalled();
  });

  it('passes a precise selection to chat and waits for a prompt', () => {
    const { stage, setPanelContext, button, askAgent, focusComposer } = editor();

    fireEvent.click(stage.getByText('Bookings'));
    fireEvent.click(button('Ask agent about this heading'));

    expect(focusComposer).toHaveBeenCalledOnce();

    const context = setPanelContext.mock.lastCall?.[0];

    expect(context.label).toBe('Slide 1 › heading');
    expect(context.selection).toContain('slideId: story');
    expect(context.selection).toContain('selected <h2> at path 0');
    expect(context.selection).toContain('Bookings');
    expect(context.selection).not.toContain('Private cue');

    fireEvent.keyDown(window, { key: "'", ctrlKey: true });

    expect(focusComposer).toHaveBeenCalledTimes(2);
    expect(askAgent).not.toHaveBeenCalled();
  });

  it('undoes a complete agent revision, skips partial writes and preserves a prior manual edit', () => {
    const { stage, button, setContent, update } = editor();
    const metric = stage.getByText('42%');

    fireEvent.doubleClick(metric);
    metric.textContent = '43%';
    fireEvent.blur(metric);

    const manual = setContent.mock.calls[0][0];

    update(manual, 1);
    update(manual, 2, 'person');
    update(deck('Part'), 2, 'agent', true);
    update(deck('Partial'), 2, 'agent', true);
    update(deck('45%'), 3);

    expect(button('Undo').title).toBe('Undo agent edit');

    fireEvent.click(button('Undo'));

    expect(setContent.mock.lastCall?.[0].slides).toEqual(manual.slides);

    update(manual, 4, 'person');

    expect(button('Redo').title).toBe('Redo agent edit');

    fireEvent.click(button('Redo'));

    expect(setContent.mock.lastCall?.[0].slides).toEqual(deck('45%').slides);

    update(deck('45%'), 5, 'person');
    fireEvent.click(button('Undo'));
    update(manual, 6, 'person');
    fireEvent.click(button('Undo'));

    expect(setContent.mock.lastCall?.[0].slides).toEqual(deck('42%').slides);
  });

  it('does not restore an empty initial draft or an interrupted preview', () => {
    const { update, button } = editor(deck('draft'), 0);

    update(deck('42%'), 1);
    update(deck('in progress'), 1, 'agent', true);
    update(deck('42%'), 1);
    update(deck('42%'), 2);

    expect(button('Undo').disabled).toBe(true);
  });

  it('cannot redo over newer edits or undo across missing revisions', () => {
    const { update, button } = editor();

    update(deck('43%'), 2);
    fireEvent.click(button('Undo'));
    update(deck('42%'), 3, 'person');

    expect(button('Redo').disabled).toBe(false);

    update(deck('44%'), 4);

    expect(button('Redo').disabled).toBe(true);

    update(deck('45%'), 6);

    expect(button('Undo').disabled).toBe(true);

    update(deck('46%'), 7);
    update(deck('47%'), 8, 'person');

    expect(button('Undo').disabled).toBe(true);
  });

  it('selects a link placed directly on the slide', () => {
    const linked = {
      ...deck('42%'),
      slides: [
        {
          id: 's1',
          html: '<section id="s1"><h2>Title</h2><a href="https://example.com" style="position:absolute;left:40px;top:400px">Book a demo</a></section>',
        },
      ],
    };

    const { stage, setPanelContext } = editor(linked);

    fireEvent.click(stage.getByText('Title'));
    fireEvent.click(stage.getByText('Book a demo'));

    expect(setPanelContext.mock.lastCall?.[0].selection).toContain('Book a demo');
  });

  it('finishes the text edit on Escape from the formatting toolbar', () => {
    const { stage, setContent } = editor();
    const heading = stage.getByText('Bookings');

    fireEvent.doubleClick(heading);
    heading.textContent = 'New title';

    const bold = screen.getByTitle(/^Bold/);

    bold.focus();
    fireEvent.keyDown(bold, { key: 'Escape' });

    expect(heading.hasAttribute('contenteditable')).toBe(false);
    expect(setContent).toHaveBeenCalledOnce();
  });

  it('returns to the slide the agent changed when undoing its edit', () => {
    const { button, container, setContent, update } = editor();
    const changed = {
      ...deck('42%'),
      slides: [
        deck('42%').slides[0],
        { id: 'close', html: '<section id="close"><h2>Approved</h2></section>' },
      ],
    };

    update(changed, 2);
    fireEvent.click(button('Undo'));

    expect(setContent.mock.lastCall?.[0].slides).toEqual(deck('42%').slides);
    expect(container.querySelector('[aria-current="true"]')?.getAttribute('aria-label')).toMatch(
      /^Slide 2/,
    );
  });

  function dragData(data: Record<string, string> = {}) {
    return {
      getData: (type: string) => data[type] ?? '',
      setData: (type: string, value: string) => {
        data[type] = value;
      },
    };
  }

  it('moves a slide only for a drag that reaches another slide', () => {
    const { setContent } = editor();
    const slides = screen.getAllByRole('button', { name: /^Slide \d/ });

    fireEvent.dragStart(slides[0], { dataTransfer: dragData() });
    fireEvent.drop(slides[1], { dataTransfer: dragData({ 'text/plain': '0' }) });

    expect(setContent).not.toHaveBeenCalled();

    const dataTransfer = dragData();

    fireEvent.dragStart(slides[0], { dataTransfer });
    fireEvent.drop(slides[1], { dataTransfer });

    expect(setContent.mock.lastCall?.[0].slides.map(({ id }) => id)).toEqual(['close', 'story']);
  });

  it('saves where a dragged element was dropped', () => {
    const { stage, setContent } = editor();
    const heading = stage.getByText('Bookings');

    fireEvent.click(heading);
    fireEvent.mouseDown(heading, { clientX: 0, clientY: 0 });
    fireEvent.mouseMove(window, { altKey: true, clientX: 20, clientY: 10 });
    fireEvent.mouseUp(window);
    fireEvent.mouseMove(window, { clientX: 90, clientY: 90 });

    expect(setContent).toHaveBeenCalledOnce();
    expect(setContent.mock.calls[0][0].slides[0].html).toContain(
      'transform: translate(40px, 20px)',
    );
  });

  it.each(['Resize se', 'Rotate element'])('changes nothing on a click on %s', (name) => {
    const { stage, button, setContent } = editor();

    fireEvent.click(stage.getByText('Bookings'));
    fireEvent.mouseDown(button(name), { clientX: 50, clientY: 50 });
    fireEvent.mouseMove(window, { clientX: 50, clientY: 50 });
    fireEvent.mouseUp(window);

    expect(setContent).not.toHaveBeenCalled();
  });

  it('aligns an element to the slide margin', () => {
    const { stage, button, setContent } = editor();

    fireEvent.click(stage.getByText('Bookings'));
    fireEvent.click(button('Inspect'));
    fireEvent.click(button('Left'));

    expect(setContent.mock.lastCall?.[0].slides[0].html).toContain('left: 128px');
  });

  it('lets a locked element be unlocked but not changed', () => {
    const locked = deck('42%');

    locked.slides[0].html = locked.slides[0].html.replace('<h2>', '<h2 data-locked>');

    const { stage, button } = editor(locked);

    fireEvent.click(stage.getByText('Bookings'));
    fireEvent.click(button('Inspect'));

    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Font' }).disabled).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Size (px)').disabled).toBe(true);
    expect(button('Front').disabled).toBe(true);
    expect(button('Unlock element').disabled).toBe(false);
  });
});
