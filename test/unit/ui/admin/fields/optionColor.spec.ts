import { describe, expect, it } from 'vitest';

import { resolveEventColor } from '../../../../../packages/ui/src/admin/fields/optionColor';

describe('option colors', () => {
  it("colors an event with its select option's color, not the raw value", () => {
    const optionColors = { call: 'green', meeting: 'blue' } as const;
    const color = (value: unknown) => resolveEventColor({ optionColors, value });

    expect(color('call')).toBe('var(--color-border-success-strong)');
    expect(color('meeting')).toBe('var(--special-multiplayer-blue)');
    expect(color('meeting')).not.toBe(color('call'));
    expect(color(['meeting', 'call'])).toBe('var(--special-multiplayer-blue)');
    expect(color('unlisted')).toBe('var(--color-border-strong)');
    expect([undefined, null, '', []].map(color)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(resolveEventColor({ value: 'call' })).toBeUndefined();
  });
});
