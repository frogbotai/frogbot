import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { DetailSelect } from '../../../../packages/ui/src/chat/detail-select';
import { toolCardStatus } from '../../../../packages/ui/src/chat/tool-card';
import type { ToolPartValue } from '../../../../packages/ui/src/chat/tool-registry';

describe('DetailSelect', () => {
  it('names the current level for screen readers and in a tooltip, and marks it in the menu', async () => {
    const user = userEvent.setup();

    render(<DetailSelect value="focus" onChange={vi.fn()} />);

    const trigger = screen.getByRole('button', { name: 'Detail: Focus' });

    expect(trigger.getAttribute('title')).toBe('Detail: Focus');

    await user.click(trigger);

    expect(screen.getByRole('menuitemradio', { name: /Focus/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('menuitemradio', { name: /Normal/ }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });
});

describe('toolCardStatus', () => {
  it('shows a call still running when the person stopped the turn as stopped', () => {
    const running = { type: 'tool-scan', toolCallId: 'a', state: 'input-available', input: {} };

    expect(toolCardStatus(running as ToolPartValue)).toBe('running');
    expect(toolCardStatus(running as ToolPartValue, true)).toBe('stopped');
  });
});
