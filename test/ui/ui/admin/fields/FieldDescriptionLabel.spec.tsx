import type { I18nClient } from '@payloadcms/translations';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClientField, Field } from 'payload';
import { afterEach, describe, expect, it, vi } from 'vitest';

const form = vi.hoisted(() => ({ editDepth: 1 }));

vi.mock('@payloadcms/ui', () => ({
  FieldLabel: ({
    as: Element = 'label',
    hasRequiredAccessibleState,
    htmlFor,
    label,
    path,
    required,
  }: {
    as?: 'label' | 'span';
    hasRequiredAccessibleState?: boolean;
    htmlFor?: string;
    label?: string;
    path?: string;
    required?: boolean;
  }) =>
    path ? (
      <Element className="field-label" htmlFor={Element === 'label' ? htmlFor : undefined}>
        {label}
        {required && (
          <span aria-hidden={hasRequiredAccessibleState || undefined} className="required">
            *
          </span>
        )}
      </Element>
    ) : (
      <span className="field-label unstyled">{label}</span>
    ),
  useEditDepth: () => form.editDepth,
  useForm: () => ({ uuid: 'form-1' }),
  useTranslation: () => ({ i18n: { fallbackLanguage: 'en', language: 'en' } }),
}));

const { FieldDescriptionLabel, NoFieldDescription } =
  await import('../../../../../packages/ui/src/admin/fields/FieldDescriptionLabel/index.js');

const i18n = {
  fallbackLanguage: 'en',
  language: 'en',
  t: (key: string) => key,
} as unknown as I18nClient;

function renderLabel({
  description,
  path = 'priority',
  required = false,
  type = 'select',
}: {
  description?: unknown;
  path?: string;
  required?: boolean;
  type?: string;
}) {
  const field = { name: 'priority', type, admin: { description } } as unknown as Field;
  const clientField = { name: 'priority', type, label: 'Priority', required } as ClientField;

  return render(
    <FieldDescriptionLabel clientField={clientField} field={field} i18n={i18n} path={path} />,
  );
}

describe('FieldDescriptionLabel', () => {
  afterEach(() => {
    form.editDepth = 1;
  });

  it('draws the label, asterisk and an info button named after the label', () => {
    renderLabel({ description: 'How soon', required: true });

    expect(screen.getByText('Priority').closest('label')?.textContent).toBe('Priority*');
    expect(screen.getByRole('button', { name: 'About Priority' })).toBeTruthy();
    expect(screen.queryByText('How soon')).toBeNull();
  });

  it('shows the description on keyboard focus, links it, and closes on Escape', async () => {
    const user = userEvent.setup();

    renderLabel({ description: 'How soon' });

    await user.tab();

    const button = screen.getByRole('button', { name: 'About Priority' });
    const tooltip = await screen.findByRole('tooltip');

    expect(document.activeElement).toBe(button);
    expect(tooltip.textContent).toBe('How soon');
    expect(button.getAttribute('aria-describedby')).toBe(tooltip.id);

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

    expect(button.hasAttribute('aria-describedby')).toBe(false);
  });

  it('opens on a press and closes on a press elsewhere', async () => {
    const user = userEvent.setup();

    renderLabel({ description: 'How soon' });

    await user.pointer({
      keys: '[TouchA]',
      target: screen.getByRole('button', { name: 'About Priority' }),
    });

    expect((await screen.findByRole('tooltip')).textContent).toBe('How soon');

    await user.pointer({ keys: '[TouchA]', target: document.body });

    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it.each([
    ['a string', 'How soon'],
    ['a per-language object', { de: 'Wie bald', en: 'How soon' }],
    ['a function', ({ t }: { t: (key: string) => string }) => t('How soon')],
  ])('resolves %s description', async (_, description) => {
    const user = userEvent.setup();

    renderLabel({ description });

    await user.tab();

    expect((await screen.findByRole('tooltip')).textContent).toBe('How soon');
  });

  it('draws the plain label and no button without a description', () => {
    renderLabel({ description: undefined, required: true });

    expect(screen.getByText('Priority').closest('label')?.textContent).toBe('Priority*');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('draws no button in a list column header, which passes no path', () => {
    renderLabel({ description: 'How soon', path: '' });

    expect(screen.getByText('Priority')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    [1, 'select', 'input-details__priority-form-1'],
    [1, 'text', 'field-details__priority-form-1'],
    [1, 'textarea', 'field-details__priority-form-1'],
    [1, 'date', 'date-input-details__priority-form-1'],
    [1, 'checkbox', 'field-details__priority-form-1'],
    [1, 'email', 'field-details__priority'],
    [1, 'number', 'field-details__priority'],
    [2, 'text', 'field-details__priority-2-form-1'],
    [2, 'select', 'input-details__priority-2-form-1'],
    [2, 'email', 'field-details__priority'],
  ])('at edit depth %i points a %s label at the id Payload gives its input', (depth, type, id) => {
    form.editDepth = depth;

    renderLabel({ description: 'How soon', path: 'details.priority', type });

    expect(screen.getByText('Priority').closest('label')?.getAttribute('for')).toBe(id);
  });

  it.each([
    ['text', true],
    ['select', true],
    ['email', true],
    ['code', true],
    ['json', true],
    ['richText', true],
    ['textarea', false],
    ['number', false],
  ])('hides a %s asterisk from screen readers as Payload does: %s', (type, hidden) => {
    renderLabel({ description: 'How soon', required: true, type });

    const asterisk = screen.getByText('*');

    expect(asterisk.getAttribute('aria-hidden')).toBe(hidden ? 'true' : null);
  });

  it.each([
    ['upload', 'SPAN'],
    ['code', 'SPAN'],
    ['json', 'SPAN'],
    ['text', 'LABEL'],
  ])('draws a %s label as a %s, as Payload does', (type, tag) => {
    renderLabel({ description: 'How soon', type });

    expect(screen.getByText('Priority').tagName).toBe(tag);
  });

  it('keeps app CSS able to restyle the button with one class', () => {
    renderLabel({ description: 'How soon' });

    const button = screen.getByRole('button', { name: 'About Priority' });

    expect(button.classList.contains('fb-field-description-label__button')).toBe(true);
    expect(button.closest('.fb-field-description-label.field-label')).toBeTruthy();
  });

  it('draws nothing in the Description slot', () => {
    const { container } = render(<NoFieldDescription />);

    expect(container.innerHTML).toBe('');
  });
});
