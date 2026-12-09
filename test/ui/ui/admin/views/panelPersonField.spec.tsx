import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PanelPersonField } from '../../../../../packages/ui/src/admin/views/panel/PanelPersonField.client.js';

const state = { title: 'name', value: undefined as unknown };

vi.mock('@payloadcms/ui', () => ({
  FieldError: () => null,
  FieldLabel: ({ label }: { label: ReactNode }) => <label>{label}</label>,
  ReactSelect: ({
    formatOptionLabel,
    value,
  }: {
    formatOptionLabel: (option: unknown, meta: { context: string }) => ReactNode;
    value: Array<{ label: string; value: unknown }>;
  }) => (
    <div data-testid="value">
      {value.map((option) => (
        <span key={String(option.value)}>{formatOptionLabel(option, { context: 'value' })}</span>
      ))}
    </div>
  ),
  useAuth: () => ({ user: { collection: 'users', id: 'me' } }),
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: state.title }, auth: {}, fields: [] }),
  }),
  useField: () => ({ setValue: vi.fn(), showError: false, value: state.value }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

const field = { label: 'Owner', name: 'owner', relationTo: 'users', type: 'relationship' } as never;

function serve(docs: (url: string) => Record<string, unknown>[]) {
  const fetchMock = vi.fn((url: string) =>
    Promise.resolve({
      json: () => Promise.resolve({ docs: docs(decodeURIComponent(url)) }),
      ok: true,
    }),
  );

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

async function settle() {
  for (let i = 0; i < 10; i++) await act(async () => {});
}

afterEach(() => vi.unstubAllGlobals());

describe('PanelPersonField', () => {
  it('asks once for a person the API does not return, such as a deleted or unreadable user', async () => {
    state.value = 'gone';
    const fetchMock = serve(() => []);
    render(<PanelPersonField field={field} path="owner" />);
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows initials for a person without a picture, and the email when there is no name', async () => {
    state.value = 'me';
    serve(() => [{ email: 'ro@example.com', id: 'me' }]);
    render(<PanelPersonField field={field} path="owner" />);
    await settle();

    const value = screen.getByTestId('value');

    expect(value.textContent).toContain('ro@example.com');
    expect(value.querySelector('.fb-user-avatar')?.textContent).toBe('R');
  });

  it('shows the name and its initials when the person has one', async () => {
    state.value = 'me';
    serve(() => [{ email: 'ro@example.com', id: 'me', name: 'Colby Gilbert' }]);
    render(<PanelPersonField field={field} path="owner" />);
    await settle();

    const value = screen.getByTestId('value');

    expect(value.textContent).toContain('Colby Gilbert');
    expect(value.querySelector('.fb-user-avatar')?.textContent).toBe('CG');
  });
});
