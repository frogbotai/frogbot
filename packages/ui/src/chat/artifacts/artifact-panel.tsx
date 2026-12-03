'use client';

import { type ComponentType, type ReactNode, useCallback, useEffect, useState } from 'react';

import { SidePanelBar, SidePanelMenuItem } from '../../components/side-panel-bar.js';
import { type SidePanelEntry, useSidePanel } from '../../components/side-panel-host.js';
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
 * edits. `others` are the ••• menu's items for the rest of what this chat opened.
 */
export function ArtifactPanel({ entry, others }: { entry: SidePanelEntry; others?: ReactNode }) {
  const panel = useSidePanel();
  const artifacts = useArtifacts();
  const state = useArtifact(entry.id);
  const [actions, setActions] = useState<readonly ArtifactAction[]>([]);
  const store = artifacts?.store;
  const key = entry.id;

  useEffect(() => {
    store?.load(key);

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
    actions.length || others ? (
      <>
        {actions.map((action) => (
          <SidePanelMenuItem key={action.label} onSelect={action.onSelect}>
            {action.label}
          </SidePanelMenuItem>
        ))}
        {others}
      </>
    ) : undefined;

  return (
    <div className="fb-chat-panel" data-artifact-kind={record?.kind}>
      <SidePanelBar
        back={panel?.parent ? { label: panel.parent.label, onBack: panel.back } : undefined}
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
          <button onClick={() => store?.dismissNotice(key)} type="button">
            Dismiss
          </button>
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
