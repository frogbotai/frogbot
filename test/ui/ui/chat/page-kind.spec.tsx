import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PageArtifact } from '../../../../packages/ui/src/chat/artifacts/page/page-artifact';
import {
  PAGE_CSP,
  PAGE_ERROR_LIMIT,
  PAGE_ERROR_MESSAGE,
  pageSrcdoc,
} from '../../../../packages/ui/src/chat/artifacts/page/page-document';

const artifact = {
  id: '7',
  kind: 'page',
  title: 'Calculator',
  revision: 2,
  updatedBy: 'agent' as const,
};

function props(overrides: Partial<Parameters<typeof PageArtifact>[0]> = {}) {
  return {
    artifact,
    content: '<h1>Sum</h1><script>document.title = "ran"</script>',
    setActions: vi.fn(),
    setContent: vi.fn(),
    setPanelContext: vi.fn(),
    streaming: false,
    ...overrides,
  };
}

function frame(): HTMLIFrameElement {
  const element = document.querySelector<HTMLIFrameElement>('iframe.fb-page__frame');

  if (!element) throw new Error('No page frame');

  return element;
}

function report(target: HTMLIFrameElement, message: string, source = target.contentWindow) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', { data: { type: PAGE_ERROR_MESSAGE, message }, source }),
    );
  });
}

describe('page kind', () => {
  it('runs the page in an opaque-origin sandbox with the zero-network CSP first', () => {
    render(<PageArtifact {...props()} />);

    const element = frame();
    const srcdoc = element.getAttribute('srcdoc') ?? '';

    expect(element.getAttribute('sandbox')).toBe('allow-scripts');
    expect(element.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(element.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(srcdoc.indexOf(`content="${PAGE_CSP}"`)).toBeGreaterThan(0);
    expect(srcdoc.indexOf('Content-Security-Policy')).toBeLessThan(srcdoc.indexOf('<h1>Sum'));
    expect(PAGE_CSP).toContain("default-src 'none'");
    expect(PAGE_CSP).not.toMatch(/connect-src|https?:/);
  });

  it('keeps scripts off while the agent streams, then turns them on', () => {
    const { rerender } = render(<PageArtifact {...props({ streaming: true })} />);

    expect(frame().getAttribute('sandbox')).toBe('');

    rerender(<PageArtifact {...props({ streaming: false })} />);

    expect(frame().getAttribute('sandbox')).toBe('allow-scripts');
  });

  it('makes the streaming preview inert, and leaves the live page interactive', () => {
    const html = '<a href="https://x.test">x</a>';

    expect(pageSrcdoc({ dark: false, html, preview: true, tokens: {} })).toContain('<body inert>');
    expect(pageSrcdoc({ dark: false, html, tokens: {} })).not.toContain('inert');
  });

  it('shows the fix bar for errors from its own frame only, and asks the agent', () => {
    const askAgent = vi.fn();

    render(<PageArtifact {...props({ askAgent })} />);

    report(frame(), 'spoofed', window);

    expect(screen.queryByRole('alert')).toBeNull();

    report(frame(), 'x is not defined');

    expect(screen.getByRole('alert').textContent).toContain('x is not defined');

    fireEvent.click(screen.getByRole('button', { name: 'Ask agent to fix' }));

    expect(askAgent).toHaveBeenCalledWith(expect.stringContaining('"Calculator"'));
    expect(askAgent.mock.calls[0]?.[0]).toContain('- x is not defined');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it(`keeps at most ${PAGE_ERROR_LIMIT} errors`, () => {
    const askAgent = vi.fn();

    render(<PageArtifact {...props({ askAgent })} />);

    for (let index = 0; index < 15; index += 1) report(frame(), `error ${index}`);

    expect(screen.getByRole('alert').textContent).toContain(`${PAGE_ERROR_LIMIT} errors`);

    fireEvent.click(screen.getByRole('button', { name: 'Ask agent to fix' }));

    expect(askAgent.mock.calls[0]?.[0]).not.toContain('error 10');
  });

  it('hides Ask agent to fix while the agent is busy', () => {
    render(<PageArtifact {...props()} />);

    report(frame(), 'boom');

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask agent to fix' })).toBeNull();
  });

  it('drops refreshes and base URLs, and injects the theme tokens', () => {
    const srcdoc = pageSrcdoc({
      dark: true,
      html: '<meta http-equiv="refresh" content="0;url=https://x.test"><base href="https://x.test/"><p>Hi</p>',
      tokens: { background: '#000', foreground: 'red;}body{x:y' },
    });

    expect(srcdoc).not.toContain('x.test');
    expect(srcdoc).toContain('color-scheme:dark');
    expect(srcdoc).toContain('--background:#000;');
    expect(srcdoc).toContain('--foreground:redbodyx:y;');
  });

  it.each([
    ['an entity-encoded "r"', '<meta http-equiv="&#114;efresh" content="0;url=https://x.test">'],
    ['an entity-encoded "f"', '<meta http-equiv="re&#x66;resh" content="0;url=https://x.test">'],
    [
      'a quoted ">" before http-equiv',
      '<meta data-x=">" http-equiv="refresh" content="0;url=https://x.test">',
    ],
    ['a quoted ">" in content first', '<meta content="0;url=https://x.test/>" http-equiv=refresh>'],
    [
      'a declarative shadow root',
      '<div><template shadowrootmode="open"><meta http-equiv="refresh" content="0;url=https://x.test"><base href="https://x.test/"></template></div>',
    ],
  ])('removes a <meta refresh> with %s', (_, meta) => {
    const srcdoc = pageSrcdoc({ dark: false, html: `<p>Hi</p>${meta}`, tokens: {} });
    const parsed = new DOMParser().parseFromString(srcdoc, 'text/html');
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll('*')).flatMap((element) => [
        element,
        ...(element instanceof HTMLTemplateElement ? all(element.content) : []),
      ]);

    const refreshes = all(parsed).filter(
      (element) =>
        element.localName === 'base' ||
        (element.localName === 'meta' &&
          element.getAttribute('http-equiv')?.trim().toLowerCase() === 'refresh'),
    );

    expect(refreshes.map((element) => element.outerHTML)).toEqual([]);
    expect(srcdoc).toContain('<p>Hi</p>');
  });
});
