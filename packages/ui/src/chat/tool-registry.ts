import type { DynamicToolUIPart, ToolUIPart, UITools } from 'ai';
import type { ComponentType } from 'react';

export type ToolPartValue = DynamicToolUIPart | ToolUIPart<UITools>;

export interface ToolRendererProps {
  part: ToolPartValue;
  addToolOutput?: (output: unknown) => Promise<void>;
  dismiss?: () => Promise<void>;
  isReadonly?: boolean;
  channelLabel?: string;
  /**
   * Where the call is drawn: in the message as a card, in the chat's side panel, or in the
   * composer's place while it waits, for a tool with `position: 'composer'`.
   */
  placement?: 'card' | 'panel' | 'composer';
  /** Opens the call in the side panel; set on a card whose tool has `panel` while the panel shows something else. */
  openPanel?: () => void;
}

export interface ToolRenderer {
  kind: string;
  render: ComponentType<ToolRendererProps>;
  /** The call can open in the side panel; `'auto'` opens it when a call starts, if the panel is closed. */
  panel?: true | 'auto';
}

export function resolveToolRenderer(
  renderers: readonly ToolRenderer[],
  kind: string,
): ToolRenderer | undefined {
  return renderers.find((renderer) => renderer.kind === kind);
}
