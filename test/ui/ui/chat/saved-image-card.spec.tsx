import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SavedImageToolRender } from '../../../../packages/ui/src/chat/saved-image-card';
import { ToolActionsContext } from '../../../../packages/ui/src/chat/tool-actions';
import { ToolCardLineContext } from '../../../../packages/ui/src/chat/tool-card';
import type { ToolPartValue } from '../../../../packages/ui/src/chat/tool-registry';

const call = (state: ToolPartValue['state'], extra: object = {}) =>
  ({
    type: 'dynamic-tool',
    toolName: 'figma_renderPreview',
    toolCallId: '1',
    state,
    input: {},
    ...extra,
  }) as ToolPartValue;

const preview = {
  id: 7,
  filename: 'Mobile.png',
  url: '/api/files/file/Mobile.png',
  mimeType: 'image/png',
  nodeId: '1:50',
};

const actions = {
  toolLabels: { figma_renderPreview: 'Figma: Render preview' },
  pendingToolCallIds: new Set<string>(),
  addToolOutput: () => Promise.resolve(),
};

const images = (container: HTMLElement) =>
  [...container.querySelectorAll('img')].map((image) => image.getAttribute('src'));

describe('SavedImageToolRender', () => {
  it("draws a saved image open, like an attachment, titled with the tool's label", () => {
    const { container } = render(
      <ToolActionsContext value={actions}>
        <SavedImageToolRender part={call('output-available', { output: preview })} />
      </ToolActionsContext>,
    );

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Figma: Render preview',
    );
    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('Mobile.png');
    expect(images(container)).toEqual(['/api/files/file/Mobile.png']);
    expect(screen.getByRole('img', { name: 'Mobile.png' })).toBeTruthy();
  });

  it('draws every file of a result with files, and an SVG by its extension', () => {
    const { container } = render(
      <SavedImageToolRender
        part={call('output-available', {
          output: {
            files: [
              { id: 1, filename: 'logo.svg', url: '/f/logo.svg' },
              { id: 2, filename: 'hero.jpg', url: '/f/hero.jpg', mimeType: 'image/jpeg' },
              { id: 3, filename: 'deck.pdf', url: '/f/deck.pdf' },
            ],
            failed: [],
          },
        })}
      />,
    );

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('Saved image');
    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('3 files');
    expect(images(container)).toEqual(['/f/logo.svg', '/f/hero.jpg']);
    expect(container.querySelector('a[href="/f/deck.pdf"]')?.textContent).toBe('deck.pdf');
  });

  it('draws a file as an image when only its extension says it is one', () => {
    const { container } = render(
      <SavedImageToolRender
        part={call('output-available', {
          output: {
            files: [
              { filename: 'hero.avif', url: '/f/hero.avif' },
              { filename: 'icon.png', url: '/f/icon.png', mimeType: 'application/octet-stream' },
            ],
          },
        })}
      />,
    );

    expect(images(container)).toEqual(['/f/hero.avif', '/f/icon.png']);
  });

  it('shows the error of a failed call and no image', () => {
    const { container } = render(
      <SavedImageToolRender
        part={call('output-error', { errorText: "Figma couldn't render node 1:50." })}
      />,
    );

    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe(
      "Figma couldn't render node 1:50.",
    );
    expect(images(container)).toEqual([]);
  });

  it('runs without an image, and stays one closed line inside a folded run', () => {
    const running = render(<SavedImageToolRender part={call('input-available')} />);

    expect(screen.getByLabelText('Running')).toBeTruthy();

    running.unmount();

    const { container } = render(
      <ToolCardLineContext value>
        <SavedImageToolRender part={call('output-available', { output: preview })} />
      </ToolCardLineContext>,
    );

    expect(images(container)).toEqual([]);
    expect(container.querySelector('.fb-tool-card--line')).toBeTruthy();
  });
});
