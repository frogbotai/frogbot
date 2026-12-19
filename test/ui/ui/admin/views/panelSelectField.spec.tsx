import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Option = { label: string; value: string };

type SelectProps = {
  disabled?: boolean;
  formatOptionLabel: (option: Option, meta: { context: 'menu' | 'value' }) => ReactNode;
  isClearable?: boolean;
  onChange: (option: null | Option | Option[]) => void;
  options: Option[];
  placeholder?: unknown;
  value: Option[];
};

const mocks = vi.hoisted(() => ({
  disabled: false,
  selectFilterOptions: undefined as Array<string | { value: string }> | undefined,
  select: undefined as SelectProps | undefined,
  setValue: vi.fn(),
  value: 'in-review' as null | string | string[],
}));

vi.mock('@payloadcms/ui', () => ({
  FieldError: () => null,
  RenderCustomComponent: ({ Fallback }: { Fallback: ReactNode }) => Fallback,
  useFormFields: () => undefined,
  FieldLabel: ({ label }: { label: string }) => <label>{label}</label>,
  ReactSelect: (props: SelectProps) => {
    mocks.select = props;

    return (
      <div>
        <div data-testid="value">
          {props.value.map((option) => (
            <span key={option.value}>{props.formatOptionLabel(option, { context: 'value' })}</span>
          ))}
        </div>
        <ul data-testid="menu">
          {props.options.map((option) => (
            <li key={option.value}>
              <button onClick={() => props.onChange(option)} type="button">
                {props.formatOptionLabel(option, { context: 'menu' })}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  },
  useField: () => ({
    disabled: mocks.disabled,
    selectFilterOptions: mocks.selectFilterOptions,
    setValue: mocks.setValue,
    showError: false,
    value: mocks.value,
  }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

const { PanelSelectField } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelSelectField.client.js');

const status = {
  name: 'status',
  type: 'select',
  label: 'Status',
  required: true,
  options: [
    { label: 'To do', value: 'todo' },
    { label: 'In progress', value: 'in-progress' },
    { label: 'In review', value: 'in-review' },
    { label: 'Done', value: 'done' },
  ],
  admin: {
    custom: {
      frogbot: {
        optionColors: { done: 'green', 'in-progress': 'blue', 'in-review': 'purple', todo: 'gray' },
      },
    },
  },
} as never;

beforeEach(() => {
  mocks.disabled = false;
  mocks.selectFilterOptions = undefined;
  mocks.setValue.mockReset();
  mocks.value = 'in-review';
});

describe('PanelSelectField', () => {
  it('shows the value as the OptionPill of its color', () => {
    render(<PanelSelectField field={status} path="status" />);

    const pill = screen.getByTestId('value').querySelector('.fb-option-pill');

    expect(pill?.className).toContain('fb-option-pill--purple');
    expect(pill?.textContent).toBe('In review');
  });

  it('draws every option as its pill and checks only the current one', () => {
    render(<PanelSelectField field={status} path="status" />);

    const menu = screen.getByTestId('menu');

    expect([...menu.querySelectorAll('.fb-option-pill')].map((pill) => pill.className)).toEqual([
      'fb-option-pill fb-option-pill--gray',
      'fb-option-pill fb-option-pill--blue',
      'fb-option-pill fb-option-pill--purple',
      'fb-option-pill fb-option-pill--green',
    ]);
    expect(menu.querySelectorAll('.fb-panel-select__check')).toHaveLength(1);
    expect(menu.querySelectorAll('li')[2].querySelector('.fb-panel-select__check')).not.toBeNull();
  });

  it('offers no clear on a required field, and clears an optional one to null', () => {
    const { rerender } = render(<PanelSelectField field={status} path="status" />);

    expect(mocks.select?.isClearable).toBe(false);

    rerender(
      <PanelSelectField
        field={{ ...(status as object), required: false } as never}
        path="status"
      />,
    );

    expect(mocks.select?.isClearable).toBe(true);

    mocks.select?.onChange(null);

    expect(mocks.setValue).toHaveBeenCalledWith(null);
  });

  it('saves the picked option’s value', () => {
    render(<PanelSelectField field={status} path="status" />);
    fireEvent.click(screen.getByText('Done'));

    expect(mocks.setValue).toHaveBeenCalledWith('done');
  });

  it('keeps a hasMany select’s values as a list', () => {
    mocks.value = ['todo'];

    render(
      <PanelSelectField field={{ ...(status as object), hasMany: true } as never} path="status" />,
    );

    mocks.select?.onChange([
      { label: 'To do', value: 'todo' },
      { label: 'Done', value: 'done' },
    ]);

    expect(mocks.setValue).toHaveBeenCalledWith(['todo', 'done']);
  });

  it('lists only the options filterOptions allows', () => {
    mocks.selectFilterOptions = ['todo', { value: 'done' }];
    render(<PanelSelectField field={status} path="status" />);

    expect(mocks.select?.options.map((option) => option.label)).toEqual(['To do', 'Done']);
    expect(screen.getByTestId('value').textContent).toBe('In review');
  });

  it('offers no clear on an optional select with admin.isClearable: false', () => {
    const field = status as { admin: object };

    render(
      <PanelSelectField
        field={
          { ...field, admin: { ...field.admin, isClearable: false }, required: false } as never
        }
        path="status"
      />,
    );

    expect(mocks.select?.isClearable).toBe(false);
  });

  it('cannot be changed while form state is disabled', () => {
    mocks.disabled = true;
    render(<PanelSelectField field={status} path="status" />);

    expect(mocks.select?.disabled).toBe(true);
  });

  it('gives an empty hasMany select with option colors "No <label>", unless it has its own', () => {
    mocks.value = [];
    const labels = {
      admin: { custom: { frogbot: { optionColors: { bug: 'red', feature: 'blue' } } } },
      hasMany: true,
      label: 'Labels',
      name: 'labels',
      options: [
        { label: 'Bug', value: 'bug' },
        { label: 'Feature', value: 'feature' },
      ],
      type: 'select',
    };

    const { unmount } = render(<PanelSelectField field={labels as never} path="labels" />);

    expect(mocks.select?.placeholder).toBe('No labels');

    unmount();

    const own = { ...labels, admin: { ...labels.admin, placeholder: 'Pick labels' } };
    render(<PanelSelectField field={own as never} path="labels" />);

    expect(mocks.select?.placeholder).toBe('Pick labels');
  });
});
