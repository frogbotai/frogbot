import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { markUntitled } from '../../../../../packages/ui/src/admin/views/List/grid/untitledLink.js';

const empty = (
  <span className="empty-cell">
    <span aria-hidden="true">—</span>
    <span className="sr-only">No Title</span>
  </span>
);

function lead({ children, title = true }: { children: ReactNode; title?: boolean }) {
  const { container } = render(
    <table>
      <tbody>
        <tr data-id="42">
          <td
            className="cell--linked"
            data-phone-title=""
            {...(title ? { 'data-title-cell': '' } : {})}
          >
            <a href="/collections/updates/42">{children}</a>
          </td>
        </tr>
      </tbody>
    </table>,
  );

  const row = container.querySelector('tr') as HTMLTableRowElement;

  markUntitled(row, 'Untitled');

  return row.querySelector('[data-untitled]')?.getAttribute('data-untitled');
}

describe('markUntitled', () => {
  it('names an empty title link "Untitled" with its id', () => {
    expect(lead({ children: empty })).toBe('Untitled - ID: 42');
  });

  it('names an empty link in another column by its id alone, not "Untitled"', () => {
    expect(lead({ children: empty, title: false })).toBe('ID: 42');
  });

  it('names an empty title link in a column that is not first', () => {
    const { container } = render(
      <table>
        <tbody>
          <tr data-id="42">
            <td className="cell--linked">
              <a href="/collections/updates/42">Todo</a>
            </td>
            <td data-phone-title="" data-title-cell="">
              <a className="fb-title-link" href="/collections/updates/42">
                {empty}
              </a>
            </td>
          </tr>
        </tbody>
      </table>,
    );

    markUntitled(container.querySelector('tr') as HTMLTableRowElement, 'Untitled');

    expect(container.querySelector('.fb-title-link')?.getAttribute('data-untitled')).toBe(
      'Untitled - ID: 42',
    );
  });

  it('treats a title of only spaces as empty', () => {
    expect(lead({ children: '   ' })).toBe('Untitled - ID: 42');
  });

  it('leaves a link with text alone', () => {
    expect(lead({ children: 'Week 6: redirects plan' })).toBeUndefined();
  });

  it('drops the label once the record gets a title', () => {
    const { container } = render(
      <table>
        <tbody>
          <tr data-id="42">
            <td className="cell--linked" data-phone-title="" data-title-cell="">
              <a href="/collections/updates/42">{empty}</a>
            </td>
          </tr>
        </tbody>
      </table>,
    );

    const row = container.querySelector('tr') as HTMLTableRowElement;
    const link = row.querySelector('a') as HTMLAnchorElement;

    markUntitled(row, 'Untitled');

    expect(link.dataset.untitled).toBe('Untitled - ID: 42');

    link.textContent = 'Week 6: redirects plan';
    markUntitled(row, 'Untitled');

    expect(link.dataset.untitled).toBeUndefined();
  });
});
