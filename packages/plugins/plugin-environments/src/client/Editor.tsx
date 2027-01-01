'use client';

import { Button, DialogDescription, DialogTitle } from '@frogbotai/ui';
import {
  BranchIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CodeIcon,
  KeyRoundIcon,
  ServerIcon,
  ShieldIcon,
  TerminalIcon,
} from '@frogbotai/ui/icons';
import { useEffect, useRef, useState } from 'react';

import type { SavedEnvironment, SavedEnvironmentInput } from '../saved/types.js';
import { count, networkSummary, repoLabel, request } from './api.js';
import { Fields, type Page, toVariables } from './Fields.js';

type Props = {
  initial: SavedEnvironmentInput;
  endpoint: string;
  discard: boolean;
  onDiscard: () => void;
  onKeep: () => void;
  trustedHosts: string[];
  onCancel: () => void;
  onSaved: (v: SavedEnvironment) => void;
  onDirty: (value: boolean) => void;
  onSaving: (value: boolean) => void;
};

export function Editor({
  initial,
  endpoint,
  discard,
  onDiscard,
  onKeep,
  trustedHosts,
  onCancel,
  onSaved,
  onDirty,
  onSaving,
}: Props) {
  const [draft, setDraft] = useState(initial);
  const [variables, setVariables] = useState(() =>
    Object.entries(initial.env)
      .map(([k, v]) => k + '=' + v)
      .join('\n'),
  );

  const [page, setPage] = useState<Page>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [archive, setArchive] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus();
  }, [page, archive, discard]);

  function change(patch: Partial<SavedEnvironmentInput>) {
    setDraft((current) => ({ ...current, ...patch }));
    onDirty(true);
    setError('');
  }

  function go(target?: Page) {
    setError('');
    setPage(target);
  }

  function back() {
    try {
      if (
        page === 'Network access' &&
        draft.setupNetwork === 'custom' &&
        !draft.setupHosts?.length
      ) {
        setError('Add a setup host or choose another access option.');

        return;
      }

      if (page === 'Environment variables') {
        const env = toVariables(variables);
        setDraft((current) => ({ ...current, env }));
      }

      go();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save() {
    onSaving(true);
    setBusy(true);
    setError('');
    try {
      const { environment } = await request<{ environment: SavedEnvironment }>(
        archive ? endpoint + '/archive' : endpoint,
        archive
          ? { key: draft.key }
          : {
              ...draft,
              setupHosts: draft.setupNetwork === 'custom' ? draft.setupHosts : undefined,
              hosts: draft.network === 'custom' ? draft.hosts : [],
            },
      );

      onSaved(environment);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      onSaving(false);
      setBusy(false);
    }
  }

  if (discard) {
    return (
      <>
        <DialogTitle tabIndex={-1} ref={title}>
          Discard your changes?
        </DialogTitle>
        <DialogDescription className="fb-environments__description">
          Your edits will be lost.
        </DialogDescription>
        <div className="fb-environments__footer">
          <span />
          <Button size="sm" variant="ghost" onClick={onKeep}>
            Keep editing
          </Button>
          <Button size="sm" variant="destructive" onClick={onDiscard}>
            Discard
          </Button>
        </div>
      </>
    );
  }

  const source = repoLabel(draft);
  const scripts = [draft.setup.trim() ? 'Setup' : '', draft.start.trim() ? 'Start' : '']
    .filter(Boolean)
    .join(' and ');

  const options = [
    [
      'Default repository',
      BranchIcon,
      source + (draft.source === 'repo' && draft.branch ? ' · ' + draft.branch : ''),
    ],
    [
      'Machine',
      ServerIcon,
      draft.image +
        ' · ' +
        count(draft.cpus, 'CPU') +
        ' · ' +
        draft.memoryMb / 1024 +
        ' GB RAM · ' +
        draft.diskGb +
        ' GB disk',
    ],
    ['Network access', ShieldIcon, networkSummary(draft)],
    [
      'Network secrets',
      KeyRoundIcon,
      draft.secrets.length ? count(draft.secrets.length, 'secret') : 'None',
    ],
    ['Scripts', TerminalIcon, scripts || 'No custom scripts'],
    ['Environment variables', CodeIcon, count(Object.keys(draft.env).length, 'variable')],
  ] as const;

  return (
    <>
      <div className="fb-environments__heading">
        {page && (
          <Button variant="ghost" size="sm" aria-label="Back to environment" onClick={back}>
            <ChevronLeftIcon size={18} />
          </Button>
        )}
        <DialogTitle tabIndex={-1} ref={title}>
          {archive
            ? 'Archive environment?'
            : (page ?? (draft.key ? 'Edit environment' : 'New environment'))}
        </DialogTitle>
      </div>
      <DialogDescription className="fb-environments__description">
        {archive
          ? 'Existing chats keep their files and settings. New chats can no longer choose this environment.'
          : page
            ? draft.name || 'New environment'
            : draft.key
              ? `Editing v${draft.revision}. Existing chats keep their settings.`
              : 'Choose how each new workspace starts.'}
      </DialogDescription>
      <div className="fb-environments__scroll" inert={busy} key={page ?? 'overview'}>
        {archive ? (
          <strong>{initial.name}</strong>
        ) : page ? (
          <Fields
            page={page}
            value={draft}
            change={change}
            variables={variables}
            onVariables={(s) => {
              setVariables(s);
              onDirty(true);
              setError('');
            }}
            trustedHosts={trustedHosts}
          />
        ) : (
          <>
            <label>
              Name
              <input
                autoComplete="off"
                placeholder="Client website"
                value={draft.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <div className="fb-environments__section">
              {options.map(([label, Icon, hint]) => (
                <button
                  type="button"
                  className="fb-environments__setting fb-slide-right-1"
                  key={label}
                  onClick={() => go(label)}
                >
                  <Icon size={18} aria-hidden />
                  <span>
                    {label}
                    <small>{hint}</small>
                  </span>
                  <ChevronRightIcon size={15} aria-hidden />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {error && (
        <div className="fb-environments__error" role="alert">
          {error}
        </div>
      )}
      <div className="fb-environments__footer">
        {!page && !archive && initial.key && (
          <Button
            disabled={busy}
            size="sm"
            variant="ghost"
            className="fb-environments__danger"
            onClick={() => setArchive(true)}
          >
            Archive
          </Button>
        )}
        <span />
        {page ? (
          <Button size="sm" onClick={back}>
            Done
          </Button>
        ) : (
          <>
            <Button
              disabled={busy}
              size="sm"
              variant="ghost"
              onClick={archive ? () => setArchive(false) : onCancel}
            >
              Cancel
            </Button>
            <Button
              disabled={busy || (!archive && !draft.name.trim())}
              size="sm"
              variant={archive ? 'destructive' : 'default'}
              onClick={() => void save()}
            >
              {busy
                ? archive
                  ? 'Archiving…'
                  : 'Saving…'
                : archive
                  ? 'Archive environment'
                  : draft.key
                    ? 'Save changes'
                    : 'Create environment'}
            </Button>
          </>
        )}
      </div>
    </>
  );
}
