'use client';

import {
  type ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { Button } from '../../components/button.js';
import { SidePanelBar, SidePanelMenuItem } from '../../components/side-panel-bar.js';
import { type SidePanelEntry, useSidePanel } from '../../components/side-panel-host.js';
import { iconRegistry } from '../../icons/registry.js';
import { useChatPanelNav } from '../panel/panel-nav.js';
import { ViewerLoading, ViewerNotice } from '../panel/viewers/notice.js';
import { useToolActions } from '../tool-actions.js';
import { useArtifact, useArtifacts } from './context.js';
import { artifactSaveStatus } from './store.js';
import type {
  ArtifactAction,
  ArtifactPanelContext,
  ArtifactSaveStatus,
  ArtifactViewProps,
} from './types.js';

function serialize(value: unknown): string {
  if (typeof value === 'string') return value;

  try {
    return JSON.stringify(value, null, 2) ?? '';
  } catch {
    return String(value);
  }
}

const SAVE_LABELS: Partial<Record<ArtifactSaveStatus, string>> = {
  unsaved: 'Unsaved',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
};

const FOLLOW_SLACK = 48;

/**
 * An artifact in the chat's side panel: its kind's component with the latest content, read-only
 * with an "Agent editing" status while the agent streams a write and following it down, and
 * autosaving the person's edits with their status in the bar.
 */
export function ArtifactPanel({ entry }: { entry: SidePanelEntry }) {
  const panel = useSidePanel();
  const nav = useChatPanelNav();
  const artifacts = useArtifacts();
  const state = useArtifact(entry.id);
  const toolActions = useToolActions();
  const ask = toolActions?.ask;
  const focusComposer = toolActions?.focusComposer;
  const [actions, setActions] = useState<readonly ArtifactAction[]>([]);
  const body = useRef<HTMLDivElement>(null);
  const following = useRef(true);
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

  const { content, record, streaming } = state;

  useLayoutEffect(() => {
    const node = body.current;

    if (!streaming) {
      following.current = true;

      return;
    }

    if (node && following.current) node.scrollTop = node.scrollHeight;
  }, [content, streaming]);

  const Kind: ComponentType<ArtifactViewProps> | undefined = record
    ? (artifacts?.kinds[record.kind] as ComponentType<ArtifactViewProps> | undefined)
    : undefined;

  const title = record?.title ?? entry.label;
  const status = artifactSaveStatus(state);
  const context = { content, title: record?.title ?? null };
  const primary = actions.filter((action) => action.primary);
  const listed = actions.filter((action) => !action.primary);
  const copy = Kind && primary.length === 0 && content !== undefined && navigator.clipboard;
  const stopped = record?.revision === 0 && !streaming;

  const menu =
    listed.length || nav.opened ? (
      <>
        {listed.map((action, index) => (
          <SidePanelMenuItem
            disabled={action.disabled}
            key={`${index}:${action.label}`}
            onSelect={() => void action.onSelect(context)}
          >
            {action.label}
          </SidePanelMenuItem>
        ))}
        {nav.opened}
      </>
    ) : undefined;

  const barButton = (
    action: Pick<ArtifactAction, 'label' | 'icon' | 'disabled'>,
    run: () => void,
  ) => {
    const Icon = action.icon ? iconRegistry[action.icon] : undefined;

    return (
      <Button
        aria-label={action.label}
        disabled={action.disabled}
        key={action.label}
        onClick={run}
        size={Icon ? 'icon' : 'sm'}
        title={action.label}
        type="button"
        variant="ghost"
      >
        {Icon ? <Icon aria-hidden size={16} /> : action.label}
      </Button>
    );
  };

  const saveLabel = streaming ? undefined : SAVE_LABELS[status];

  return (
    <div className="fb-chat-panel fb-artifact-panel" data-artifact-kind={record?.kind}>
      <SidePanelBar
        back={nav.back}
        labels={{ expand: panel?.expanded ? 'Collapse' : 'Expand' }}
        menu={menu}
        onClose={() => panel?.close()}
        onExpand={() => panel?.setExpanded(!panel.expanded)}
        status={
          saveLabel || primary.length || copy ? (
            <>
              {saveLabel ? (
                <span aria-live="polite" className="fb-artifact-panel__save" data-status={status}>
                  {saveLabel}
                </span>
              ) : null}
              {primary.map((action) => barButton(action, () => void action.onSelect(context)))}
              {copy
                ? barButton(
                    { label: 'Copy', icon: 'copy' },
                    () => void navigator.clipboard.writeText(serialize(content)),
                  )
                : null}
            </>
          ) : undefined
        }
        title={title}
      />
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
      <div className="fb-artifact-panel__main">
        {streaming ? (
          <p className="fb-artifact-panel__status" role="status">
            Agent editing…
          </p>
        ) : null}
        <div
          className="fb-chat-panel__body"
          onScroll={(event) => {
            const node = event.currentTarget;

            following.current =
              node.scrollHeight - node.scrollTop - node.clientHeight <= FOLLOW_SLACK;
          }}
          ref={body}
        >
          {state.failed && !record ? (
            <ViewerNotice
              action={
                <Button
                  onClick={() => store?.load(key, { force: true })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Retry
                </Button>
              }
            >
              This artifact couldn&apos;t be loaded.
            </ViewerNotice>
          ) : !record ? (
            <ViewerLoading label="Loading artifact" />
          ) : stopped ? (
            <ViewerNotice>The agent stopped before it saved this.</ViewerNotice>
          ) : Kind ? (
            <Kind
              {...(streaming ? { streaming: true, content } : { streaming: false, content })}
              artifact={{
                id: record.id,
                kind: record.kind,
                title: record.title,
                revision: record.revision,
                updatedBy: record.updatedBy,
              }}
              {...(ask ? { askAgent: ask } : {})}
              {...(focusComposer ? { focusComposer } : {})}
              setActions={setActions}
              setContent={setContent}
              setPanelContext={setPanelContext}
              status={status}
            />
          ) : (
            <pre className="fb-artifact-panel__raw">{serialize(content)}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
