import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkingIndicator } from '../../../../packages/ui/src/chat/working';

describe('WorkingIndicator', () => {
  it('keeps its row when idle, the logo hidden from screen readers and nothing to announce', () => {
    const { container } = render(<WorkingIndicator active={false} />);

    const row = container.firstElementChild!;

    expect(row.className).toBe('fb-working');
    expect(row.hasAttribute('aria-hidden')).toBe(false);
    expect(row.querySelector('.fb-working__logo')?.getAttribute('aria-hidden')).toBe('true');
    expect(row.hasAttribute('data-active')).toBe(false);
    expect(row.querySelector('[role=status]')?.textContent).toBe('');
    expect(row.querySelector('.fb-working__logo svg')).not.toBeNull();
  });

  it('keeps one exposed status node and inserts Working into it when a run starts', () => {
    const { container, rerender } = render(<WorkingIndicator active={false} />);

    const status = container.querySelector('[role=status]')!;

    expect(status.closest('[aria-hidden]')).toBeNull();

    rerender(<WorkingIndicator active />);

    expect(container.querySelector('[role=status]')).toBe(status);
    expect(status.closest('[aria-hidden]')).toBeNull();
    expect(status.textContent).toBe('Working');

    rerender(<WorkingIndicator active={false} />);

    expect(status.textContent).toBe('');
  });

  it('announces Working once while active, with the logo itself hidden', () => {
    const { container, rerender } = render(<WorkingIndicator active />);

    const row = container.firstElementChild!;
    const status = row.querySelector('[role=status]')!;

    expect(row.hasAttribute('aria-hidden')).toBe(false);
    expect(row.hasAttribute('data-active')).toBe(true);
    expect(status.textContent).toBe('Working');
    expect(row.querySelector('.fb-working__logo')?.getAttribute('aria-hidden')).toBe('true');

    rerender(<WorkingIndicator active />);

    expect(row.querySelector('[role=status]')).toBe(status);
  });

  it('renders no counter without a clock, as before', () => {
    const { container } = render(<WorkingIndicator active />);

    expect(container.querySelector('.fb-working__time')).toBeNull();
    expect(container.firstElementChild?.textContent).toBe('Working');
  });
});

describe('WorkingIndicator counter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => vi.useRealTimers());

  const time = (container: HTMLElement) => container.querySelector('.fb-working__time');
  const clock = (pausedMs = 0, hidden = false) => ({ startedAt: 0, pausedMs, hidden });

  it('shows 0s at once and ticks once a second through minutes and hours', () => {
    const { container } = render(<WorkingIndicator active clock={clock()} />);

    expect(time(container)?.textContent).toBe('0s');
    expect(time(container)?.getAttribute('aria-hidden')).toBe('true');
    expect(time(container)?.previousElementSibling?.className).toBe('fb-working__logo');

    act(() => {
      vi.advanceTimersByTime(999);
    });

    expect(time(container)?.textContent).toBe('0s');

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(time(container)?.textContent).toBe('1s');

    for (const [at, label] of [
      [59_000, '59s'],
      [60_000, '1m 0s'],
      [79_000, '1m 19s'],
      [3_605_000, '1h 0m 5s'],
    ] as const) {
      act(() => {
        vi.advanceTimersByTime(at - Date.now());
      });

      expect(time(container)?.textContent).toBe(label);
    }
  });

  it('keeps counting while hidden and shows the full age when it comes back', () => {
    const { container, rerender } = render(<WorkingIndicator active clock={clock()} />);

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    rerender(<WorkingIndicator active clock={clock(0, true)} />);

    expect(time(container)).toBeNull();
    expect(container.querySelector('[role=status]')?.textContent).toBe('Working');

    act(() => {
      vi.advanceTimersByTime(7500);
    });

    rerender(<WorkingIndicator active clock={clock()} />);

    expect(time(container)?.textContent).toBe('12s');

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(time(container)?.textContent).toBe('13s');
  });

  it('leaves paused time out, and shows nothing once the turn is over', () => {
    const { container, rerender } = render(<WorkingIndicator active clock={clock()} />);

    act(() => {
      vi.advanceTimersByTime(4000);
    });

    rerender(<WorkingIndicator active={false} />);

    expect(time(container)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });

    rerender(<WorkingIndicator active clock={clock(30_000)} />);

    expect(time(container)?.textContent).toBe('4s');

    rerender(<WorkingIndicator active={false} clock={clock(30_000)} />);

    expect(time(container)).toBeNull();
    expect(container.firstElementChild?.textContent).toBe('');
  });

  it('announces Working once and never the ticks', () => {
    const { container } = render(<WorkingIndicator active clock={clock()} />);
    const status = container.querySelector('[role=status]')!;

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(status.textContent).toBe('Working');
    expect(status.contains(time(container))).toBe(false);
  });
});
