'use client';

import { useEffect, useRef } from 'react';

import { SidePanelBar } from '../../components/side-panel-bar.js';
import { type SidePanelEntry, useSidePanel } from '../../components/side-panel-host.js';
import type { ToolRenderer } from '../tool-registry.js';
import { useChatPanelNav } from './panel-nav.js';
import { toolEntry, type ToolView, useToolView, useToolViews } from './tool-views.js';
import { ViewerNotice } from './viewers/notice.js';

/**
 * A tool call whose tool has `panel`: its component drawn as the card, with `openPanel` while the
 * panel shows something else. An `'auto'` tool opens the panel when a call starts, only if it's
 * closed.
 */
export function PanelToolCard({
  label,
  props,
  renderer,
}: {
  label: string;
  props: ToolView['props'];
  renderer: ToolRenderer;
}) {
  const panel = useSidePanel();
  const views = useToolViews();
  const id = props.part.toolCallId;
  const live = props.part.state === 'input-streaming' || props.part.state === 'input-available';
  const opened = useRef(false);
  const latest = useRef({ label, panel });

  useEffect(() => {
    latest.current = { label, panel };
    views?.set(id, { label, render: renderer.render, props });
  });

  useEffect(() => {
    const current = latest.current;

    if (renderer.panel !== 'auto' || !live || opened.current || !current.panel) return;

    opened.current = true;
    current.panel.open(toolEntry({ id, label: current.label }), { agent: true });
  }, [id, live, renderer.panel]);

  const isOpen = panel?.entry?.kind === 'tool' && panel.entry.id === id;

  return (
    <renderer.render
      {...props}
      placement="card"
      openPanel={panel && !isOpen ? () => panel.open(toolEntry({ id, label })) : undefined}
    />
  );
}

/** A tool call in the chat's side panel, drawn by its component with `placement: 'panel'`. */
export function ToolPanel({ entry }: { entry: SidePanelEntry }) {
  const panel = useSidePanel();
  const nav = useChatPanelNav();
  const view = useToolView(entry.id);

  return (
    <div className="fb-chat-panel" data-tool-panel={entry.id}>
      <SidePanelBar
        back={nav.back}
        labels={{ expand: panel?.expanded ? 'Collapse' : 'Expand' }}
        menu={nav.opened}
        onClose={() => panel?.close()}
        onExpand={() => panel?.setExpanded(!panel.expanded)}
        title={view?.label ?? entry.label}
      />
      <div className="fb-chat-panel__body">
        {view ? (
          <view.render {...view.props} placement="panel" />
        ) : (
          <ViewerNotice>This tool call isn&apos;t in this chat.</ViewerNotice>
        )}
      </div>
    </div>
  );
}
