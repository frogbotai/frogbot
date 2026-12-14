'use client';

import type { PanelComponentProps } from 'frogbot';

export function PanelHeader({ id }: PanelComponentProps) {
  return <div data-testid="panel-header">Memo {String(id)}</div>;
}
