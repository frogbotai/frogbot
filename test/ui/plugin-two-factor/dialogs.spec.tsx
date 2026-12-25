import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CodeDialog,
  EnableDialog,
  ResetDialog,
} from '../../../packages/plugins/plugin-two-factor/src/client/dialogs.js';

const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const refused = (detail: string) => answer(400, { detail });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));

const enterCode = async (label: string, value: string) =>
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EnableDialog', () => {
  const setup = { secret: 'ABCD', uri: 'otpauth://totp/x', qrCode: 'data:image/png;base64,' };

  it('shows a wrong code, lets the person try again, then shows the recovery codes', async () => {
    const onEnabled = vi.fn();

    fetchMock
      .mockResolvedValueOnce(answer(200, setup))
      .mockResolvedValueOnce(refused('That code is wrong.'))
      .mockResolvedValueOnce(answer(200, { message: 'On', recoveryCodes: ['aaaa-1111'] }));

    render(<EnableDialog base="/api/2fa" trigger={{ label: 'Set up' }} onEnabled={onEnabled} />);

    click('Set up');
    await enterCode('6-digit code', '000000');
    click('Turn on');

    expect((await screen.findByRole('alert')).textContent).toBe('That code is wrong.');
    expect(button('Turn on').disabled).toBe(false);

    await enterCode('6-digit code', '123456');
    click('Turn on');

    expect(await screen.findByText('aaaa-1111')).toBeTruthy();
    expect(screen.queryByText('That code is wrong.')).toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/2fa/enable/start',
      '/api/2fa/enable',
      '/api/2fa/enable',
    ]);

    click('Done');

    expect(onEnabled).toHaveBeenCalledOnce();
  });

  it('clears a failed start when it opens again', async () => {
    fetchMock.mockResolvedValueOnce(refused('Not now.')).mockResolvedValueOnce(answer(200, setup));

    render(<EnableDialog base="/api/2fa" trigger={{ label: 'Set up' }} onEnabled={vi.fn()} />);

    click('Set up');

    expect(await screen.findByText('Not now.')).toBeTruthy();

    click('Cancel');
    click('Set up');

    expect(await screen.findByLabelText('6-digit code')).toBeTruthy();
    expect(screen.queryByText('Not now.')).toBeNull();
  });
});

describe('CodeDialog', () => {
  const dialog = (onDone = vi.fn()) => (
    <CodeDialog
      action="Get codes"
      description="Enter a code."
      label="Code"
      title="New recovery codes"
      trigger={{ label: 'New codes' }}
      url="/api/2fa/codes"
      onDone={onDone}
    />
  );

  it('shows a wrong code, clears it on reopening, and shows new recovery codes', async () => {
    const onDone = vi.fn();

    fetchMock
      .mockResolvedValueOnce(refused('That code is wrong.'))
      .mockResolvedValueOnce(answer(200, { message: 'New codes', recoveryCodes: ['bbbb-2222'] }));

    render(dialog(onDone));

    click('New codes');
    await enterCode('Code', '000000');
    click('Get codes');

    expect(await screen.findByText('That code is wrong.')).toBeTruthy();
    expect(button('Get codes').disabled).toBe(false);

    click('Cancel');
    click('New codes');

    expect(screen.queryByText('That code is wrong.')).toBeNull();

    await enterCode('Code', '123456');
    click('Get codes');

    expect(await screen.findByText('bbbb-2222')).toBeTruthy();
    expect(onDone).toHaveBeenCalledExactlyOnceWith('New codes');
  });

  it('closes when the action returns no codes', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { message: 'Off' }));

    render(dialog());

    click('New codes');
    await enterCode('Code', '123456');
    click('Get codes');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('ResetDialog', () => {
  it('shows a refusal, clears it on reopening, and closes when it worked', async () => {
    const onReset = vi.fn();

    fetchMock
      .mockResolvedValueOnce(refused('Admins only.'))
      .mockResolvedValueOnce(answer(200, { message: 'Reset' }));

    render(
      <ResetDialog
        base="/api/2fa"
        name="Ana"
        trigger={{ label: 'Reset Ana' }}
        userId={7}
        onReset={onReset}
      />,
    );

    click('Reset Ana');
    click('Reset');

    expect(await screen.findByText('Admins only.')).toBeTruthy();
    expect(onReset).not.toHaveBeenCalled();

    click('Cancel');
    click('Reset Ana');

    expect(screen.queryByText('Admins only.')).toBeNull();

    click('Reset');

    await waitFor(() => expect(onReset).toHaveBeenCalledExactlyOnceWith('Reset'));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
