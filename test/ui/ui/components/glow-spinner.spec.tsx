import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { GlowSpinner } from '../../../../packages/ui/src/index';

describe('GlowSpinner', () => {
  it('names what is loading when given a label', () => {
    render(<GlowSpinner label="Saving" />);

    const spinner = screen.getByRole('img', { name: 'Saving' });

    expect(spinner.classList.contains('fb-glow-spinner')).toBe(true);
    expect(spinner.getAttribute('aria-hidden')).toBeNull();
    expect(spinner.querySelector('.fb-glow-spinner__ring')).toBeTruthy();
  });

  it('hides itself from screen readers without a label', () => {
    const { container } = render(<GlowSpinner />);

    const spinner = container.querySelector('.fb-glow-spinner');

    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    expect(spinner?.getAttribute('role')).toBeNull();
  });

  it('sets its size in pixels and keeps the caller class, style and role', () => {
    render(
      <GlowSpinner className="x" label="Saving" role="status" size={12} style={{ margin: 2 }} />,
    );

    const spinner = screen.getByRole('status', { name: 'Saving' });

    expect(spinner.className).toBe('fb-glow-spinner x');
    expect(spinner.style.getPropertyValue('--fb-glow-spinner-size')).toBe('12px');
    expect(spinner.style.margin).toBe('2px');
  });
});
