import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CollectionIcon } from '../../../../../packages/ui/src/admin/elements/CollectionIcon';

describe('CollectionIcon', () => {
  it('draws a built-in icon at the size it is given', () => {
    const { container } = render(<CollectionIcon icon="briefcase" size={16} />);
    const svg = container.querySelector('svg');

    expect(svg?.getAttribute('width')).toBe('16');
    expect(svg?.getAttribute('height')).toBe('16');
  });

  it('ignores the placement props', () => {
    const props = { icon: 'folder', placement: 'sidebar-tree', size: 24, sizeVariant: 'default' };
    const { container } = render(<CollectionIcon {...props} />);

    expect(container.querySelector('svg')?.getAttribute('width')).toBe('24');
  });

  it('draws nothing for an unknown name', () => {
    const { container } = render(<CollectionIcon icon="not-an-icon" size={24} />);

    expect(container.innerHTML).toBe('');
  });
});
