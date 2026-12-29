import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SlidesArtifact } from '../../../packages/plugins/plugin-slides/src/client/SlidesArtifact';
import type { SlidesDeck } from '../../../packages/plugins/plugin-slides/src/index';
import type { ArtifactViewProps } from '../../../packages/ui/src/chat/artifacts/types';

type Watch = { callback: IntersectionObserverCallback; root?: unknown; target?: Element };

let watches: Watch[] = [];

function makeDeck(count: number, text = 'Slide'): SlidesDeck {
  return {
    v: 5,
    size: '16:9',
    slides: Array.from({ length: count }, (_, index) => ({
      id: `s${index + 1}`,
      html: `<section id="s${index + 1}"><h2>${text} ${index + 1}</h2></section>`,
    })),
  };
}

function props(content: SlidesDeck): ArtifactViewProps<SlidesDeck> {
  return {
    artifact: { id: '42', kind: 'slides', title: 'Deck', revision: 1, updatedBy: 'person' },
    content,
    setActions: vi.fn(),
    setContent: vi.fn(),
    setPanelContext: vi.fn(),
    status: 'idle',
    streaming: false,
  };
}

function list(name: 'Slides' | 'Slide grid') {
  return screen.getByRole(name === 'Slides' ? 'list' : 'region', { name });
}

function drawn(name: 'Slides' | 'Slide grid') {
  return Array.from(list(name).querySelectorAll('section'), (section) => section.id);
}

function scrollTo(name: 'Slides' | 'Slide grid', shown: number[]) {
  const items = Array.from(list(name).children);

  act(() => {
    for (const { callback, root, target } of [...watches]) {
      if (!target || root !== list(name)) continue;

      const index = items.findIndex((item) => item.contains(target));

      callback(
        [{ isIntersecting: shown.includes(index + 1), target } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    }
  });
}

describe('slide thumbnails', () => {
  beforeEach(() => {
    watches = [];

    vi.stubGlobal(
      'IntersectionObserver',
      class {
        watch: Watch;

        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          this.watch = { callback, root: options?.root };
          watches.push(this.watch);
        }

        disconnect() {
          watches = watches.filter((watch) => watch !== this.watch);
        }

        observe(target: Element) {
          this.watch.target = target;
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws a rail slide once it comes near, and keeps it when it scrolls away', () => {
    render(<SlidesArtifact {...props(makeDeck(30))} />);

    expect(screen.getAllByRole('button', { name: /^Slide \d+, Slide \d+$/ })).toHaveLength(30);
    expect(drawn('Slides')).toEqual([]);

    scrollTo('Slides', [1, 2, 3]);

    expect(drawn('Slides')).toEqual(['s1', 's2', 's3']);

    scrollTo('Slides', [29, 30]);

    expect(drawn('Slides')).toEqual(['s1', 's2', 's3', 's29', 's30']);
  });

  it('draws only the grid slides near the view', () => {
    render(<SlidesArtifact {...props(makeDeck(30))} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'View' }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Grid/ }));

    expect(screen.getAllByRole('button', { name: /^Open slide/ })).toHaveLength(30);

    scrollTo('Slide grid', [1, 2]);

    expect(drawn('Slide grid')).toEqual(['s1', 's2']);
  });

  it('shows the latest version of a slide that changed and moved while off screen', () => {
    const { rerender } = render(<SlidesArtifact {...props(makeDeck(5))} />);

    scrollTo('Slides', [1, 2]);

    const next = makeDeck(5, 'Edited');

    rerender(
      <SlidesArtifact
        {...props({ ...next, slides: [next.slides[4], ...next.slides.slice(0, 4)] })}
      />,
    );

    expect(drawn('Slides')).toEqual(['s1', 's2']);

    scrollTo('Slides', [1]);

    expect(drawn('Slides')).toEqual(['s5', 's1', 's2']);
    expect(list('Slides').querySelector('section')?.textContent).toBe('Edited 5');
  });

  it('draws every thumbnail where the browser cannot tell what is near', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<SlidesArtifact {...props(makeDeck(8))} />);

    expect(drawn('Slides')).toHaveLength(8);
  });
});
