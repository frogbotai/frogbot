'use client';

import { type ComponentType, useCallback, useEffect, useState } from 'react';

import { Button } from '../../components/button.js';
import { SidePanelBar, SidePanelMenuItem } from '../../components/side-panel-bar.js';
import { type SidePanelEntry, useSidePanel } from '../../components/side-panel-host.js';
import { useChatPanelNav } from '../panel/panel-nav.js';
import { ViewerNotice } from '../panel/viewers/notice.js';
import { useArtifact, useArtifacts } from './context.js';
import type { ArtifactAction, ArtifactPanelContext, ArtifactViewProps } from './types.js';

function serialize(value: unknown): string {
  if (typeof value === 'string') return value;

  try {
    return JSON.stringify(value, null, 2) ?? '';
  } catch {
    return String(value);
  }
}

/**
 * An artifact in the chat's side panel: its kind's component with the latest content, read-only
 * with an "Agent editing" status while the agent streams a write, and autosaving the person's
 * edits.
 */
export function ArtifactPanel({ entry }: { entry: SidePanelEntry }) {
  const panel = useSidePanel();
  const nav = useChatPanelNav();
  const artifacts = useArtifacts();
  const state = useArtifact(entry.id);
  const [actions, setActions] = useState<readonly ArtifactAction[]>([]);
  const store = artifacts?.store;
  const key = entry.id;

  useEffect(() => {
    store?.load(key, { force: true });

    return () => store?.flush(key);
  }, [key, store]);

  const setPanelContext = useCallback(
    (context: ArtifactPanelContext | undefined) => store?.setContext(key, context),
    [key, store],
  );

  const setContent = useCallback((content: unknown) => store?.edit(key, content), [key, store]);

  const { record, streaming } = state;
  const Kind: ComponentType<ArtifactViewProps> | undefined = record
    ? (artifacts?.kinds[record.kind] as ComponentType<ArtifactViewProps> | undefined)
    : undefined;

  const title = record?.title ?? entry.label;

  const menu =
    actions.length || nav.opened ? (
      <>
        {actions.map((action) => (
          <SidePanelMenuItem key={action.label} onSelect={action.onSelect}>
            {action.label}
          </SidePanelMenuItem>
        ))}
        {nav.opened}
      </>
    ) : undefined;

  return (
    <div className="fb-chat-panel" data-artifact-kind={record?.kind}>
      <SidePanelBar
        back={nav.back}
        labels={{ expand: panel?.expanded ? 'Collapse' : 'Expand' }}
        menu={menu}
        onClose={() => panel?.close()}
        onExpand={() => panel?.setExpanded(!panel.expanded)}
        title={title}
      />
      {streaming ? (
        <p className="fb-artifact-panel__status" role="status">
          Agent editing…
        </p>
      ) : null}
      {state.notice ? (
        <p className="fb-artifact-panel__notice" role="alert">
          {state.notice}
          {state.lostEdit !== undefined && navigator.clipboard ? (
            <Button
              onClick={() => void navigator.clipboard.writeText(serialize(state.lostEdit))}
              size="sm"
              type="button"
              variant="ghost"
            >
              Copy my edit
            </Button>
          ) : null}
          <Button onClick={() => store?.dismissNotice(key)} size="sm" type="button" variant="ghost">
            Dismiss
          </Button>
        </p>
      ) : null}
      <div className="fb-chat-panel__body">
        {state.failed && !record ? (
          <ViewerNotice>This artifact couldn&apos;t be loaded.</ViewerNotice>
        ) : !record ? null : Kind ? (
          <Kind
            artifact={{
              id: record.id,
              kind: record.kind,
              title: record.title,
              revision: record.revision,
              updatedBy: record.updatedBy,
            }}
            content={state.content}
            setActions={setActions}
            setContent={setContent}
            setPanelContext={setPanelContext}
            streaming={streaming}
          />
        ) : (
          <pre className="fb-artifact-panel__raw">{serialize(state.content)}</pre>
        )}
      </div>
    </div>
  );
}
