import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { containsPage, useActiveLink } from '../../../../packages/ui/src/nav/activeLink';

type TestLink = { exact?: boolean; path: string };

const trim = (value: string) => {
  const path = value.replace(/[?#].*$/, '');

  return path.length > 1 ? path.replace(/\/+$/, '') : path;
};

function mostSpecific(links: TestLink[], currentPath: string): number[] {
  const matches = links
    .map((link, index) => ({ ...link, index }))
    .filter(({ exact, path }) => containsPage(currentPath, path, exact))
    .sort((a, b) => trim(b.path).length - trim(a.path).length || a.index - b.index);

  return matches.slice(0, 1).map(({ index }) => index);
}

function Item({ currentPath, link }: { currentPath: string; link: TestLink }) {
  return <i data-active={useActiveLink(link.path, currentPath, { exact: link.exact })} />;
}

function Items({ currentPath, links }: { currentPath: string; links: TestLink[] }) {
  return links.map((link, index) => <Item currentPath={currentPath} key={index} link={link} />);
}

const highlighted = (container: HTMLElement) =>
  [...container.children].flatMap((item, index) =>
    item.getAttribute('data-active') === 'true' ? [index] : [],
  );

describe('useActiveLink', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('highlights the most specific link as the page and the links change', () => {
    const home = { exact: true, path: '/admin' };
    const tasks = { path: '/admin/collections/tasks' };
    const done = { path: '/admin/collections/tasks/done/' };
    const taskNotes = { path: '/admin/collections/tasks-notes' };
    const links = [home, tasks, done, taskNotes];
    const { container, rerender } = render(<Items currentPath="/admin" links={links} />);

    const shows = (currentPath: string, shown: TestLink[]) => {
      rerender(<Items currentPath={currentPath} links={shown} />);

      expect(highlighted(container)).toEqual(mostSpecific(shown, currentPath));

      return highlighted(container);
    };

    expect(highlighted(container)).toEqual([0]);
    expect(shows('/admin/?tab=1', links)).toEqual([0]);
    expect(shows('/admin/settings', links)).toEqual([]);
    expect(shows('/admin/collections/tasks/7?view=board', links)).toEqual([1]);
    expect(shows('/admin/collections/tasks/done#top', links)).toEqual([2]);
    expect(shows('/admin/collections/tasks/done#top', [home, tasks])).toEqual([1]);
    expect(shows('/admin/collections/tasks/done#top', links)).toEqual([2]);
    expect(shows('/admin/collections/tasks-notes/', links)).toEqual([3]);
    expect(shows('/admin', links)).toEqual([0]);
  });

  it('looks through the links once per change, not once per link per change', () => {
    const links = Array.from({ length: 40 }, (_, index) => ({ path: `/collections/c${index}` }));
    const { container, rerender } = render(
      <Items currentPath="/collections/c3" key="before" links={links} />,
    );

    const split = vi.spyOn(String.prototype, 'split');

    rerender(<Items currentPath="/collections/c7" key="after" links={links} />);

    const pathsRead = split.mock.calls.filter(([by]) => String(by) === '/[?#]/').length;

    split.mockRestore();

    expect(highlighted(container)).toEqual([7]);
    expect(pathsRead).toBeGreaterThan(0);
    expect(pathsRead).toBeLessThan(links.length * links.length * 4);
  });
});
