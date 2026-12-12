import { render, screen } from '@testing-library/react';
import type { ReasoningUIPart } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReasoningPart } from '../../../../packages/ui/src/chat/reasoning-part';

const part = (state: ReasoningUIPart['state']): ReasoningUIPart => ({
  type: 'reasoning',
  text: 'Work',
  state,
});

describe('ReasoningPart', () => {
  it('starts closed, with a Thinking shimmer and then Thought', () => {
    const { container, rerender } = render(<ReasoningPart part={part('streaming')} />);

    const details = container.querySelector('details');

    expect(details?.className).toBe('fb-reasoning-part');
    expect(details?.open).toBe(false);
    expect(screen.getByText('Thinking').className).toBe('fb-thinking');
    expect(screen.getByText('Work').closest('.fb-markdown')?.parentElement?.className).toBe(
      'fb-reasoning-part__content',
    );

    rerender(<ReasoningPart part={part('done')} />);

    expect(details?.open).toBe(false);
    expect(screen.queryByText('Thinking')).toBeNull();
    expect(screen.getByText('Thought').className).toBe('fb-reasoning-part__summary');
  });

  describe('duration', () => {
    afterEach(() => vi.useRealTimers());

    it('reads Thought for 8s once a part it saw live finishes 8 seconds later', () => {
      vi.useFakeTimers();
      vi.setSystemTime(0);

      const { rerender } = render(<ReasoningPart part={part('streaming')} />);

      vi.setSystemTime(8_400);
      rerender(<ReasoningPart part={part('done')} />);

      expect(screen.getByText('Thought for 8s')).toBeTruthy();

      vi.setSystemTime(20_000);
      rerender(<ReasoningPart part={{ ...part('done'), text: 'Work, revised' }} />);

      expect(screen.getByText('Thought for 8s')).toBeTruthy();
    });

    it.each([
      [2_960, 'Thought for 3s'],
      [4_990, 'Thought for 5s'],
      [5_499, 'Thought for 5s'],
      [300, 'Thought'],
      [499, 'Thought'],
      [500, 'Thought for 1s'],
      [60_000, 'Thought for 1m'],
      [79_400, 'Thought for 1m 19s'],
      [3_600_000, 'Thought for 1h'],
      [3_905_000, 'Thought for 1h 5m'],
    ])('reads a %i ms burst as %s', (ms, label) => {
      vi.useFakeTimers();
      vi.setSystemTime(0);

      const { rerender } = render(<ReasoningPart part={part('streaming')} />);

      vi.setSystemTime(ms);
      rerender(<ReasoningPart part={part('done')} />);

      expect(screen.getByText(label)).toBeTruthy();
    });

    it('reads Thought for a part loaded already finished', () => {
      render(<ReasoningPart part={part('done')} />);

      expect(screen.getByText('Thought').className).toBe('fb-reasoning-part__summary');
    });
  });

  it('keeps the open or closed state the user chose when the stream ends', () => {
    const { container, rerender } = render(<ReasoningPart part={part('streaming')} />);

    const details = container.querySelector('details')!;

    details.open = true;
    rerender(<ReasoningPart part={part('done')} />);
    rerender(<ReasoningPart part={part('done')} />);

    expect(details.open).toBe(true);

    details.open = false;
    rerender(<ReasoningPart part={{ ...part('done'), text: 'Work, revised' }} />);

    expect(details.open).toBe(false);
  });

  it.each([
    ['empty', ''],
    ['whitespace-only', ' \n\t'],
  ])('renders nothing for a finished %s part', (_, text) => {
    const done = render(<ReasoningPart part={{ ...part('done'), text }} />);
    const stored = render(<ReasoningPart part={{ type: 'reasoning', text }} />);

    expect(done.container.querySelector('[data-part="reasoning"]')).toBeNull();
    expect(stored.container.querySelector('[data-part="reasoning"]')).toBeNull();
  });

  it('keeps the Thinking shimmer while an empty part streams', () => {
    const { container } = render(<ReasoningPart part={{ ...part('streaming'), text: '' }} />);

    expect(container.querySelector('[data-part="reasoning"]')).not.toBeNull();
    expect(screen.getByText('Thinking').className).toBe('fb-thinking');
  });
});
