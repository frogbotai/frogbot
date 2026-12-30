'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  useControlledState,
} from '@frogbotai/ui';
import { Chat, type ChatProps, ComposerMenuItem, emitChatMutation } from '@frogbotai/ui/chat';
import { ServerIcon } from '@frogbotai/ui/icons';
import { useLayoutEffect, useState } from 'react';

import type { WorkspaceSelection } from '../saved/types.js';
import { request } from './api.js';
import { WorkspacePicker } from './WorkspacePicker.js';

export type WorkspaceChatProps = ChatProps & {
  /** REST collection for chats with a workspace field. Defaults to /api/chats. */
  chatsEndpoint?: string;
  /** Saved environment library. Defaults to /api/environments. */
  environmentsEndpoint?: string;
};

type WorkspaceDocument = { id: string | number; workspace?: WorkspaceSelection | null };

type Panel =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; value?: WorkspaceSelection; recent?: WorkspaceSelection['repositories'] };

async function load(path: string, id: ChatProps['chatId'], signal: AbortSignal): Promise<Panel> {
  if (id !== undefined) {
    const doc = await request<WorkspaceDocument>(
      path + '/' + encodeURIComponent(id) + '?depth=0',
      undefined,
      signal,
    );

    if (String(doc.id) !== String(id)) throw new Error('This chat is unavailable.');

    return { state: 'ready', value: doc.workspace ?? undefined };
  }

  const { docs } = await request<{ docs: WorkspaceDocument[] }>(
    path + '?sort=-updatedAt&limit=12&depth=0',
    undefined,
    signal,
  );

  const repositories = docs.flatMap(({ workspace }) => workspace?.repositories ?? []);
  const recent = new Map(
    repositories.map((repo) => [JSON.stringify([repo.url, repo.branch, repo.directory]), repo]),
  );

  return { state: 'ready', recent: [...recent.values()] };
}

function failure(error: unknown, action: string) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error
    : new Error('Could not ' + action + ' the workspace. Try again.');
}

/** Register as the Chat component for VM-backed agents to add Workspace to the + menu. */
export function WorkspaceChat({
  chatsEndpoint = '/api/chats',
  environmentsEndpoint,
  ...props
}: WorkspaceChatProps) {
  const [id, select] = useControlledState<ChatProps['chatId']>({
    controlled: Object.hasOwn(props, 'chatId'),
    value: props.chatId,
    defaultValue: props.defaultChatId,
    onChange: props.onChatIdChange,
  });

  const path = chatsEndpoint.replace(/\/+$/, '');
  const [panel, setPanel] = useState<Panel>();
  const [controller, setController] = useState<AbortController>();

  useLayoutEffect(() => {
    setPanel(undefined);
    setController(undefined);
  }, [id, props.agent, path, environmentsEndpoint]);

  useLayoutEffect(() => () => controller?.abort(), [controller]);

  async function open() {
    const pending = new AbortController();
    setController(pending);
    setPanel({ state: 'loading' });
    try {
      const next = await load(path, id, pending.signal);
      if (!pending.signal.aborted) setPanel(next);
    } catch (e) {
      if (pending.signal.aborted) return;

      const error = failure(e, 'load');
      setPanel({ state: 'error', message: error.message });
      props.onError?.(error);
    }
  }

  function close() {
    if (controller?.signal.aborted) return;

    setController(undefined);
    setPanel(undefined);
  }

  async function start(workspace: WorkspaceSelection) {
    const signal = controller?.signal;
    if (!signal || signal.aborted || id !== undefined) return;

    try {
      const { doc } = await request<{ doc: WorkspaceDocument }>(
        path,
        { agent: props.agent, workspace },
        signal,
      );

      if (signal.aborted) return;
      if (
        (typeof doc?.id !== 'string' && typeof doc?.id !== 'number') ||
        doc.workspace?.environmentKey !== workspace.environmentKey ||
        !Array.isArray(doc.workspace.repositories)
      ) {
        throw new Error(
          'This chat did not save the selected workspace. Check the workspace field.',
        );
      }

      select(doc.id);
      emitChatMutation();
    } catch (e) {
      if (signal.aborted) return;

      const error = failure(e, 'save');
      props.onError?.(error);

      throw error;
    }
  }

  return (
    <>
      <Chat
        {...props}
        chatId={id}
        onChatIdChange={select}
        composerMenuItems={
          <>
            {props.composerMenuItems}
            <ComposerMenuItem icon={<ServerIcon size={16} />} onSelect={() => void open()}>
              Workspace…
            </ComposerMenuItem>
          </>
        }
      />
      {panel &&
        (panel.state === 'ready' ? (
          <WorkspacePicker
            open
            readOnly={id !== undefined}
            value={panel.value}
            recentRepositories={panel.recent}
            endpoint={environmentsEndpoint}
            onSelect={start}
            onClose={close}
          />
        ) : (
          <Dialog
            open
            onOpenChange={(v) => {
              if (!v) close();
            }}
          >
            <DialogContent className="fb-environments">
              <DialogTitle>Workspace</DialogTitle>
              <DialogDescription
                className="fb-environments__description"
                role={panel.state === 'error' ? 'alert' : 'status'}
              >
                {panel.state === 'error' ? panel.message : 'Loading workspace…'}
              </DialogDescription>
              {panel.state === 'error' && (
                <div className="fb-environments__footer">
                  <span />
                  <Button size="sm" onClick={() => void open()}>
                    Retry
                  </Button>
                </div>
              )}
            </DialogContent>
          </Dialog>
        ))}
    </>
  );
}
