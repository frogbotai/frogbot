import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { iconNames as configuredIconNames } from '../../../../packages/frogbot/src/admin/icons';
import { iconNames, iconRegistry, isIconName } from '../../../../packages/ui/src/icons/registry';

describe('iconRegistry', () => {
  it('maps every component icon export to a sorted kebab-case name', () => {
    expect(iconNames).toEqual([...iconNames].sort());
    expect(iconNames).not.toContain('create-lucide');
    expect(iconNames).toEqual(configuredIconNames);
  });

  it('names brand logos with a brand- prefix', () => {
    expect(iconNames).toContain('brand-discover');
    expect(iconNames).toContain('brand-visa');
    expect(iconNames).toContain('brand-git-hub');
    expect(iconNames).not.toContain('discover');
    expect(iconNames).not.toContain('visa');
  });

  it.each(iconNames.filter((name) => name.startsWith('brand-')))(
    'paints %s with a fill or a stroke, so it shows as an admin icon',
    (name) => {
      const { container } = render(createElement(iconRegistry[name], { size: 24 }));
      const svg = container.querySelector('svg')!;
      const stroked = Number(svg.getAttribute('stroke-width') ?? 2) > 0;
      const filled = [...svg.querySelectorAll('*')].some((element) => {
        const fill = element.getAttribute('fill');

        return fill !== null && fill !== 'none';
      });

      expect(stroked || filled).toBe(true);
    },
  );

  it('keeps bubble-chat consumers on the complete dot-free drawing', () => {
    const { container } = render(createElement(iconRegistry['bubble-chat'], { size: 20 }));
    const svg = container.querySelector('svg');

    expect(svg?.getAttribute('class')).toContain('lucide-bubble-chat-icon');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.querySelector('circle')).toBeNull();
    expect(svg?.querySelector('path')?.getAttribute('d')).toMatch(/Z$/);
    expect(svg?.getAttribute('stroke')).toBe('currentColor');
  });

  it('identifies registered icon names', () => {
    expect(isIconName('robot')).toBe(true);
    expect(isIconName('unknown')).toBe(false);
  });
});
