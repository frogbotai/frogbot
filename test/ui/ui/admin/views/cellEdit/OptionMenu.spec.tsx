import { fireEvent, render, screen } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OptionMenu } from '../../../../../../packages/ui/src/admin/views/List/cellEdit/OptionMenu.client';

const mocks = vi.hoisted(() => ({ setValue: vi.fn(), value: 'medium' as unknown }));

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { api: '/api' } }, getEntityConfig: () => undefined }),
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

function renderMenu({ required = false, settling = false } = {}) {
  const onPick = vi.fn();
  const cell = document.createElement('td');

  render(
    <OptionMenu
      cell={cell}
      field={priority(required)}
      onPick={onPick}
      path="priority"
      settling={settling}
    />,
  );

  return { input: screen.getByRole('combobox', { name: 'Filter Priority' }), onPick };
}

const options = () => screen.getAllByRole('option').map((option) => option.textContent);

beforeEach(() => {
  mocks.setValue.mockClear();
  mocks.value = 'medium';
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

  it('moves with the arrows, and Enter on the current option keeps it', () => {
    const { input, onPick } = renderMenu();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.setValue).not.toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith('saved');
    expect(screen.getByRole('option', { name: 'Medium' }).hasAttribute('data-active')).toBe(true);
  });

  it('filters as you type and Enter picks the first match', () => {
    const { input, onPick } = renderMenu();

    fireEvent.change(input, { target: { value: 'hi' } });

    expect(options()).toEqual(['High']);

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.setValue).toHaveBeenCalledWith('high');
    expect(onPick).toHaveBeenCalledWith('saved');
  });

  it('picks with Tab and moves on, or back with Shift+Tab', () => {
    const { input, onPick } = renderMenu();

    fireEvent.keyDown(input, { key: 'Tab' });

    expect(mocks.setValue).toHaveBeenCalledWith('low');
    expect(onPick).toHaveBeenLastCalledWith('next');

    fireEvent.keyDown(input, { key: 'Tab', shiftKey: true });

    expect(onPick).toHaveBeenLastCalledWith('prev');
  });

  it('picks "No value" as an empty value', () => {
    const { onPick } = renderMenu();

    fireEvent.click(screen.getByRole('option', { name: 'No value' }));

    expect(mocks.setValue).toHaveBeenCalledWith(null);
    expect(onPick).toHaveBeenCalledWith('saved');
  });
});
