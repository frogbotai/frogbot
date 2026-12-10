import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const windowInfo = { small: false };

vi.mock('@payloadcms/ui', () => ({
  ChevronIcon: () => <span />,
  Popup: ({ button, buttonAriaLabel }: { button: ReactNode; buttonAriaLabel?: string }) => (
    <span aria-label={buttonAriaLabel} data-popup="">
      {button}
    </span>
  ),
  PopupList: {
    Button: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    ButtonGroup: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    Divider: () => <hr />,
  },
  usePreferences: () => ({ setPreference: vi.fn() }),
  useRouter: () => ({ push: vi.fn() }),
  useRouteTransition: () => ({ startRouteTransition: vi.fn() }),
  useWindowInfo: () => ({ breakpoints: { s: windowInfo.small } }),
}));

const { ViewTabs } =
  await import('../../../../../packages/ui/src/admin/elements/ViewTabs/index.client.js');

const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
let rowWidth = 1000;

class FakeResizeObserver {
  entry: { callback: ResizeObserverCallback; targets: Element[] };
  constructor(callback: ResizeObserverCallback) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }

  disconnect() {
    this.entry.targets = [];
  }

  observe(target: Element) {
    this.entry.targets.push(target);
  }

  unobserve() {}
}

const resizeRow = (width: number) => {
  rowWidth = width;

  act(() => {
    for (const { callback, targets } of observers) {
      if (targets.some((target) => target.isConnected)) callback([], {} as ResizeObserver);
    }
  });
};

const tabs = ['List', 'Board', 'Calendar', 'Timeline', 'Gallery'].map((label, index) => ({
  active: index === 0,
  href: `/collections/tasks/${label.toLowerCase()}`,
  label,
  slug: label.toLowerCase(),
}));

const shownLinks = () => screen.getAllByRole('link').map((link) => link.textContent);

beforeEach(() => {
  observers.length = 0;
  rowWidth = 1000;
  windowInfo.small = false;
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const width = this.hasAttribute('data-measure-tab')
      ? 100
      : this.hasAttribute('data-measure-more')
        ? 60
        : 0;

    return { bottom: 0, height: 0, left: 0, right: width, top: 0, width, x: 0, y: 0 } as DOMRect;
  });

  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('fb-view-tabs__row') ? rowWidth : 0;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('view tab overflow across the small breakpoint', () => {
  it('measures the row after the window grows from a phone to a desktop width', () => {
    windowInfo.small = true;
    rowWidth = 300;
    const { rerender } = render(<ViewTabs collectionSlug="tasks" tabs={tabs} />);
    windowInfo.small = false;
    rerender(<ViewTabs collectionSlug="tasks" tabs={tabs} />);

    expect(shownLinks()).toEqual(['List', 'Board']);
    expect(screen.getByText('3 more')).toBeTruthy();
  });

  it('keeps reacting to resizes after a trip through the phone menu', () => {
    const { rerender } = render(<ViewTabs collectionSlug="tasks" tabs={tabs} />);
    windowInfo.small = true;
    rerender(<ViewTabs collectionSlug="tasks" tabs={tabs} />);
    windowInfo.small = false;
    rerender(<ViewTabs collectionSlug="tasks" tabs={tabs} />);
    resizeRow(300);

    expect(shownLinks()).toEqual(['List', 'Board']);
    expect(screen.getByText('3 more')).toBeTruthy();
  });
});
