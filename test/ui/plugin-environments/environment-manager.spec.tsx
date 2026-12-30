import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBlank } from '../../../packages/plugins/plugin-environments/src/client/api.js';
import { EnvironmentManager } from '../../../packages/plugins/plugin-environments/src/client/index.js';
import type { SavedEnvironment } from '../../../packages/plugins/plugin-environments/src/saved/types.js';

const project: SavedEnvironment = {
  ...createBlank(),
  name: 'Invoices',
  series: 'billing',
  key: 'saved:billing:2',
  revision: 2,
  archived: false,
  secrets: [{ name: 'NPM_TOKEN', hosts: ['registry.npmjs.org'] }],
};

function library(environments: SavedEnvironment[] = []) {
  const network = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ environments, trustedHosts: ['github.com'] }));

  vi.stubGlobal('fetch', network);

  return network;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });

const edit = async () =>
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Invoices' }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Environment manager', () => {
  it('creates a blank workspace, saves separate network policies and explicitly selects the new version', async () => {
    const network = library();
    const select = vi.fn();
    const close = vi.fn();
    const refresh = vi.fn();

    render(<EnvironmentManager open onClose={close} onSelect={select} onRefresh={refresh} />);

    expect(await screen.findByText(/set up a machine/i)).toBeTruthy();

    click('New environment');
    change('Name', 'Invoices');
    click(/^Network access/);

    fireEvent.change(screen.getByRole('combobox', { name: 'Setup access' }), {
      target: { value: 'limited' },
    });

    fireEvent.change(screen.getByRole('combobox', { name: 'Agent access' }), {
      target: { value: 'open' },
    });

    click('Done');
    click(/^Environment variables/);
    change('Variables', 'APP=test\nAPP=again');
    click('Done');

    expect(screen.getByRole('alert').textContent).toContain('appears twice');

    change('Variables', 'APP=test=a\n# local\nPORT=3000');
    click('Done');
    const saved = {
      ...project,
      network: 'open',
      setupNetwork: 'limited',
      env: { APP: 'test=a', PORT: '3000' },
      secrets: [],
    };

    network.mockResolvedValueOnce(Response.json({ environment: saved }));
    click('Create environment');

    expect(await screen.findByRole('status')).toBeTruthy();
    expect(network.mock.calls[1][0]).toBe('/api/environments');
    expect(JSON.parse(String(network.mock.calls[1][1]?.body))).toEqual({
      ...createBlank(),
      name: 'Invoices',
      network: 'open',
      setupNetwork: 'limited',
      env: saved.env,
    });
    expect(select).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();

    click(/^Invoices/);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());

    expect(select).toHaveBeenCalledWith(saved);
  });

  it('retains unsaved changes when Escape is cancelled, including on a settings page', async () => {
    library([project]);
    const close = vi.fn();
    const user = userEvent.setup();

    render(
      <EnvironmentManager open onClose={close} onSelect={vi.fn()} current={project} existing />,
    );

    await edit();

    expect(screen.getByText(/Editing v2/)).toBeTruthy();

    click(/^Environment variables/);
    change('Variables', 'APP=test');
    await user.keyboard('{Escape}');

    expect(screen.getByRole('dialog', { name: 'Discard your changes?' })).toBeTruthy();

    click('Keep editing');

    expect(screen.getByDisplayValue('APP=test')).toBeTruthy();
    expect(close).not.toHaveBeenCalled();

    click('Done');
    click('Cancel');
    click('Discard');
    await edit();
    click(/^Environment variables/);

    expect(screen.queryByDisplayValue('APP=test')).toBeNull();
  });

  it('keeps the draft after a stale save without resending a stored token', async () => {
    const network = library([project]);
    const select = vi.fn();

    render(
      <EnvironmentManager
        open
        endpoint="/internal/workspaces"
        onClose={vi.fn()}
        onSelect={select}
      />,
    );

    await edit();
    click(/^Network secrets/);

    expect(screen.getByLabelText<HTMLInputElement>('Replace token').value).toBe('');

    click('Done');
    change('Name', 'Payments');

    network.mockResolvedValueOnce(
      Response.json({ detail: 'Newer settings saved in another tab.' }, { status: 409 }),
    );

    click('Save changes');

    expect((await screen.findByRole('alert')).textContent).toContain('another tab');
    expect(network.mock.calls[1][0]).toBe('/internal/workspaces');
    expect(JSON.parse(String(network.mock.calls[1][1]?.body))).toEqual({
      ...project,
      name: 'Payments',
    });
    expect(screen.getByDisplayValue('Payments')).toBeTruthy();
    expect(select).not.toHaveBeenCalled();
  });

  it('keeps the repository search and the picker open after a failed selection', async () => {
    const entries = Array.from({ length: 5 }, (_, i) => ({
      ...project,
      key: 'saved:billing' + i + ':1',
      series: 'billing' + i,
      name: 'API ' + i,
      source: 'repo' as const,
      repo: 'https://example.org/build' + i + '.git',
    }));

    library(entries);
    const select = vi.fn().mockRejectedValueOnce(new Error('The workspace is unavailable.'));
    const close = vi.fn();
    render(<EnvironmentManager open onSelect={select} onClose={close} />);
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'build2' } });

    expect(screen.queryByText('API 1')).toBeNull();

    click(/^API 2/);

    expect((await screen.findByRole('alert')).textContent).toContain('unavailable');
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('build2')).toBeTruthy();
  });

  it('archives only after confirmation and leaves the current thread alone', async () => {
    const network = library([project]);
    const select = vi.fn();

    render(
      <EnvironmentManager open onClose={vi.fn()} onSelect={select} current={project} existing />,
    );

    await edit();
    click('Archive');

    expect(network).toHaveBeenCalledTimes(1);

    network.mockResolvedValueOnce(Response.json({ environment: { ...project, archived: true } }));
    click('Archive environment');

    expect(await screen.findByRole('status')).toBeTruthy();
    expect(network.mock.calls[1][0]).toBe('/api/environments/archive');
    expect(JSON.parse(String(network.mock.calls[1][1]?.body))).toEqual({ key: project.key });
    expect(screen.queryByRole('button', { name: 'Edit Invoices' })).toBeNull();
    expect(select).not.toHaveBeenCalled();
  });
});
