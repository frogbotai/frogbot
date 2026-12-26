import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ open: true }));

vi.mock('@payloadcms/ui', () => {
  const Passthrough = ({ children, className }: { children?: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  );

  return {
    Button: ({ children, disabled }: { children: ReactNode; disabled?: boolean }) => (
      <button disabled={disabled} type="button">
        {children}
      </button>
    ),
    ConfirmationModal: ({
      body,
      className,
      confirmLabel,
    }: {
      body: ReactNode;
      className?: string;
      confirmLabel: string;
    }) => (
      <div className={className} data-testid="payload-modal">
        {body}
        <button type="button">{confirmLabel}</button>
      </div>
    ),
    DialogBody: Passthrough,
    DialogCancel: () => null,
    DialogConfirm: ({ label, onClick }: { label: string; onClick: () => Promise<void> }) => (
      <button onClick={() => void onClick()} type="button">
        {label}
      </button>
    ),
    DialogFooter: Passthrough,
    DialogHeader: Passthrough,
    DialogModal: Passthrough,
    useConfig: () => ({ config: { routes: { api: '/api' } } }),
    useModal: () => ({ isModalOpen: () => mocks.open }),
  };
});

import { ConfirmDelete } from '../../../../../packages/ui/src/admin/views/records/ConfirmDelete.client';

const fetch = vi.fn<typeof globalThis.fetch>();
const onConfirm = vi.fn(() => Promise.resolve());

const vm = (chat: string, work: { files: number; commits: number } | null) => ({
  chat: { id: chat, title: chat },
  vm: { id: `vm-${chat}`, environment: null },
  work,
});

const modal = (props: { permanent: boolean; ids?: number[] }) => (
  <ConfirmDelete
    body={<p>Delete?</p>}
    confirmLabel="Delete permanently"
    heading="Confirm"
    modalSlug="confirm"
    onConfirm={onConfirm}
    permanent={props.permanent}
    vmQuery={{ trash: true, where: { id: { in: props.ids ?? [1, 2] } } }}
  />
);

const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Delete permanently' });

describe('ConfirmDelete', () => {
  beforeEach(() => {
    mocks.open = true;
    onConfirm.mockClear();
    fetch.mockReset().mockResolvedValue(Response.json({ vms: [] }));
    vi.stubGlobal('fetch', fetch);
  });

  it("is Payload's own dialog, and checks nothing, for records without VMs", () => {
    render(
      <ConfirmDelete
        body={<p>Delete?</p>}
        confirmLabel="Delete permanently"
        heading="Confirm"
        modalSlug="confirm"
        onConfirm={onConfirm}
        permanent
      />,
    );

    expect(screen.getByTestId('payload-modal')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([undefined, { where: { id: { equals: 1 } } }])(
    'marks a permanent delete as destructive, and a move to the trash not (%j)',
    (vmQuery) => {
      const dialog = (permanent: boolean) => (
        <ConfirmDelete
          body={null}
          confirmLabel="Go"
          heading="Confirm"
          modalSlug="confirm"
          onConfirm={onConfirm}
          permanent={permanent}
          vmQuery={vmQuery}
        />
      );

      fetch.mockResolvedValue(Response.json({ vms: [] }));

      const { container, rerender } = render(dialog(true));

      expect(container.querySelector('.fb-confirm-delete--permanent')).toBeTruthy();

      rerender(dialog(false));

      expect(container.querySelector('.fb-confirm-delete--permanent')).toBeNull();
    },
  );

  it('checks only once the dialog is open and the delete is permanent', async () => {
    mocks.open = false;

    const { rerender } = render(modal({ permanent: true }));

    mocks.open = true;
    rerender(modal({ permanent: false }));

    expect(fetch).not.toHaveBeenCalled();
    expect(button().disabled).toBe(false);

    rerender(modal({ permanent: true }));

    expect(button().disabled).toBe(true);
    expect(await screen.findByRole('button', { name: 'Delete permanently' })).toBeTruthy();

    await act(async () => {});

    expect(button().disabled).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();

    const url = new URL(String(fetch.mock.calls[0]?.[0]), 'http://app');

    expect(url.pathname).toBe('/api/frogbot/chat/unsaved-work');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      trash: 'true',
      'where[id][in][0]': '1',
      'where[id][in][1]': '2',
    });
  });

  it('names each chat that loses work, and leaves out the ones that lose nothing', async () => {
    fetch.mockResolvedValue(
      Response.json({
        vms: [
          vm('Fix the build', { files: 2, commits: 0 }),
          vm('Clean', { files: 0, commits: 0 }),
          vm('Asleep', null),
        ],
      }),
    );

    render(modal({ permanent: true }));

    const alert = await screen.findByRole('alert');

    expect([...alert.querySelectorAll('p')].map((line) => line.textContent)).toEqual([
      'Fix the build: Its VM has 2 uncommitted files. They will be deleted too.',
      "Asleep: We couldn't check its VM for uncommitted files or unpushed commits. Any it has will be deleted too. To check first, restore the chat if it's in the trash, then ask its agent what isn't pushed.",
    ]);
  });

  it('says in one line that no chat loses work', async () => {
    const clean = { files: 0, commits: 0 };

    fetch.mockResolvedValue(Response.json({ vms: [vm('One', clean), vm('Two', clean)] }));
    render(modal({ permanent: true }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Their VMs will be deleted too. They have no uncommitted files or unpushed commits.',
    );
  });

  it.each([
    ['an error status', () => Promise.resolve(Response.json({}, { status: 500 }))],
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('warns and still lets the person delete after %s', async (_, respond) => {
    fetch.mockImplementation(respond);
    render(modal({ permanent: true }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/We couldn’t check/);

    await userEvent.setup().click(button());

    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
