import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FilePart } from '../../../../packages/ui/src/chat/file-part';
import ImageViewer from '../../../../packages/ui/src/chat/panel/viewers/image';

describe('viewer polish', () => {
  it('toggles an image between fitting the panel and its actual size', () => {
    const file = {
      blob: new Blob(['x']),
      mediaType: 'image/png',
      name: 'photo.png',
      url: 'blob:p',
    };

    const { container } = render(<ImageViewer caps={{}} file={file} />);
    const toggle = screen.getByRole('button', { name: 'Show photo.png at actual size' });

    fireEvent.click(toggle);

    expect(container.querySelector('.fb-file-view__image--actual')).toBeTruthy();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);

    expect(container.querySelector('.fb-file-view__image--actual')).toBeNull();
  });

  it('names a sent file it opens, with its type tag', () => {
    const onOpen = vi.fn();

    render(
      <FilePart
        onOpen={onOpen}
        part={{ type: 'file', mediaType: 'application/pdf', filename: 'report.pdf', url: 'blob:r' }}
      />,
    );

    const button = screen.getByRole('button', { name: 'Open report.pdf' });

    expect(button.textContent).toContain('PDF');

    fireEvent.click(button);

    expect(onOpen).toHaveBeenCalled();
  });
});
