import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { BashToolRender, EditToolRender } from '../../../../packages/ui/src/exports/chat-tools';

it('renders open coding cards without a React warning', () => {
  const reported = vi.spyOn(console, 'error').mockImplementation(() => {});

  const part = (toolName: string, input: object, output: object) => ({
    type: 'dynamic-tool' as const,
    toolName,
    toolCallId: toolName,
    state: 'output-available' as const,
    input,
    output,
  });

  const { container } = render(
    <>
      <BashToolRender part={part('bash', { command: 'pnpm test' }, { output: 'no', exit: 1 })} />
      <EditToolRender
        part={part(
          'edit',
          { path: 'a.ts', oldString: 'a', newString: 'b' },
          { path: 'a.ts', replacements: 1 },
        )}
      />
    </>,
  );

  for (const header of container.querySelectorAll('.fb-tool-card__header')) fireEvent.click(header);

  expect(screen.getByTestId('bash-terminal')).toBeTruthy();
  expect(screen.getByTestId('edit-diff')).toBeTruthy();
  expect(reported.mock.calls).toEqual([]);
});
