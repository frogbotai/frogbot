import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OptionMenu } from '../../../../../../packages/ui/src/admin/views/List/cellEdit/OptionMenu.client';

const mocks = vi.hoisted(() => ({ setValue: vi.fn(), value: 'medium' as unknown }));

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { admin: { user: 'users' }, routes: { api: '/api' } },
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) =>
      collectionSlug === 'users' ? { admin: { useAsTitle: 'name' } } : undefined,
  }),
  useField: () => ({ setValue: mocks.setValue, value: mocks.value }),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }),
}));

vi.mock('../../../../../../packages/ui/src/admin/views/List/cellEdit/CellPopover.client', () => ({
  CellPopover: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}));

const priority = (required: boolean) =>
  ({
    name: 'priority',
    label: 'Priority',
    options: [
      { label: 'Low', value: 'low' },
      { label: 'Medium', value: 'medium' },
      { label: 'High', value: 'high' },
    ],
    required,
    type: 'select',
  }) as ClientField;

function renderMenu({
  field,
  required = false,
  settling = false,
}: { field?: ClientField; required?: boolean; settling?: boolean } = {}) {
  const onPick = vi.fn();
  const cell = document.createElement('td');

  render(
    <OptionMenu
      cell={cell}
      field={field ?? priority(required)}
      onPick={onPick}
      path="priority"
      settling={settling}
    />,
  );

  return { input: screen.getByRole('combobox'), onPick };
}

const options = () => screen.getAllByRole('option').map((option) => option.textContent);

beforeEach(() => {
  mocks.setValue.mockClear();
  mocks.value = 'medium';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OptionMenu', () => {
  it('focuses its filter as it opens and checks the current option', () => {
    const { input } = renderMenu();

    expect(document.activeElement).toBe(input);
    expect(options()).toEqual(['Low', 'Medium', 'High', 'No value']);
    expect(screen.getByRole('option', { name: 'Medium' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('offers "No value" only when the field is optional', () => {
    renderMenu({ required: true });

    expect(options()).toEqual(['Low', 'Medium', 'High']);
  });

  it('opens on the current option, so Enter right away keeps it', () => {
    mocks.value = 'high';

    const { input, onPick } = renderMenu({ required: true });

    expect(screen.getByRole('option', { name: 'High' }).hasAttribute('data-active')).toBe(true);

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.setValue).not.toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith('saved', expect.anything());
  });

  it('moves with the arrows, and Enter on the current option keeps it', () => {
    const { input, onPick } = renderMenu();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.setValue).not.toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith('saved', expect.anything());
    expect(screen.getByRole('option', { name: 'Medium' }).hasAttribute('data-active')).toBe(true);
  });

  it('filters as you type and Enter picks the first match', () => {
    const { input, onPick } = renderMenu();

    fireEvent.change(input, { target: { value: 'hi' } });

    expect(options()).toEqual(['High']);

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.setValue).toHaveBeenCalledWith('high');
    expect(onPick).toHaveBeenCalledWith('saved', expect.objectContaining({ value: 'high' }));
  });

  it('picks with Tab and moves on, or back with Shift+Tab', () => {
    const { input, onPick } = renderMenu();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Tab' });

    expect(mocks.setValue).toHaveBeenCalledWith('high');
    expect(onPick).toHaveBeenLastCalledWith('next', expect.objectContaining({ value: 'high' }));

    fireEvent.keyDown(input, { key: 'Tab', shiftKey: true });

    expect(onPick).toHaveBeenLastCalledWith('prev', expect.anything());
  });

  it('picks "No value" as an empty value', () => {
    const { onPick } = renderMenu();

    fireEvent.click(screen.getByRole('option', { name: 'No value' }));

    expect(mocks.setValue).toHaveBeenCalledWith(null);
    expect(onPick).toHaveBeenCalledWith('saved', expect.objectContaining({ value: null }));
  });

  it('lists plain labels for a select without option colors, as its cell shows them', () => {
    renderMenu();

    expect(document.querySelectorAll('.fb-option-pill')).toHaveLength(0);
  });

  it('shows each option as a pill when the select has option colors', () => {
    const field = {
      ...priority(false),
      admin: { custom: { frogbot: { optionColors: { high: 'red' } } } },
    } as ClientField;

    renderMenu({ field });

    expect(document.querySelectorAll('.fb-option-pill')).toHaveLength(3);
    expect(document.querySelector('.fb-option-pill--red')?.textContent).toBe('High');
  });

  it('shows an avatar beside each person in a relationship to users', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json({ docs: [{ email: 'ada@example.com', id: 1, name: 'Ada Lovelace' }] }),
        ),
      ),
    );

    mocks.value = undefined;

    renderMenu({
      field: { name: 'assignee', relationTo: 'users', type: 'relationship' } as ClientField,
    });

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));

    const ada = screen.getAllByRole('option')[0];

    expect(ada.querySelector('.fb-user-avatar')?.textContent).toBe('AL');
    expect(ada.textContent).toContain('Ada Lovelace');
  });
});
