import { ModalContainer, ModalProvider, useModal } from '@payloadcms/ui';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useLeaveConfirm } from '../../../../../packages/ui/src/admin/views/panel/useLeaveConfirm.client.js';

let isOpen: (slug: string) => boolean = () => false;
let ask: (action: () => void, held?: () => void) => void = () => {};

function Host() {
  const leave = useLeaveConfirm();

  ask = leave.ask;
  isOpen = useModal().isModalOpen;

  return <>{leave.modal}</>;
}

beforeEach(() => {
  globalThis.CSS ??= {} as typeof CSS;
  globalThis.CSS.supports ??= () => false;
  globalThis.CSS.escape ??= (s: string) => s.replace(/[^\w-]/g, (c) => '\\' + c);
});

function tree({ host = true }: { host?: boolean } = {}) {
  return (
    <ModalProvider transTime={0}>
      {host ? <Host /> : null}
      <ModalContainer />
    </ModalProvider>
  );
}

describe('useLeaveConfirm', () => {
  it('runs held when the person closes the dialog with its close button', async () => {
    render(tree());
    const action = vi.fn();
    const held = vi.fn();

    act(() => ask(action, held));
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await act(async () => {});

    expect(isOpen('fb-record-panel-leave')).toBe(false);

    expect(action).not.toHaveBeenCalled();
    expect(held).toHaveBeenCalledOnce();
  });

  it('runs held on Stay', async () => {
    render(tree());
    const held = vi.fn();

    act(() => ask(vi.fn(), held));
    await screen.findByRole('button', { name: 'Close' });
    await userEvent.click(document.querySelector<HTMLElement>('[data-dialog-action="cancel"]')!);

    expect(held).toHaveBeenCalledOnce();
  });

  it('runs held when its owner unmounts while the dialog waits', async () => {
    const { rerender } = render(tree());
    const action = vi.fn();
    const held = vi.fn();

    act(() => ask(action, held));
    await screen.findByRole('button', { name: 'Close' });
    rerender(tree({ host: false }));
    await act(async () => {});

    expect(action).not.toHaveBeenCalled();
    expect(held).toHaveBeenCalledOnce();
  });
});
