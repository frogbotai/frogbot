'use client';

import './environments.css';

import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@frogbotai/ui';
import { CheckIcon, PencilEditIcon, PlusSignIcon, ServerIcon } from '@frogbotai/ui/icons';
import { useEffect, useState } from 'react';

import type { SavedEnvironment, SavedEnvironmentInput } from '../saved/types.js';
import { createBlank, type Library, repoLabel, request } from './api.js';
import { Editor } from './Editor.js';

export type EnvironmentManagerProps = {
  open: boolean;
  onClose: () => void;
  /** The revision used by the current workspace. */
  current?: SavedEnvironment | null;
  /** Choosing a different environment starts a new chat in the host app. */
  existing?: boolean;
  onSelect: (item: SavedEnvironment) => Promise<void> | void;
  onRefresh?: () => void;
  /** The same-origin URL where the plugin is mounted. Defaults to /api/environments. */
  endpoint?: string;
};

/** Choose, create and edit the signed-in user's environments. Selection stays with the app. */
export function EnvironmentManager(props: EnvironmentManagerProps) {
  if (!props.open) return null;

  return (
    <EnvironmentManagerLibrary
      key={props.endpoint}
      {...props}
      endpoint={props.endpoint?.replace(/\/+$/, '')}
    />
  );
}

function EnvironmentManagerLibrary(props: EnvironmentManagerProps) {
  const library = useLibrary(props.endpoint);

  return <EnvironmentManagerInner {...props} library={library} />;
}

export function useLibrary(endpoint = '/api/environments') {
  const [list, setList] = useState<Library>();
  const [load, setLoad] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setList(undefined);

    void request<Library>(endpoint, undefined, controller.signal)
      .then((v) => {
        if (!controller.signal.aborted) setList(v);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });

    return () => controller.abort();
  }, [load, endpoint]);

  return { list, setList, error, retry: () => setLoad((n) => n + 1) };
}

export function EnvironmentManagerInner({
  onClose,
  onRefresh,
  current,
  existing,
  onSelect,
  endpoint = '/api/environments',
  library,
  create,
}: EnvironmentManagerProps & { library: ReturnType<typeof useLibrary>; create?: boolean }) {
  const { list, setList } = library;
  const [edit, setEdit] = useState<SavedEnvironmentInput | undefined>(() =>
    create ? createBlank() : undefined,
  );

  const [busy, setBusy] = useState('');
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const items = list?.environments.filter((item) =>
    (item.name + ' ' + repoLabel(item)).toLowerCase().includes(query.trim().toLowerCase()),
  );

  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState<'dismiss' | 'back'>();
  const [message, setMessage] = useState('');
  const [selectionError, setError] = useState('');
  const error = selectionError || library.error;

  function dismiss(mode: 'dismiss' | 'back', force = false) {
    if ((busy || saving || confirm) && !force) return;
    if (dirty && !force) {
      setConfirm(mode);

      return;
    }

    setDirty(false);
    setQuery('');
    setEdit(undefined);
    setMessage('');
    setError('');
    setConfirm(undefined);
    if (mode === 'dismiss') onClose();
  }

  async function select(item: SavedEnvironment) {
    setBusy(item.key);
    setError('');
    try {
      await onSelect(item);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  function saved(item: SavedEnvironment) {
    dismiss('back', true);

    setList(
      (prev) =>
        prev && {
          ...prev,
          environments: [
            ...(item.archived ? [] : [item]),
            ...prev.environments.filter((x) => x.series !== item.series),
          ],
        },
    );

    setMessage(
      item.archived
        ? 'Environment archived.'
        : item.name +
            ' v' +
            item.revision +
            ' saved. ' +
            (existing ? 'Choose it to start a new chat.' : 'Choose it below to start working.'),
    );

    onRefresh?.();
  }

  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) dismiss('dismiss');
      }}
    >
      <DialogContent
        className="fb-environments"
        onEscapeKeyDown={(e) => {
          if (confirm) {
            e.preventDefault();
            setConfirm(undefined);
          }
        }}
      >
        {edit ? (
          <div className="fb-environments__editor">
            <Editor
              initial={edit}
              endpoint={endpoint}
              discard={!!confirm}
              onDiscard={() => confirm && dismiss(confirm, true)}
              onKeep={() => setConfirm(undefined)}
              trustedHosts={list?.trustedHosts ?? []}
              onCancel={() => dismiss('back')}
              onDirty={setDirty}
              onSaving={setSaving}
              onSaved={saved}
            />
          </div>
        ) : (
          <>
            <DialogTitle>Environments</DialogTitle>
            <DialogDescription className="fb-environments__description">
              {existing
                ? current
                  ? `This chat keeps ${current.name} v${current.revision}. Choose another environment to start a new chat.`
                  : 'Choosing an environment starts a new chat. This chat keeps its original settings.'
                : list?.environments.length === 0
                  ? 'Set up a machine, repository and variables once, then reuse them in new chats.'
                  : 'Choose where to run your code. Each chat gets its own machine.'}
            </DialogDescription>
            <div className="fb-environments__scroll">
              {message && (
                <div role="status" className="fb-environments__confirmation">
                  {message}
                </div>
              )}
              {error && (
                <div role="alert" className="fb-environments__error">
                  {error}{' '}
                  <button
                    type="button"
                    className="fb-slide-up-1"
                    onClick={() => {
                      setError('');
                      library.retry();
                    }}
                  >
                    Retry
                  </button>
                </div>
              )}
              {!list && !error && <p>Loading environments…</p>}

              {list && list.environments.length > 4 && (
                <label>
                  Search
                  <input
                    type="search"
                    placeholder="Find an environment or repository"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              )}
              {query && items?.length === 0 && <p>No matching environments</p>}
              {items && items.length > 0 && (
                <div className="fb-environments__section">
                  {items.map((item) => (
                    <div className="fb-environments__row" key={item.key}>
                      <button
                        type="button"
                        className="fb-environments__setting fb-slide-right-1"
                        aria-current={current?.key === item.key || undefined}
                        disabled={!!busy}
                        onClick={() => void select(item)}
                      >
                        <ServerIcon size={18} />
                        <span>
                          {item.name}
                          <small>
                            {busy === item.key
                              ? 'Opening…'
                              : repoLabel(item) + ' · ' + item.image + ' · v' + item.revision}
                          </small>
                        </span>
                        {item.key === current?.key && <CheckIcon size={17} aria-label="Current" />}
                      </button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title={'Edit ' + item.name}
                        aria-label={'Edit ' + item.name}
                        disabled={!!busy}
                        onClick={() => {
                          setEdit(item);
                          setError('');
                          setMessage('');
                        }}
                      >
                        <PencilEditIcon size={16} />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="fb-environments__footer">
              <Button
                size="sm"
                disabled={!!busy || !list}
                onClick={() => setEdit(createBlank())}
                variant={list?.environments.length === 0 ? 'default' : 'outline'}
              >
                <PlusSignIcon size={16} />
                New environment
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
