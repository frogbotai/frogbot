import { render, screen } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  documents: {} as Record<string, Record<string, false | null | Record<string, unknown>>>,
  formValues: {} as Record<string, unknown>,
  requests: [] as { relationTo: string; value: number | string }[][],
  value: undefined as unknown,
}));

vi.mock('@payloadcms/ui', async (importOriginal) => {
  const { createElement } = await import('react');
  const input = (name: string) => () => createElement('input', { 'data-testid': name });

  return {
    ...(await importOriginal<object>()),
    CheckboxField: input('checkbox-input'),
    DateTimeField: input('date-input'),
    EmailField: input('email-input'),
    FieldDescription: ({ description }: { description?: string }) =>
      description ? createElement('p', null, description) : null,
    FieldError: () => null,
    FieldLabel: ({ as: Tag = 'label', label }: { as?: 'label' | 'span'; label?: string }) =>
      createElement(Tag, null, label),
    Link: ({
      children,
      className,
      href,
    }: {
      children: ReactNode;
      className?: string;
      href: string;
    }) => createElement('a', { className, href }, children),
    NumberField: input('number-input'),
    RadioGroupField: input('radio-input'),
    RelationshipField: input('relationship-input'),
    RenderCustomComponent: ({
      CustomComponent,
      Fallback,
    }: {
      CustomComponent?: ReactNode;
      Fallback: ReactNode;
    }) => CustomComponent ?? Fallback,
    SelectField: input('select-input'),
    TextareaField: input('textarea-input'),
    TextField: input('text-input'),
    useConfig: () => ({
      config: { admin: {}, routes: { admin: '/admin', api: '/api' } },
      getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => ({
        admin: { useAsTitle: 'name' },
        slug: collectionSlug,
      }),
    }),
    useField: ({ potentiallyStalePath }: { potentiallyStalePath: string }) => ({
      customComponents: {},
      path: potentiallyStalePath,
      showError: false,
      value: mocks.value,
    }),
    useFormFields: <T,>(selector: (context: [Record<string, { value: unknown }>]) => T) =>
      selector([
        Object.fromEntries(
          Object.entries(mocks.formValues).map(([path, value]) => [path, { value }]),
        ),
      ]),
    useTranslation: () => ({
      i18n: { language: 'en' },
      t: (key: string) => (key === 'general:untitled' ? 'Untitled' : key),
    }),
    withCondition: <T,>(Component: T) => Component,
  };
});

vi.mock('@payloadcms/ui/shared', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  formatDocTitle: ({ data }: { data: { name?: string } }) => data.name ?? 'Untitled',
}));

vi.mock('../../../../../packages/ui/src/admin/fields/RelationshipCell/provider.client', () => ({
  RelationshipProvider: ({ children }: { children: ReactNode }) => children,
  useRelationshipDocuments: () => ({
    documents: mocks.documents,
    getRelationships: (docs: { relationTo: string; value: number | string }[]) => {
      mocks.requests.push(docs);
    },
  }),
}));

const { ReadOnlyField } =
  await import('../../../../../packages/ui/src/admin/fields/ReadOnly/index.client');

const { ViewerTimeClient } =
  await import('../../../../../packages/ui/src/admin/fields/ViewerTime/index.client');

function show(field: Record<string, unknown>, value: unknown, readOnly = true) {
  mocks.value = value;

  return render(
    <ViewerTimeClient now={Date.UTC(2026, 11, 14, 12)} timeZone="UTC">
      <ReadOnlyField
        field={{ label: 'Field', ...field } as unknown as ClientField}
        path={String(field.name)}
        readOnly={readOnly}
      />
    </ViewerTimeClient>,
  );
}

function valueText(container: HTMLElement): string {
  return container.querySelector('.fb-read-only__value')?.textContent ?? '';
}

function expectNoFormElement(container: HTMLElement) {
  expect(container.querySelector('input, textarea, select')).toBeNull();
}

beforeEach(() => {
  mocks.documents = {};
  mocks.formValues = {};
  mocks.requests = [];
});

const farFromTheDate = () =>
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-01T12:00:00.000Z') });

describe('ReadOnlyField', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders Payload's input when the field is editable", () => {
    show({ name: 'title', type: 'text' }, 'Acme', false);

    expect(screen.getByTestId('text-input')).toBeTruthy();
  });

  it('shows text when the config marks the field read-only, without a readOnly prop', () => {
    const { container } = show(
      { name: 'title', type: 'text', admin: { readOnly: true } },
      'Acme',
      false,
    );

    expect(valueText(container)).toBe('Acme');

    expectNoFormElement(container);
  });

  it('keeps line breaks in a textarea, with the label and description', () => {
    const { container } = show(
      {
        name: 'summary',
        type: 'textarea',
        label: 'AI summary',
        admin: { description: 'Written by the agent' },
      },
      'Line one\nLine two',
    );

    expect(valueText(container)).toBe('Line one\nLine two');
    expect(screen.getByText('AI summary')).toBeTruthy();
    expect(screen.getByText('Written by the agent')).toBeTruthy();

    expectNoFormElement(container);
  });

  it('shows a number with grouping, and every value of a hasMany number', () => {
    expect(valueText(show({ name: 'seats', type: 'number' }, 12500).container)).toBe('12,500');
    expect(
      valueText(show({ name: 'scores', type: 'number', hasMany: true }, [1, 2]).container),
    ).toBe('1, 2');
  });

  it('shows text when core marks the field locked by a read-only parent', () => {
    const { container } = show(
      { name: 'title', type: 'text', admin: { custom: { frogbot: { lockedByParent: true } } } },
      'Acme',
      false,
    );

    expect(valueText(container)).toBe('Acme');

    expectNoFormElement(container);
  });

  it('writes a time-zone date in the zone it was saved in, as the list cell does', () => {
    farFromTheDate();
    mocks.formValues = { startsAt_tz: 'America/New_York' };

    const { container } = show(
      {
        name: 'startsAt',
        type: 'date',
        timezone: true,
        admin: { date: { pickerAppearance: 'dayAndTime' } },
      },
      '2026-12-20T03:00:00.000Z',
    );

    expect(valueText(container)).toMatch(/Dec 19/);
    expect(valueText(container)).toMatch(/10/);
  });

  it('writes a day-only date as FrogBot views do', () => {
    farFromTheDate();
    const { container } = show(
      { name: 'closeDate', type: 'date', admin: { date: { pickerAppearance: 'dayOnly' } } },
      '2026-12-20T12:00:00.000Z',
    );

    expect(container.querySelector('time')?.getAttribute('dateTime')).toBeTruthy();
    expect(valueText(container)).toMatch(/Dec 20/);

    expectNoFormElement(container);
  });

  it('shows a select option by its label, and every option of a hasMany select', () => {
    const options = [
      { label: 'Qualified lead', value: 'qualified' },
      { label: 'Won', value: 'won' },
    ];

    expect(valueText(show({ name: 'stage', type: 'select', options }, 'qualified').container)).toBe(
      'Qualified lead',
    );
    expect(
      valueText(
        show({ name: 'stages', type: 'select', hasMany: true, options }, ['qualified', 'won'])
          .container,
      ),
    ).toBe('Qualified lead, Won');
  });

  it('keeps the coloured pill of a select with option colours', () => {
    const { container } = show(
      {
        name: 'stage',
        type: 'select',
        options: [{ label: 'Won', value: 'won' }],
        admin: { custom: { frogbot: { optionColors: { won: 'green' } } } },
      },
      'won',
    );

    const pill = container.querySelector('.fb-option-pill--green');

    expect(pill?.textContent).toBe('Won');
  });

  it('shows a radio option by its label', () => {
    const { container } = show(
      { name: 'size', type: 'radio', options: [{ label: 'Small', value: 's' }] },
      's',
    );

    expect(valueText(container)).toBe('Small');
  });

  it('shows a checkbox as Yes or No', () => {
    expect(valueText(show({ name: 'signed', type: 'checkbox' }, true).container)).toBe('Yes');
    expect(valueText(show({ name: 'signed', type: 'checkbox' }, null).container)).toBe('No');
  });

  it('shows an email as plain text', () => {
    const { container } = show({ name: 'email', type: 'email' }, 'sam@example.com');

    expect(valueText(container)).toBe('sam@example.com');
    expect(container.querySelector('a')).toBeNull();
  });

  it('shows related records as linked titles with no chip', () => {
    mocks.documents = {
      companies: { '7': { id: 7, name: 'Acme' }, '8': { id: 8, name: 'Globex' } },
    };

    const { container } = show(
      { name: 'companies', type: 'relationship', relationTo: 'companies', hasMany: true },
      [7, { id: 8, name: 'Globex' }],
    );

    const links = [...container.querySelectorAll('a.fb-read-only__link')];

    expect(links.map((link) => link.textContent)).toEqual(['Acme', 'Globex']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/admin/collections/companies/7',
      '/admin/collections/companies/8',
    ]);
    expect(valueText(container)).toBe('Acme, Globex');
    expect(container.querySelector('.fb-entity-chip, .fb-person-chip')).toBeNull();
  });

  it('asks for the related records it has not loaded, polymorphic ones by collection', () => {
    show(
      { name: 'link', type: 'relationship', relationTo: ['deals', 'users'] },
      {
        relationTo: 'users',
        value: 3,
      },
    );

    expect(mocks.requests).toEqual([[{ relationTo: 'users', value: 3 }]]);
  });

  it.each<[string, Record<string, unknown>, unknown]>([
    ['text', { type: 'text' }, null],
    ['textarea', { type: 'textarea' }, ''],
    ['number', { type: 'number' }, undefined],
    ['date', { type: 'date' }, null],
    ['select', { type: 'select', options: ['a'] }, null],
    ['relationship', { type: 'relationship', relationTo: 'users', hasMany: true }, []],
  ])('shows a dash for an empty %s', (_, field, value) => {
    const { container } = show({ name: 'empty', ...field }, value);

    expect(valueText(container)).toBe('—');

    expectNoFormElement(container);
  });
});
