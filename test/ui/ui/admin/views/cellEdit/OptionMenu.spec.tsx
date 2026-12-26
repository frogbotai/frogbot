import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OptionMenu } from '../../../../../../packages/ui/src/admin/views/List/cellEdit/OptionMenu.client';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { admin: { user: 'users' }, routes: { api: '/api' } },
    getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) =>
      collectionSlug === 'users' ? { admin: { useAsTitle: 'name' } } : undefined,
  }),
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
  value = 'medium',
}: { field?: ClientField; required?: boolean; settling?: boolean; value?: null | string } = {}) {
  const onChange = vi.fn();
  const onPick = vi.fn();
  const cell = document.createElement('td');

  render(
    <OptionMenu
      cell={cell}
      field={field ?? priority(required)}
      onChange={onChange}
      onPick={onPick}
      path="priority"
      settling={settling}
      value={value}
    />,
  );

  return { input: screen.getByRole('combobox'), onChange, onPick };
}

const options = () => screen.getAllByRole('option').map((option) => option.textContent);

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
    const { input, onChange, onPick } = renderMenu({ required: true, value: 'high' });

    expect(screen.getByRole('option', { name: 'High' }).hasAttribute('data-active')).toBe(true);

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith('saved');
  });

  it('moves with the arrows, and Enter on the current option keeps it', () => {
    const { input, onChange, onPick } = renderMenu();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).not.toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith('saved');
    expect(screen.getByRole('option', { name: 'Medium' }).hasAttribute('data-active')).toBe(true);
  });

  it('filters as you type and Enter picks the first match', () => {
    const { input, onChange, onPick } = renderMenu();

    fireEvent.change(input, { target: { value: 'hi' } });

    expect(options()).toEqual(['High']);

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('high', 'High');
    expect(onPick).toHaveBeenCalledWith('saved');
  });

  it('picks with Tab and moves on, or back with Shift+Tab', () => {
    const { input, onChange, onPick } = renderMenu();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Tab' });

    expect(onChange).toHaveBeenCalledWith('high', 'High');
    expect(onPick).toHaveBeenLastCalledWith('next');

    fireEvent.keyDown(input, { key: 'Tab', shiftKey: true });

    expect(onPick).toHaveBeenLastCalledWith('prev');
  });

  it('picks "No value" as an empty value', () => {
    const { onChange, onPick } = renderMenu();

    fireEvent.click(screen.getByRole('option', { name: 'No value' }));

    expect(onChange).toHaveBeenCalledWith(null, 'No value');
    expect(onPick).toHaveBeenCalledWith('saved');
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

    renderMenu({
      field: { name: 'assignee', relationTo: 'users', type: 'relationship' } as ClientField,
      value: null,
    });

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));

    const ada = screen.getAllByRole('option')[0];

    expect(ada.querySelector('.fb-user-avatar')?.textContent).toBe('AL');
    expect(ada.textContent).toContain('Ada Lovelace');
  });
});
