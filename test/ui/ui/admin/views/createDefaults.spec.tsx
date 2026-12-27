import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

const create = vi.fn();

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
    <button onClick={onClick} type="button">
      {children}
    </button>
  ),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  useRecordPanel: () => ({ create }),
}));

const { CreateDefaultsProvider, useCreateDefaults } =
  await import('../../../../../packages/ui/src/admin/views/controls/createDefaults.client.js');

const { CreateRecordButton } =
  await import('../../../../../packages/ui/src/admin/views/controls/CreateRecordButton.client.js');

const due = () => ({ due: '2026-03-10T15:00:00.000Z' });

function Calendar({ defaults }: { defaults?: () => Record<string, unknown> }) {
  useCreateDefaults(defaults);

  return null;
}

describe('create defaults', () => {
  it('fills the create button with what the view inside the frame sets, while it is mounted', () => {
    const { rerender } = render(
      <CreateDefaultsProvider>
        <CreateRecordButton label="New task" />
        <Calendar defaults={due} />
      </CreateDefaultsProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    expect(create).toHaveBeenLastCalledWith({ due: '2026-03-10T15:00:00.000Z' });

    rerender(
      <CreateDefaultsProvider>
        <CreateRecordButton label="New task" />
      </CreateDefaultsProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    expect(create).toHaveBeenLastCalledWith({});
  });

  it('prefills the project alongside defaults supplied by the current view', () => {
    render(
      <CreateDefaultsProvider initial={{ project: 'studio' }}>
        <CreateRecordButton label="New task" />
        <Calendar defaults={due} />
      </CreateDefaultsProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    expect(create).toHaveBeenLastCalledWith({ project: 'studio', ...due() });
  });

  it('creates a blank record outside a frame', () => {
    render(<CreateRecordButton label="New task" />);

    fireEvent.click(screen.getByRole('button', { name: 'New task' }));

    expect(create).toHaveBeenLastCalledWith({});
  });
});
