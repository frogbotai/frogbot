import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { admin: { custom: { frogbot: { dateFormatSet: false, weekStartsOn: 1 } } } },
  }),
  useField: () => ({ setValue: vi.fn(), value: null }),
  useTranslation: () => ({ i18n: { language: 'en-US' } }),
}));

const { DateMenu } =
  await import('../../../../../../packages/ui/src/admin/views/List/cellEdit/DateMenu.client');

it('opens the list cell date menu on admin.weekStartsOn', () => {
  const cell = document.createElement('td');
  document.body.append(cell);

  render(
    <DateMenu
      cell={cell}
      field={{ name: 'dueDate', type: 'date' }}
      onPick={() => undefined}
      path="dueDate"
      settling={false}
    />,
  );

  const weekdays = [...document.querySelectorAll('.fb-date-menu__weekday')].map(
    (day) => day.textContent,
  );

  const days = [...document.querySelectorAll<HTMLButtonElement>('.fb-date-menu__day')];
  const leading = days.findIndex((day) => day.dataset.outside === undefined);
  const monthStart = new Date();

  monthStart.setDate(1);

  expect(weekdays).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  expect(leading).toBe((monthStart.getDay() + 6) % 7);
});
