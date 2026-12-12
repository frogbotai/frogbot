import { readFileSync } from 'node:fs';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Markdown } from '../../../../packages/ui/src/chat/markdown';

describe('Markdown', () => {
  it('renders its exact BEM inventory', () => {
    const { container } = render(
      <Markdown>{`# h1
## h2
### h3
#### h4
##### h5
###### h6

Paragraph with **strong**, *emphasis*, ~~removed~~, [link](https://example.com), and \`code\`.

> quote

1. ordered

- unordered

---

| A | B |
| - | - |
| 1 | 2 |`}</Markdown>,
    );

    const inventory = new Set(
      Array.from<Element>(container.querySelectorAll('[class]')).map(
        (element) => element.className,
      ),
    );

    expect([...inventory].sort()).toEqual(
      [
        'fb-markdown',
        'fb-markdown__blockquote',
        'fb-markdown__emphasis',
        'fb-markdown__heading-1',
        'fb-markdown__heading-2',
        'fb-markdown__heading-3',
        'fb-markdown__heading-4',
        'fb-markdown__heading-5',
        'fb-markdown__heading-6',
        'fb-markdown__inline-code',
        'fb-markdown__link',
        'fb-markdown__list-item',
        'fb-markdown__ordered-list',
        'fb-markdown__paragraph',
        'fb-markdown__rule',
        'fb-markdown__strikethrough',
        'fb-markdown__strong',
        'fb-markdown__table',
        'fb-markdown__table-cell',
        'fb-markdown__table-container',
        'fb-markdown__table-head',
        'fb-markdown__table-header',
        'fb-markdown__table-row',
        'fb-markdown__unordered-list',
      ].sort(),
    );
  });

  it('renders basic formatting and blocks raw HTML', () => {
    const { container } = render(
      <Markdown>{'## Title\n\n**bold** `code` <script>alert(1)</script>'}</Markdown>,
    );

    expect(screen.getByRole('heading', { name: 'Title' })).toBeTruthy();
    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText(/<script>/)).toBeTruthy();
  });

  it('rejects unsafe link protocols', () => {
    const { container } = render(
      <Markdown>{'[bad](javascript:alert) [good](https://example.com)'}</Markdown>,
    );

    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'good' }).getAttribute('href')).toBe(
      'https://example.com',
    );
  });

  it('renders ordered lists', () => {
    const { container } = render(<Markdown>{'1. one\n2. two'}</Markdown>);
    const list = container.querySelector('ol');

    expect(list?.className).toBe('fb-markdown__ordered-list');
    expect(list?.querySelectorAll(':scope > li')).toHaveLength(2);
  });

  it('renders nested lists', () => {
    const { container } = render(<Markdown>{'- outer\n  - inner'}</Markdown>);

    expect(container.querySelector('li > ul')).not.toBeNull();
  });

  it('renders blockquotes', () => {
    const { container } = render(<Markdown>{'> quoted'}</Markdown>);
    const blockquote = container.querySelector('blockquote');

    expect(blockquote?.className).toBe('fb-markdown__blockquote');
    expect(blockquote?.textContent).not.toContain('>');
  });

  it('renders GFM tables', () => {
    const { container } = render(<Markdown>{'| A | B |\n| - | - |\n| 1 | 2 |'}</Markdown>);
    const table = container.querySelector('table');

    expect(table?.querySelector('thead')).not.toBeNull();
    expect(table?.querySelectorAll('th')).toHaveLength(2);
    expect(table?.parentElement?.className).toBe('fb-markdown__table-container');
  });

  it('shows <br> in a table cell as a line break, and as text in code or outside a table', () => {
    const { container } = render(
      <Markdown>{'| A | B |\n| - | - |\n| one<br>two | `x<br>y` |\n\nplain <br> text'}</Markdown>,
    );

    const [first, second] = container.querySelectorAll('td');

    expect(first?.querySelector('br')).not.toBeNull();
    expect(first?.textContent).not.toContain('<br>');
    expect(second?.querySelector('br')).toBeNull();
    expect(second?.textContent).toBe('x<br>y');
    expect(screen.getByText(/plain <br> text/)).toBeTruthy();
  });

  it('renders horizontal rules', () => {
    const { container } = render(<Markdown>---</Markdown>);

    expect(container.querySelector('hr')?.className).toBe('fb-markdown__rule');
  });

  it('renders strikethrough', () => {
    const { container } = render(<Markdown>~~removed~~</Markdown>);

    expect(container.querySelector('.fb-markdown__strikethrough')?.textContent).toBe('removed');
  });

  it('renders h4 through h6 typography', () => {
    render(<Markdown>{'#### h4\n\n##### h5\n\n###### h6'}</Markdown>);

    expect(screen.getByRole('heading', { level: 4 }).className).toBe('fb-markdown__heading-4');
    expect(screen.getByRole('heading', { level: 5 }).className).toBe('fb-markdown__heading-5');
    expect(screen.getByRole('heading', { level: 6 }).className).toBe('fb-markdown__heading-6');
  });

  it('rejects data link protocols', () => {
    const { container } = render(<Markdown>{'[bad](data:text/html,hello)'}</Markdown>);

    expect(container.querySelector('a')).toBeNull();
  });

  it('renders safe links with Firmware typography', () => {
    render(<Markdown>{'[safe](https://example.com)'}</Markdown>);
    const link = screen.getByRole('link', { name: 'safe' });

    expect(link.className).toBe('fb-markdown__link');
  });

  it('renders inline code without a code block wrapper', () => {
    const { container } = render(<Markdown>{'Use `x` here'}</Markdown>);

    expect(container.querySelector('pre')).toBeNull();
    expect(container.querySelector('code')?.className).toBe('fb-markdown__inline-code');
  });

  it('preserves plain text line breaks', () => {
    const { container } = render(<Markdown>{'first\nsecond'}</Markdown>);

    expect(container.querySelector('br')).not.toBeNull();
  });

  it('keeps finished blocks’ DOM nodes as a reply grows', () => {
    let text = 'First paragraph.';

    const { container, rerender } = render(<Markdown>{text}</Markdown>);

    const first = container.querySelector('p');

    for (const chunk of ['\n\nSecond', ' paragraph.\n\n- a list', '\n- item\n\n```js\nconst x']) {
      text += chunk;
      rerender(<Markdown>{text}</Markdown>);
    }

    expect(container.querySelector('p')).toBe(first);
    expect(container.querySelectorAll('p')).toHaveLength(2);
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.textContent).toContain('const x');
  });

  it('resolves a reference link defined in another block', () => {
    render(
      <Markdown>{'See [the docs][docs].\n\nMore text.\n\n[docs]: https://example.com'}</Markdown>,
    );

    expect(screen.getByRole('link', { name: 'the docs' }).getAttribute('href')).toBe(
      'https://example.com',
    );
  });

  it('resolves a footnote defined in another block', () => {
    const { container } = render(
      <Markdown>{'Text with a note[^1].\n\nMore text.\n\n[^1]: The note.'}</Markdown>,
    );

    expect(container.textContent).not.toContain('[^1]');
    expect(container.querySelector('[data-footnotes] li')?.textContent).toContain('The note.');
  });

  it('renders loose lists and indented continuations as one list', () => {
    const { container } = render(
      <Markdown>{'- one\n\n  still one\n\n- two\n\n| A |\n| - |\n| 1 |'}</Markdown>,
    );

    expect(container.querySelectorAll('ul')).toHaveLength(1);
    expect(container.querySelectorAll('ul > li')).toHaveLength(2);
    expect(container.querySelector('li')?.textContent).toContain('still one');
    expect(container.querySelector('table')).not.toBeNull();
  });

  it('gives links at least 4.5:1 contrast on the dark background', () => {
    const css = readFileSync('packages/ui/src/chat/markdown.css', 'utf8');
    const dark = /\[data-theme="dark"\] \.fb-markdown__link \{\s*color: (#[0-9a-f]{6});/i.exec(
      css,
    )?.[1];

    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const channel = Number.parseInt(hex.slice(at, at + 2), 16) / 255;

        return channel <= 0.039_28 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });

      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    expect(dark).toBeDefined();
    expect((luminance(dark!) + 0.05) / (luminance('#090e1b') + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it('marks short and long table cells so short values stay on one line', () => {
    const long = 'Beta outreach to ten design partners before the pilot';
    const { container } = render(
      <Markdown>{`| Task | Due |\n| --- | ---: |\n| ${long} | Jan 14 |`}</Markdown>,
    );

    expect(screen.getByText(long).hasAttribute('data-long')).toBe(true);
    expect(screen.getByText('Jan 14').hasAttribute('data-short')).toBe(true);
    expect(screen.getByText('Due').hasAttribute('data-short')).toBe(true);
    expect(container.querySelector('.fb-markdown__table-container[data-more-end]')).toBeNull();
  });
});
