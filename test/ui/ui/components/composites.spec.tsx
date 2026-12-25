import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { ConfirmationDialog, SearchInput, Shortcut } from '../../../../packages/ui/src/index';

it('runs a real confirmation flow', async () => {
  const user = userEvent.setup();
  const confirm = vi.fn();
  const close = vi.fn();

  render(
    <ConfirmationDialog
      open
      title="Delete?"
      description="This cannot be undone."
      primaryButtonText="Delete"
      secondaryButtonText="Cancel"
      onConfirm={confirm}
      onOpenChange={close}
    />,
  );

  await user.click(screen.getByRole('button', { name: 'Delete' }));

  expect(confirm).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledWith(false);
});

it('clears search and renders compact composites', async () => {
  const change = vi.fn();
  const user = userEvent.setup();

  render(
    <>
      <SearchInput value="query" onChange={change} />
      <Shortcut shortcutKey="k" withCtrl />
    </>,
  );

  await user.click(screen.getByRole('button', { name: 'Clear' }));

  expect(change).toHaveBeenCalledWith('');
});
