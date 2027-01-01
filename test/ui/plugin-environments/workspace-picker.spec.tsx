import { readFileSync } from 'node:fs';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBlank } from '../../../packages/plugins/plugin-environments/src/client/api.js';
import {
  WorkspacePicker,
  type WorkspacePickerProps,
} from '../../../packages/plugins/plugin-environments/src/client/index.js';
import type { SavedEnvironment } from '../../../packages/plugins/plugin-environments/src/saved/types.js';

const blank: SavedEnvironment = {
  ...createBlank(),
  name: 'Empty box',
  series: 'empty',
  key: 'saved:empty:2',
  revision: 2,
  archived: false,
};

const project: SavedEnvironment = {
  ...blank,
  name: 'Invoices',
  key: 'saved:billing:1',
  series: 'billing',
  revision: 1,
  source: 'repo',
  repo: 'https://github.com/team/billing.git',
  branch: 'feature/invoices',
};

const gitlab = 'https://git.example.org:8443/tools/accounting/ledger.git';
const mirror = 'https://gitlab.com/team/billing';

function mount(environments: SavedEnvironment[], props: Partial<WorkspacePickerProps> = {}) {
  const network = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ environments, trustedHosts: [] }));

  vi.stubGlobal('fetch', network);
  const select = vi.fn();
  const close = vi.fn();
  const result = render(<WorkspacePicker open onClose={close} onSelect={select} {...props} />);

  return { network, select, close, ...result };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const input = (name: string, index = 0) =>
  screen.getAllByRole<HTMLInputElement>('textbox', { name })[index];

const change = (name: string, value: string, index = 0) =>
  fireEvent.change(input(name, index), { target: { value } });

const apply = () => click('Use workspace');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Workspace picker', () => {
  it('omits the same recent checkout when its default folder is inferred', async () => {
    const recent = { url: project.repo, branch: project.branch, directory: 'billing' };

    mount([project], { recentRepositories: [recent] });
    await screen.findByDisplayValue(project.repo);

    expect(screen.queryByRole('button', { name: /Recent/ })).toBeNull();

    change('Branch', 'another');

    expect(button(/Recent/)).toBeTruthy();

    change('Branch', project.branch);
    change('Repository URL', mirror);

    expect(button(/Recent/)).toBeTruthy();
  });

  it('prefills the only environment and sends a per-thread override with multiple HTTPS hosts', async () => {
    const { select, close, network } = mount([project]);

    expect(await screen.findByDisplayValue(project.repo)).toBeTruthy();
    expect(input('Branch').value).toBe(project.branch);
    expect(input('Folder').placeholder).toBe('billing');

    click('Add repository');

    expect(document.activeElement).toBe(input('Repository URL', 1));

    change('Repository URL', gitlab, 1);
    change('Branch', ' release/next ', 1);
    change('Folder', ' accounting ', 1);
    change('Branch', '');
    apply();

    await waitFor(() => expect(close).toHaveBeenCalledOnce());

    expect(network).toHaveBeenCalledOnce();
    expect(network.mock.calls[0][0]).toBe('/api/environments');
    expect(select).toHaveBeenCalledWith({
      environmentKey: project.key,
      repositories: [
        { url: project.repo },
        { url: gitlab, branch: 'release/next', directory: 'accounting' },
      ],
    });
  });

  it('starts blank even if a removed repository was the environment default', async () => {
    const { select, rerender, close } = mount([project]);

    await screen.findByDisplayValue(project.repo);
    click('Remove repository 1');

    expect(document.activeElement).toBe(button('Add repository'));

    apply();

    await waitFor(() => expect(close).toHaveBeenCalledOnce());

    const value = { environmentKey: project.key, repositories: [] };

    expect(select).toHaveBeenCalledWith(value);

    rerender(<WorkspacePicker open={false} value={value} onSelect={select} onClose={close} />);
    const network = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ environments: [project] }));

    vi.stubGlobal('fetch', network);
    rerender(<WorkspacePicker open value={value} onSelect={select} onClose={close} />);

    expect(await screen.findByText(/blank workspace/)).toBeTruthy();
    expect(screen.queryByDisplayValue(project.repo)).toBeNull();
  });

  it('preserves overrides across environment switches without requesting or saving another copy', async () => {
    const { network, select } = mount([blank, project], { endpoint: '/internal/env/' });
    fireEvent.click(await screen.findByRole('button', { name: /^Choose environment/ }));

    click(/^Invoices/);
    await screen.findByDisplayValue(project.repo);
    change('Folder', 'new-folder');
    click(/^Invoices/);
    click(/^Empty box/);

    expect(await screen.findByText(/blank workspace/)).toBeTruthy();

    click(/^Empty box/);
    click(/^Invoices/);
    await screen.findByDisplayValue('new-folder');

    expect(select).not.toHaveBeenCalled();
    expect(network).toHaveBeenCalledOnce();
    expect(network.mock.calls[0][0]).toBe('/internal/env');
  });

  it('opens the real editor on first use and applies the saved version only when confirmed', async () => {
    const { network, select } = mount([]);
    fireEvent.click(await screen.findByRole('button', { name: /^New environment/ }));

    change('Name', blank.name);
    network.mockResolvedValueOnce(Response.json({ environment: blank }));
    click('Create environment');
    fireEvent.click(await screen.findByRole('button', { name: /^Empty box/ }));
    await screen.findByText(/blank workspace/);

    expect(select).not.toHaveBeenCalled();
    expect(network).toHaveBeenCalledTimes(2);

    apply();

    expect(select).toHaveBeenCalledWith({ environmentKey: blank.key, repositories: [] });
  });

  it('rejects duplicate inferred and explicit folders and allows a unique override', async () => {
    const { select } = mount([project]);

    await screen.findByDisplayValue(project.repo);
    click('Add repository');
    change('Repository URL', mirror, 1);
    apply();

    expect(screen.getByRole('alert').textContent).toMatch(/Repository 2.*unique/);

    change('Folder', 'BILLING', 1);
    apply();

    expect(screen.getByRole('alert').textContent).toMatch(/Repository 2.*unique/);
    expect(select).not.toHaveBeenCalled();

    change('Folder', 'billing-copy', 1);
    apply();

    expect(select).toHaveBeenCalledOnce();
  });

  it('rejects invalid URLs, credentials, branches and nested folders without echoing credentials', async () => {
    const { select } = mount([project]);
    await screen.findByDisplayValue(project.repo);

    for (const url of [
      'http://gitlab.com/a/b',
      'https://name:private@gitlab.com/a/b',
      project.repo + '?token=private',
    ]) {
      change('Repository URL', url);
      apply();

      expect(screen.getByRole('alert').textContent).toContain('HTTPS');
      expect(screen.getByRole('alert').textContent).not.toContain('private');
    }

    change('Repository URL', gitlab);
    change('Branch', 'feat/../broken');
    apply();

    expect(screen.getByRole('alert').textContent).toMatch(/branch/);

    change('Branch', 'feat/invoices');
    change('Folder', '../sibling');
    apply();

    expect(screen.getByRole('alert').textContent).toMatch(/folder/);
    expect(select).not.toHaveBeenCalled();
  });

  it('keeps the draft through a failed save, retries once, and allows recent choices by keyboard', async () => {
    const user = userEvent.setup();
    const { select, close } = mount([blank], {
      recentRepositories: [{ url: gitlab, branch: 'dev' }],
    });

    select.mockRejectedValueOnce(new Error('Please reconnect.'));

    const recent = await screen.findByRole('button', { name: /Recent/ });
    recent.focus();
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('menuitem', { name: /ledger.*dev/ })).toBeTruthy();

    await user.keyboard('{Enter}');
    await screen.findByDisplayValue(gitlab);
    apply();

    expect((await screen.findByRole('alert')).textContent).toBe('Please reconnect.');
    expect(close).not.toHaveBeenCalled();
    expect(input('Branch').value).toBe('dev');

    apply();

    await waitFor(() => expect(close).toHaveBeenCalledOnce());

    expect(select).toHaveBeenCalledTimes(2);
    expect(select).toHaveBeenLastCalledWith({
      environmentKey: blank.key,
      repositories: [{ url: gitlab, branch: 'dev' }],
    });
  });

  it('never silently switches a missing revision to the only available environment', async () => {
    const { select } = mount([blank], { value: { environmentKey: project.key, repositories: [] } });

    expect(await screen.findByText(/no longer available/)).toBeTruthy();

    apply();

    expect(select).not.toHaveBeenCalled();
  });
});

describe('Existing workspace summary', () => {
  it('shows the pinned environment, checkout folders and branches without editing or re-cloning', async () => {
    const { close, select, network } = mount([project], {
      readOnly: true,
      value: {
        environmentKey: project.key,
        repositories: [
          { url: gitlab, branch: 'release/next', directory: 'docs' },
          { url: project.repo },
        ],
      },
    });

    expect(await screen.findByText('Invoices · v1')).toBeTruthy();
    expect(screen.getByText('docs · release/next')).toBeTruthy();
    expect(screen.getByText('billing · Default branch')).toBeTruthy();
    expect(screen.getByText(/Start a new thread/)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);

    click('Close');

    expect(close).toHaveBeenCalledOnce();
    expect(select).not.toHaveBeenCalled();
    expect(network).toHaveBeenCalledOnce();
    expect(network.mock.calls[0][1]?.method).toBe('GET');
  });

  it('keeps the old revision number and never labels it with a newer revision’s name', async () => {
    const { network } = mount(
      [{ ...project, key: 'saved:billing:2', revision: 2, name: 'Newer settings' }],
      {
        readOnly: true,
        value: { environmentKey: project.key, repositories: [] },
      },
    );

    await waitFor(() => expect(network).toHaveBeenCalledOnce());

    expect(screen.getByText('Saved environment · v1')).toBeTruthy();
    expect(screen.queryByText(/Newer settings/)).toBeNull();
    expect(screen.getByText(/No repositories/)).toBeTruthy();
  });

  it('does not load or infer a saved environment for an existing default workspace', () => {
    const { network, select } = mount([project], { readOnly: true });

    expect(screen.getByText('Default workspace')).toBeTruthy();
    expect(screen.getByText(/No repositories/)).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(network).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });
});

it('preserves the admin and standalone layer order when the workspace CSS loads first', () => {
  const plugin = 'packages/plugins/plugin-environments/src/client';
  const layers = (folder: string) =>
    readFileSync(folder + '/layers.css', 'utf8')
      .trim()
      .replace(/^@layer\s+|;$/g, '')
      .split(/,\s*/);

  for (const file of ['workspace.css', 'environments.css']) {
    const css = readFileSync(plugin + '/' + file, 'utf8');

    expect(css).toMatch(/^@import ["']\.\/layers\.css["'];/);
  }

  for (const app of ['packages/ui/src', 'packages/next/src']) {
    const expected = layers(app);

    expect(layers(plugin).filter((name) => expected.includes(name))).toEqual(expected);
  }
});
