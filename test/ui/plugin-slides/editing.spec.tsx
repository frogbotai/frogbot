import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SlidesArtifact } from '../../../packages/plugins/plugin-slides/src/client/SlidesArtifact';
import { slidesArtifact, type SlidesDeck } from '../../../packages/plugins/plugin-slides/src/index';
import { isSlideSkipped } from '../../../packages/plugins/plugin-slides/src/schema';

function setup({ readOnly = false, locked = false, skipped = false } = {}) {
  const content = slidesArtifact.defaultContent();
  const setContent = vi.fn<(deck: SlidesDeck) => void>();

  content.slides = [
    {
      id: 'opening',
      html: `<section id="opening"><div${locked ? ' data-locked' : ''}><h1>Quarterly review</h1></div><aside>Private notes</aside></section>`,
    },
    { id: 'end', html: '<section id="end"><h1>Thank you</h1></section>' },
  ];

  if (skipped) {
    content.slides[0].html = content.slides[0].html.replace('id="opening"', 'id="opening" hidden');
    content.slides[1].skipped = true;
  }

  const { container } = render(
    <SlidesArtifact
      artifact={{ id: '42', kind: 'slides', title: 'Review', revision: 1, updatedBy: 'agent' }}
      content={content}
      readOnly={readOnly}
      setActions={vi.fn()}
      setContent={setContent}
      setPanelContext={vi.fn()}
      status="idle"
      streaming={false}
    />,
  );

  const stage = container.querySelector<HTMLElement>('.fb-slides-stage-frame')!;
  const heading = within(stage).getByText('Quarterly review');

  return { container, setContent, heading, stage };
}

describe('Editing a deck', () => {
  it('creates fresh valid decks for Drive using the same layout as the editor', () => {
    const deck = slidesArtifact.defaultContent();
    const next = slidesArtifact.defaultContent();

    expect(slidesArtifact.content.safeParse(deck).success).toBe(true);
    expect(deck.slides).not.toBe(next.slides);
    expect(deck.cover).toBe(deck.slides[0].id);
  });

  it('preserves words and a size change in a single edit when leaving the slide', () => {
    const { setContent, heading } = setup();

    fireEvent.doubleClick(heading);

    expect(heading.getAttribute('contenteditable')).toBe('true');

    heading.textContent = 'Spring review';
    fireEvent.click(screen.getByTitle('Bigger text'));
    fireEvent.blur(heading, { relatedTarget: screen.getByRole('button', { name: /^Slide 2,/ }) });

    expect(setContent).toHaveBeenCalledTimes(1);

    const saved = setContent.mock.calls[0][0];

    expect(saved.slides[0].html).toContain('Spring review');
    expect(saved.slides[0].html).toContain('font-size:');
    expect(saved.slides[0].html).toContain('<aside>Private notes</aside>');
    expect(saved.slides[0].html).not.toContain('contenteditable');
  });

  it('leaves the undo stack alone when the text did not change', () => {
    const { setContent, heading } = setup();

    fireEvent.doubleClick(heading);
    fireEvent.blur(heading);

    expect(setContent).not.toHaveBeenCalled();
  });

  it('restores a slide imported with hidden markup when every slide was skipped', () => {
    const { setContent } = setup({ skipped: true });

    fireEvent.click(screen.getByRole('button', { name: 'Show slide 1' }));

    const slides = setContent.mock.calls[0][0].slides;

    expect(isSlideSkipped(slides[0])).toBe(false);
    expect(isSlideSkipped(slides[1])).toBe(true);
    expect(
      isSlideSkipped({ html: '<section aria-hidden="false" title="never hidden here">' }),
    ).toBe(false);
  });

  it('keeps text within a locked group out of edit mode', () => {
    const { heading } = setup({ locked: true });

    fireEvent.doubleClick(heading);

    expect(heading.hasAttribute('contenteditable')).toBe(false);
  });

  it('allows viewers to browse without editing or implying that an agent is writing', () => {
    const { heading, stage, setContent } = setup({ readOnly: true });

    fireEvent.doubleClick(heading);

    expect(heading.hasAttribute('contenteditable')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Add slide' })).toBeNull();
    expect(screen.queryByRole('toolbar', { name: 'Insert elements' })).toBeNull();
    expect(screen.queryByText(/Agent is adding/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Slide 2,/ }));

    expect(within(stage).getByText('Thank you')).toBeTruthy();
    expect(setContent).not.toHaveBeenCalled();
  });

  it('adds a picture above the speaker notes, with its file name as the description', async () => {
    const { container, setContent } = setup();
    const picture = new File(['x'], 'a "b".png', { type: 'image/png' });

    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [picture] },
    });

    await vi.waitFor(() => expect(setContent).toHaveBeenCalledOnce());

    const { html } = setContent.mock.calls[0][0].slides[0];
    const { body } = new DOMParser().parseFromString(html, 'text/html');

    expect(body.querySelector('img + aside')).not.toBeNull();
    expect(body.querySelector('img')?.alt).toBe('a "b".png');
  });
});
