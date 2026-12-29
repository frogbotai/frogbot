import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useFieldLabelFor } from '../../../../../packages/ui/src/admin/fields/FieldDescriptionLabel/labelFor.client.js';
import { PanelPersonField } from '../../../../../packages/ui/src/admin/views/panel/PanelPersonField.client.js';

const state = {
  Label: undefined as ReactNode,
  filterOptions: undefined as Record<string, unknown> | undefined,
  title: 'name',
  value: undefined as unknown,
};

const select: { onInputChange?: (term: string) => void; onMenuOpen?: () => void } = {};

vi.mock('@payloadcms/ui', () => ({
  FieldError: () => null,
  RenderCustomComponent: ({
    CustomComponent,
    Fallback,
  }: {
    CustomComponent?: ReactNode;
    Fallback: ReactNode;
  }) => CustomComponent || Fallback,
  useFormFields: (selector: (fields: [Record<string, unknown>]) => unknown) =>
    selector([{ owner: { customComponents: { Label: state.Label } } }]),
  FieldLabel: ({ label }: { label: ReactNode }) => <label>{label}</label>,
  ReactSelect: ({
    formatOptionLabel,
    onInputChange,
    onMenuOpen,
    options,
    placeholder,
    value,
  }: {
    formatOptionLabel: (option: unknown, meta: { context: string }) => ReactNode;
    onInputChange: (term: string) => void;
    onMenuOpen: () => void;
    options: Array<{ value: unknown }>;
    placeholder?: string;
    value: Array<{ label: string; value: unknown }>;
  }) => {
    Object.assign(select, { onInputChange, onMenuOpen });

    return (
      <>
        <div data-testid="value">
          {value.map((option) => (
            <span key={String(option.value)}>
              {formatOptionLabel(option, { context: 'value' })}
            </span>
          ))}
        </div>
        <div data-testid="options">{options.map((option) => String(option.value)).join(',')}</div>
        <div data-testid="placeholder">{placeholder ?? 'Select a value'}</div>
      </>
    );
  },
  useAuth: () => ({ user: { collection: 'users', id: 'me' } }),
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: state.title }, auth: {}, fields: [] }),
  }),
  useField: () => ({
    filterOptions: state.filterOptions,
    setValue: vi.fn(),
    showError: false,
    value: state.value,
  }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

const field = { label: 'Owner', name: 'owner', relationTo: 'users', type: 'relationship' } as never;

function serve(docs: (url: string) => Record<string, unknown>[] | number) {
  const fetchMock = vi.fn((url: string) => {
    const result = docs(decodeURIComponent(url));

    return Promise.resolve({
      json: () => Promise.resolve(typeof result === 'number' ? {} : { docs: result }),
      ok: typeof result !== 'number',
      status: typeof result === 'number' ? result : 200,
    });
  });

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

async function settle() {
  for (let i = 0; i < 10; i++) await act(async () => {});
}

afterEach(() => {
  vi.unstubAllGlobals();
  state.filterOptions = undefined;
  state.Label = undefined;
});

function LabelProbe() {
  return <span data-testid="label-for">{useFieldLabelFor()}</span>;
}

const everyone = [
  { email: 'me@example.com', id: 'me', name: 'Me Myself', role: 'staff' },
  { email: 'sam@example.com', id: 'staff-1', name: 'Sam Staff', role: 'staff' },
  { email: 'gus@example.com', id: 'guest-1', name: 'Gus Guest', role: 'guest' },
];

const searchesFor = (fetchMock: ReturnType<typeof serve>) =>
  fetchMock.mock.calls
    .map(([url]) => decodeURIComponent(url))
    .filter((url) => url.includes('limit=10'));

describe('PanelPersonField', () => {
  it("draws the field's Label component, such as a description button, pointed at its input", async () => {
    state.value = null;
    state.Label = <LabelProbe />;
    serve(() => []);
    render(<PanelPersonField field={field} path="owner" />);
    await settle();

    expect(screen.getByTestId('label-for').textContent).toBe('field-owner-input');
    expect(screen.queryByText('Owner')).toBeNull();
  });

  it('reads "No <label>" when empty, and the field\'s own placeholder wins', async () => {
    state.value = null;
    serve(() => []);
    const { unmount } = render(<PanelPersonField field={field} path="owner" />);
    await settle();

    expect(screen.getByTestId('placeholder').textContent).toBe('No owner');

    unmount();

    const placed = { ...(field as object), admin: { placeholder: 'Unassigned' } } as never;
    render(<PanelPersonField field={placed} path="owner" />);
    await settle();

    expect(screen.getByTestId('placeholder').textContent).toBe('Unassigned');
  });

  it('never reads "No false" for a person field whose label is false', async () => {
    state.value = null;
    serve(() => []);
    const unlabelled = { ...(field as object), label: false, name: 'accountOwner' } as never;
    render(<PanelPersonField field={unlabelled} path="accountOwner" />);
    await settle();

    expect(screen.getByTestId('placeholder').textContent).toBe('No account owner');
  });

  it('asks once for a person the API does not return, such as a deleted or unreadable user', async () => {
    state.value = 'gone';
    const fetchMock = serve(() => []);
    render(<PanelPersonField field={field} path="owner" />);
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('draws the id of a person whose lookup fails, and leaves no unhandled rejection', async () => {
    const unhandled = vi.fn();

    state.value = 'gone';
    process.on('unhandledRejection', unhandled);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));

    render(<PanelPersonField field={field} path="owner" />);
    await settle();
    await new Promise((resolve) => setImmediate(resolve));
    process.off('unhandledRejection', unhandled);

    expect(screen.getByTestId('value').textContent).toContain('gone');
    expect(unhandled).not.toHaveBeenCalled();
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

  it("applies the field's filterOptions to every search, as Payload's relationship input does", async () => {
    state.value = 'me';
    state.filterOptions = { users: { role: { equals: 'staff' } } };
    const fetchMock = serve((url) =>
      url.includes('[role][equals]=staff')
        ? everyone.filter(({ role }) => role === 'staff')
        : everyone,
    );

    render(<PanelPersonField field={field} path="owner" />);
    await settle();
    act(() => select.onMenuOpen?.());
    act(() => select.onInputChange?.('s'));
    await settle();

    const searches = searchesFor(fetchMock);

    expect(searches.length).toBeGreaterThan(0);

    for (const url of searches) expect(url).toContain('[role][equals]=staff');

    expect(screen.getByTestId('options').textContent).not.toContain('guest-1');
  });

  it('offers no one, and no Assign to me, when filterOptions is false', async () => {
    state.value = undefined;
    state.filterOptions = { users: false };
    const fetchMock = serve(() => everyone);
    render(<PanelPersonField field={field} path="owner" />);
    await settle();
    act(() => select.onMenuOpen?.());
    await settle();

    expect(searchesFor(fetchMock)).toHaveLength(0);
    expect(screen.getByTestId('options').textContent).toBe('');
    expect(screen.queryByText('frogbot:panelAssignToMe')).toBeNull();
  });

  it('offers Assign to me only when the filter lets the viewer in', async () => {
    state.value = undefined;
    state.filterOptions = { users: { role: { equals: 'guest' } } };

    serve((url) =>
      url.includes('[role][equals]=guest')
        ? everyone.filter(({ role }) => role === 'guest')
        : everyone,
    );

    render(<PanelPersonField field={field} path="owner" />);
    await settle();

    expect(screen.queryByText('frogbot:panelAssignToMe')).toBeNull();
  });

  it('still finds names when the viewer cannot query the email field', async () => {
    state.value = 'me';
    const fetchMock = serve((url) => (url.includes('[email][like]') ? 400 : everyone.slice(2)));
    render(<PanelPersonField field={field} path="owner" />);
    await settle();
    act(() => select.onInputChange?.('gus'));
    await settle();
    act(() => select.onInputChange?.('gu'));
    await settle();

    expect(screen.getByTestId('options').textContent).toContain('guest-1');
    expect(searchesFor(fetchMock).filter((url) => url.includes('[email][like]'))).toHaveLength(1);
  });
});
