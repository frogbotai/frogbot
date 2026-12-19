import {
  EditDepthProvider,
  Modal,
  ModalContainer,
  ModalProvider,
  useEditDepth,
  useModal,
} from '@payloadcms/ui';
import { act, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  HeaderCopy,
  useHotkey,
} from '../../../../../packages/ui/src/admin/views/panel/HeaderCopy.client.js';

let saves: string[] = [];
let openDrawer: (slug: string) => void = () => {};

function SubmitForReview({ where }: { where: string }) {
  const editDepth = useEditDepth();

  useHotkey({ cmdCtrlKey: true, editDepth, keyCodes: ['s'] }, (event) => {
    event.preventDefault();
    saves.push(where);
  });

  return null;
}

function Drawer({ where }: { where: string }) {
  return (
    <Modal slug="drawer">
      <EditDepthProvider>
        <SubmitForReview where={where} />
      </EditDepthProvider>
    </Modal>
  );
}

function Opener() {
  const { openModal } = useModal();

  openDrawer = openModal;

  return null;
}

function Panel({ header, form }: { form?: ReactNode; header?: ReactNode }) {
  return (
    <ModalProvider transTime={0}>
      <Opener />
      <EditDepthProvider>
        <HeaderCopy>
          <SubmitForReview where="header" />
          {header}
        </HeaderCopy>
        <SubmitForReview where="hidden form" />
        {form}
      </EditDepthProvider>
      <ModalContainer />
    </ModalProvider>
  );
}

beforeEach(() => {
  saves = [];
  globalThis.CSS ??= {} as typeof CSS;
  CSS.escape ??= (value: string) => value;
});

describe('the header’s copy of a slot', () => {
  it('leaves Cmd/Ctrl+S to the hidden form’s copy with no drawer open', async () => {
    const user = userEvent.setup();

    render(<Panel />);
    await user.keyboard('{Control>}s{/Control}');

    expect(saves).toEqual(['hidden form']);
  });

  it('leaves Cmd/Ctrl+S to a drawer opened from the form', async () => {
    const user = userEvent.setup();

    render(<Panel form={<Drawer where="drawer" />} />);
    act(() => openDrawer('drawer'));
    await user.keyboard('{Control>}s{/Control}');

    expect(saves).toEqual(['drawer']);
  });

  it('leaves Cmd/Ctrl+S to a drawer opened from the header’s copy', async () => {
    const user = userEvent.setup();

    render(<Panel header={<Drawer where="drawer" />} />);
    act(() => openDrawer('drawer'));
    await user.keyboard('{Control>}s{/Control}');

    expect(saves).toEqual(['drawer']);
  });
});
