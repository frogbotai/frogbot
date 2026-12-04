import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ComposerSelect } from '../../../../packages/ui/src/chat/composer-select';

const options = [
  { value: 'build', label: 'Build', icon: 'wrench' as const },
  { value: 'plan', label: 'Plan', icon: 'check-list' as const },
  { value: 'auto', label: 'Auto' },
];

describe('ComposerSelect', () => {
  it("shows the selected option's icon and label, and marks it in the menu", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(<ComposerSelect value="plan" options={options} onChange={onChange} />);

    const trigger = screen.getByRole('button', { name: /Plan/ });

    expect(trigger.querySelector('.lucide-check-list-icon')).toBeTruthy();

    await user.click(trigger);

    expect(
      screen
        .getByRole('menuitemradio', { name: /Plan/ })
        .querySelector('.fb-composer-select__check'),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('menuitemradio', { name: /Build/ })
        .querySelector('.fb-composer-select__check'),
    ).toBeNull();
    expect(screen.getByRole('menuitemradio', { name: /Auto/ }).querySelector('svg')).toBeNull();

    fireEvent.click(screen.getByRole('menuitemradio', { name: /Build/ }));

    expect(onChange).toHaveBeenCalledWith('build');
  });

  it('shows the value when no option matches, and keeps its own class', () => {
    render(
      <ComposerSelect
        value="custom"
        options={options}
        onChange={() => undefined}
        aria-label="Mode"
        className="app-mode"
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Mode' });

    expect(trigger.textContent).toBe('custom');
    expect(trigger.className).toContain('fb-composer-select__trigger');
    expect(trigger.className).toContain('app-mode');
  });

  it('shows an option image round in place of its icon', async () => {
    const user = userEvent.setup();

    render(
      <ComposerSelect
        value="ada"
        options={[{ value: 'ada', label: 'Ada', icon: 'wrench', image: '/ada.png' }]}
        onChange={() => undefined}
      />,
    );

    const trigger = screen.getByRole('button', { name: /Ada/ });
    const image = trigger.querySelector('img');

    expect(image?.getAttribute('src')).toBe('/ada.png');
    expect(image?.className).toContain('fb-composer-select__image');
    expect(trigger.querySelector('.lucide-wrench-icon')).toBeNull();

    await user.click(trigger);

    expect(screen.getByRole('menuitemradio', { name: /Ada/ }).querySelector('img')).toBeTruthy();
  });
});
