import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FileView } from '../../../../packages/ui/src/chat/panel/file-view';
import {
  type FileViewer,
  matchFileViewer,
} from '../../../../packages/ui/src/chat/panel/file-viewers';

const file = {
  blob: new Blob(['frog']),
  mediaType: 'application/x-frog',
  name: 'board.frog',
  url: 'blob:board',
};

function FrogViewer() {
  return <p>Frog board</p>;
}

describe('FileView', () => {
  it("says a file can't be shown when a viewer's check throws", async () => {
    const viewers: FileViewer[] = [
      {
        component: FrogViewer,
        mime: 'application/x-frog',
        problem: () => {
          throw new Error('Unreadable header');
        },
      },
    ];

    render(<FileView file={file} viewers={viewers} />);

    expect(
      await screen.findByText("This file can't be shown. Download it to open it."),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('offers a Download when no viewer takes the file', () => {
    render(<FileView file={file} viewers={[]} />);

    expect(
      screen.getByText("There's no preview for this file type. Download it to open it."),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it("offers a Download when a viewer's check refuses the file", async () => {
    const viewers: FileViewer[] = [
      { component: FrogViewer, mime: 'application/x-frog', problem: () => 'This frog is locked.' },
    ];

    render(<FileView file={file} viewers={viewers} />);

    expect(await screen.findByText('This frog is locked.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it("matches an app viewer's media types in any case", () => {
    const viewer: FileViewer = { component: FrogViewer, mime: ['Application/X-Frog'] };

    expect(matchFileViewer([viewer], 'application/x-frog')).toBe(viewer);
    expect(matchFileViewer([{ ...viewer, mime: 'IMAGE/*' }], 'image/png')).toBeDefined();
  });
});
