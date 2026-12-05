import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  ArtifactProvider,
  ArtifactView,
  useArtifact,
} from '../../../../packages/ui/src/chat/artifact';
import type { ArtifactPersistence } from '../../../../packages/ui/src/chat/artifact-registry';

function Loader({ id }: { id: string }) {
  const context = useArtifact();

  return (
    <>
      <button onClick={() => void context?.loadArtifact(id)} type="button">
        Load
      </button>
      <button onClick={() => void context?.saveArtifact()} type="button">
        Save
      </button>
      <ArtifactView />
    </>
  );
}

describe('artifact persistence', () => {
  it('loads and saves through the injected accessor', async () => {
    const artifact = { id: 'a1', kind: 'external', title: 'Loaded artifact', content: 'content' };
    const persistence: ArtifactPersistence = {
      load: vi.fn(() => Promise.resolve(artifact)),
      save: vi.fn((value) => Promise.resolve(value)),
    };

    render(
      <ArtifactProvider persistence={persistence}>
        <Loader id="a1" />
      </ArtifactProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    await screen.findByText('Loaded artifact');

    expect(persistence.load).toHaveBeenCalledWith('a1');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(persistence.save).toHaveBeenCalledWith(artifact));
  });
});
