import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fields: {} as Record<string, { customComponents?: { Label?: unknown } }>,
  value: undefined as unknown,
}));

vi.mock('@payloadcms/ui', () => ({
  FieldError: () => null,
  FieldLabel: ({ htmlFor, label, path }: { htmlFor?: string; label?: string; path?: string }) =>
    path ? (
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
    ) : (
      <span className="field-label unstyled">{label}</span>
    ),
  ReactSelect: ({ inputId }: { inputId: string }) => <input id={inputId} />,
  RenderCustomComponent: ({
    CustomComponent,
    Fallback,
  }: {
    CustomComponent?: ReactNode;
    Fallback: ReactNode;
  }) => CustomComponent || Fallback,
  useEditDepth: () => 1,
  useField: () => ({ setValue: vi.fn(), showError: false, value: mocks.value }),
  useForm: () => ({ uuid: 'form-1' }),
  useFormFields: (selector: (state: [typeof mocks.fields]) => unknown) => selector([mocks.fields]),
  useTranslation: () => ({
    i18n: { fallbackLanguage: 'en', language: 'en', t: (key: string) => key },
  }),
  withCondition: (Component: unknown) => Component,
}));

vi.mock('../../../../../packages/ui/src/admin/fields/ViewerTime/index.client.js', () => ({
  useRecordDateContext: () => ({}),
}));

vi.mock('../../../../../packages/ui/src/admin/views/List/cellEdit/DateMenu.client.js', () => ({
  DateMenu: () => null,
  isDateMenuField: (field: { type: string }) => field.type === 'date',
}));

vi.mock('../../../../../packages/ui/src/admin/views/List/cellEdit/OptionMenu.client.js', () => ({
  OptionMenu: () => null,
}));

const { FieldDescriptionLabelClient } =
  await import('../../../../../packages/ui/src/admin/fields/FieldDescriptionLabel/index.client.js');

const { PanelMenuProperty } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelMenuProperty.client.js');

const { PanelSelectField } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelSelectField.client.js');

function optIn(path: string, label: string, type: string) {
  mocks.fields[path] = {
    customComponents: {
      Label: (
        <FieldDescriptionLabelClient
          description={`About ${label.toLowerCase()}`}
          label={label}
          path={path}
          type={type}
        />
      ),
    },
  };
}

const priority = {
  name: 'priority',
  type: 'select',
  label: 'Priority',
  options: [{ label: 'High', value: 'high' }],
} as const;

const dueDate = { name: 'dueDate', type: 'date', label: 'Due Date' } as const;

const tags = {
  name: 'tags',
  type: 'select',
  hasMany: true,
  label: 'Tags',
  options: [{ label: 'Bug', value: 'bug' }],
  admin: { custom: { frogbot: { optionColors: { bug: 'red' } } } },
} as const;

beforeEach(() => {
  mocks.fields = {};
  mocks.value = undefined;
});

describe('record panel rows with admin.descriptionAppearance', () => {
  it.each([
    ['select', priority, 'Priority'],
    ['date', dueDate, 'Due Date'],
  ] as const)(
    'puts the info button in a %s menu row label, pointed at its value button',
    async (_, field, label) => {
      optIn(field.name, label, field.type);
      const user = userEvent.setup();

      const { container } = render(
        <PanelMenuProperty field={field as never} path={field.name} readOnly={false} />,
      );

      const row = container.querySelector('.field-type');
      const wrap = row?.firstElementChild;
      const button = screen.getByRole('button', { name: `About ${label}` });

      expect(wrap?.classList.contains('fb-field-description-label')).toBe(true);
      expect(wrap?.classList.contains('field-label')).toBe(true);
      expect(wrap?.contains(button)).toBe(true);
      expect(screen.getByText(label).closest('label')?.getAttribute('for')).toBe(
        `field-${field.name}`,
      );
      expect(container.querySelector(`#field-${field.name}`)?.tagName).toBe('BUTTON');

      await user.hover(button);

      expect((await screen.findByRole('tooltip')).textContent).toBe(`About ${label.toLowerCase()}`);
    },
  );

  it('puts the info button in the select row label, pointed at its input', () => {
    optIn('tags', 'Tags', 'select');

    const { container } = render(
      <PanelSelectField field={tags as never} path="tags" readOnly={false} />,
    );

    const wrap = container.querySelector('.field-type')?.firstElementChild;

    expect(wrap?.classList.contains('fb-field-description-label')).toBe(true);
    expect(screen.getByRole('button', { name: 'About Tags' })).toBeTruthy();
    expect(screen.getByText('Tags').closest('label')?.getAttribute('for')).toBe(
      container.querySelector('input')?.id,
    );
  });

  it('keeps the row its own label without a Label component', () => {
    const { container } = render(
      <PanelMenuProperty field={priority as never} path="priority" readOnly={false} />,
    );

    expect(container.querySelector('.field-type > label.field-label')?.textContent).toBe(
      'Priority',
    );
    expect(screen.queryByRole('button', { name: 'About Priority' })).toBeNull();
  });

  it("draws a developer's own Label component as is", () => {
    mocks.fields.priority = { customComponents: { Label: <span>Mine</span> } };

    render(<PanelMenuProperty field={priority as never} path="priority" readOnly={false} />);

    expect(screen.getByText('Mine')).toBeTruthy();
    expect(screen.queryByText('Priority')).toBeNull();
  });
});
