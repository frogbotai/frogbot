import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ToolPart } from '../../../../packages/ui/src/exports/chat';
import type { ToolRendererProps } from '../../../../packages/ui/src/exports/chat-tools';

const CustomTool = ({ part }: ToolRendererProps) => <div>Custom tool: {String(part.output)}</div>;

describe('external registry acceptance', () => {
  it('uses public tool registrations without ChatProvider', () => {
    render(
      <ToolPart
        renderers={[{ kind: 'lookup', render: CustomTool }]}
        part={{
          type: 'dynamic-tool',
          toolName: 'lookup',
          toolCallId: '1',
          state: 'output-available',
          input: {},
          output: 'result',
        }}
      />,
    );

    expect(screen.getByText('Custom tool: result')).toBeTruthy();
  });
});
