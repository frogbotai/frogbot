'use client';

import './workspace.css';

import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@frogbotai/ui';
import { BranchIcon, ChevronRightIcon, PlusSignIcon, ServerIcon } from '@frogbotai/ui/icons';
import { useRef, useState } from 'react';

import type { SavedEnvironment, WorkspaceSelection } from '../saved/types.js';
import type { Repository } from '../types.js';
import { EnvironmentManagerInner, useLibrary } from './EnvironmentManager.js';
import { RepositoryFields, repositoryFolder, validateRepositories } from './RepositoryFields.js';

export type WorkspacePickerProps = {
  open: boolean;
  onClose: () => void;
  /** Existing threads show the pinned revision and checkout list without offering edits. */
  readOnly?: boolean;
  onSelect: (selection: WorkspaceSelection) => Promise<void> | void;
  value?: WorkspaceSelection;
  /** Recent choices for the current user, supplied by the app. */
  recentRepositories?: Repository[];
  /** The same-origin URL where the plugin is mounted. Defaults to /api/environments. */
  endpoint?: string;
};

function defaults(item: SavedEnvironment) {
  return item.source === 'repo'
    ? [{ url: item.repo, ...(item.branch && { branch: item.branch }) }]
    : [];
}

/** Choose a saved environment and the repositories to clone for one thread. */
export function WorkspacePicker(props: WorkspacePickerProps) {
  if (!props.open) return null;

  const endpoint = props.endpoint?.replace(/\/+$/, '');

  if (props.readOnly) {
    return <WorkspaceSummary value={props.value} endpoint={endpoint} onClose={props.onClose} />;
  }

  return <WorkspacePickerInner key={props.endpoint} {...props} endpoint={endpoint} />;
}

function WorkspacePickerInner({
  value,
  onClose,
  onSelect,
  recentRepositories,
  endpoint,
}: WorkspacePickerProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const library = useLibrary(endpoint);
  const items = library.list?.environments;
  const [manage, setManage] = useState(false);
  const [key, setKey] = useState(value?.environmentKey);
  const [drafts, setDrafts] = useState<Record<string, Repository[]>>(() =>
    value ? { [value.environmentKey]: value.repositories } : {},
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const current = key
    ? items?.find((item) => item.key === key)
    : items?.length === 1
      ? items[0]
      : undefined;

  const repositories = current ? (drafts[current.key] ?? defaults(current)) : [];

  async function apply() {
    if (!current || busy) return;

    setError('');
    try {
      const selection = validateRepositories(repositories);
      setBusy(true);
      await onSelect({ environmentKey: current.key, repositories: selection });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (manage) {
    return (
      <EnvironmentManagerInner
        open
        library={library}
        endpoint={endpoint}
        current={current}
        create={items?.length === 0}
        onClose={() => setManage(false)}
        onSelect={(item) => {
          setKey(item.key);
          setError('');
        }}
      />
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="fb-environments fb-workspace"
        withCloseButton={!busy}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          title.current?.focus();
        }}
      >
        <DialogTitle ref={title} tabIndex={-1}>
          Workspace
        </DialogTitle>
        <DialogDescription className="fb-environments__description">
          Choose where this thread runs and which repositories to clone.
        </DialogDescription>
        <form
          className="fb-workspace__form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void apply();
          }}
        >
          <div className="fb-environments__scroll" inert={busy}>
            {library.error ? (
              <div className="fb-environments__error" role="alert">
                {library.error}{' '}
                <button type="button" className="fb-slide-up-1" onClick={library.retry}>
                  Retry
                </button>
              </div>
            ) : !items ? (
              <p role="status">Loading environments…</p>
            ) : (
              <>
                <div className="fb-environments__section">
                  <button
                    type="button"
                    className="fb-environments__setting fb-slide-right-1"
                    onClick={() => {
                      setKey(current?.key ?? key);
                      setManage(true);
                    }}
                  >
                    {items.length ? (
                      <ServerIcon size={18} aria-hidden />
                    ) : (
                      <PlusSignIcon size={18} aria-hidden />
                    )}
                    <span>
                      {current?.name ?? (items.length ? 'Choose environment' : 'New environment')}
                      <small>
                        {current
                          ? current.image + ' · v' + current.revision
                          : items.length
                            ? 'Select a saved environment'
                            : 'Set up a machine to run your code'}
                      </small>
                    </span>
                    <ChevronRightIcon size={16} aria-hidden />
                  </button>
                </div>
                {key && !current && (
                  <p role="status">
                    This version is no longer available. Choose an environment to continue.
                  </p>
                )}
                {current && (
                  <RepositoryFields
                    key={current.key}
                    repositories={repositories}
                    recent={recentRepositories ?? value?.repositories}
                    onChange={(next) => {
                      setError('');
                      setDrafts({ ...drafts, [current.key]: next });
                    }}
                  />
                )}
              </>
            )}
          </div>
          {error && (
            <div role="alert" className="fb-environments__error">
              {error}
            </div>
          )}
          <div className="fb-environments__footer">
            <span />
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!current || busy}>
              {busy ? 'Saving…' : 'Use workspace'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PinnedEnvironment({
  environmentKey,
  endpoint,
}: {
  environmentKey: string;
  endpoint?: string;
}) {
  const { list } = useLibrary(endpoint);
  const item = list?.environments.find((item) => item.key === environmentKey);
  const revision = item?.revision ?? /^saved:[^:]+:(\d+)$/.exec(environmentKey)?.[1];

  return (
    <span>
      {item?.name ?? 'Saved environment'}
      {revision && ' · v' + revision}
    </span>
  );
}

function WorkspaceSummary({
  value,
  endpoint,
  onClose,
}: Pick<WorkspacePickerProps, 'value' | 'endpoint' | 'onClose'>) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="fb-environments fb-workspace" withCloseButton={false}>
        <DialogTitle>Workspace</DialogTitle>
        <DialogDescription className="fb-environments__description">
          Start a new thread to change the environment or repositories.
        </DialogDescription>
        <div className="fb-environments__scroll">
          <div className="fb-workspace__summary">
            <ServerIcon size={18} aria-hidden />
            {value ? (
              <PinnedEnvironment environmentKey={value.environmentKey} endpoint={endpoint} />
            ) : (
              'Default workspace'
            )}
          </div>
          {value?.repositories.length ? (
            <ul className="fb-environments__section fb-workspace__list" aria-label="Repositories">
              {value.repositories.map(({ url, branch, directory }, i) => {
                const parsed = URL.parse(url);

                return (
                  <li key={i} className="fb-workspace__summary">
                    <BranchIcon size={16} aria-hidden />
                    <span>
                      {directory || repositoryFolder(parsed) || 'Repository'} ·{' '}
                      {branch || 'Default branch'}
                      <small>{parsed ? parsed.host + parsed.pathname : 'Repository'}</small>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>No repositories selected.</p>
          )}
        </div>
        <div className="fb-environments__footer">
          <span />
          <Button type="button" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
