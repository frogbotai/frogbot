import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SavedImageToolRender } from '../../../../packages/ui/src/chat/saved-image-card';
import {
  type ToolActions,
  ToolActionsContext,
} from '../../../../packages/ui/src/chat/tool-actions';
import { ToolCardLineContext } from '../../../../packages/ui/src/chat/tool-card';
import { ToolPart } from '../../../../packages/ui/src/chat/tool-part';
import type { ToolPartValue, ToolRenderer } from '../../../../packages/ui/src/chat/tool-registry';

const call = (toolName: string, state: ToolPartValue['state'] = 'output-available') =>
  ({
    type: 'dynamic-tool',
    toolName,
    toolCallId: toolName,
    state,
    input: { query: 'roadmap' },
    ...(state === 'output-available' ? { output: { ok: true } } : {}),
    ...(state === 'output-error' ? { errorText: 'Failed' } : {}),
  }) as ToolPartValue;

const actions: ToolActions = {
  toolIcons: {
    notion_search: 'brand-notion',
    mathHelper_addNumbers: 'calculator',
    figma_renderPreview: 'brand-figma',
    custom_tool: './src/Logo#Logo',
  },
  pendingToolCallIds: new Set<string>(),
  addToolOutput: () => Promise.resolve(),
};

const savedImage: ToolRenderer = { kind: 'figma_renderPreview', render: SavedImageToolRender };

function drawn(part: ToolPartValue, { line = false } = {}) {
  const { container } = render(
    <ToolActionsContext value={actions}>
      <ToolCardLineContext value={line}>
        <ToolPart part={part} renderers={[savedImage]} />
      </ToolCardLineContext>
    </ToolActionsContext>,
  );

  const icon = container.querySelector('.fb-tool-card__icon');

  return {
    svg: icon?.querySelector('svg')?.getAttribute('class'),
    logo: icon?.classList.contains('fb-tool-card__icon--logo'),
  };
}

describe("a piece tool's card", () => {
  it("draws the piece's logo in place of the wrench", () => {
    expect(drawn(call('notion_search'))).toEqual({
      svg: 'lucide lucide-brand-notion-icon',
      logo: true,
    });
    expect(drawn(call('mathHelper_addNumbers')).svg).toBe('lucide lucide-calculator-icon');
  });

  it("draws the logo on the piece's own card and as a one-line step", () => {
    expect(drawn(call('figma_renderPreview')).svg).toBe('lucide lucide-brand-figma-icon');
    expect(drawn(call('notion_search'), { line: true }).svg).toBe(
      'lucide lucide-brand-notion-icon',
    );
  });

  it('keeps the logo when the call fails', () => {
    expect(drawn(call('notion_search', 'output-error'))).toEqual({
      svg: 'lucide lucide-brand-notion-icon',
      logo: true,
    });
  });

  it('keeps the card icon for a tool with no piece or no built-in logo', () => {
    expect(drawn(call('fetch_url'))).toEqual({ svg: 'lucide lucide-wrench-icon', logo: false });
    expect(drawn(call('custom_tool')).svg).toBe('lucide lucide-wrench-icon');
  });
});
