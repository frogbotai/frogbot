'use client';

import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@frogbotai/ui';
import { CloseIcon } from '@frogbotai/ui/icons';
import { useEffect, useState } from 'react';

import type { DriveItem, DriveLevel } from '../types.js';
import type {
  DriveAdapter,
  DriveInheritedSharing,
  DrivePerson,
  DriveSharedWith,
} from './adapter.js';

type General = 'restricted' | DriveLevel;

const GENERAL_LABELS: Record<General, string> = {
  restricted: 'Restricted',
  view: 'Everyone signed in can view',
  edit: 'Everyone signed in can edit',
};

const LEVEL_LABELS: Record<DriveLevel, string> = { view: 'Viewer', edit: 'Editor' };

type Shared = { person: DrivePerson; level: DriveLevel };

function rows({ editors, viewers }: DriveSharedWith): Shared[] {
  return [
    ...editors.map((person) => ({ person, level: 'edit' as const })),
    ...viewers.map((person) => ({ person, level: 'view' as const })),
  ];
}

function fromRows(list: readonly Shared[], everyone: DriveLevel | null): DriveSharedWith {
  return {
    editors: list.filter(({ level }) => level === 'edit').map(({ person }) => person),
    viewers: list.filter(({ level }) => level === 'view').map(({ person }) => person),
    everyone,
  };
}

export type SharingEditorProps = {
  adapter: DriveAdapter;
  item: DriveItem;
  sharing: DriveSharedWith;
  /** Whether the person may change the sharing; otherwise it's listed only. */
  editable: boolean;
  /** The owner's name, shown first. */
  owner?: string;
  /** The sharing it takes from the folders above it, listed read-only under its own. */
  inherited?: readonly DriveInheritedSharing[];
  onSaved: (sharing: DriveSharedWith) => void;
};

/**
 * Who a file or folder is shared with: people as Viewer or Editor, and general access for everyone
 * signed in. A folder's sharing reaches everything inside it, so the folders above an item list
 * theirs under its own, read-only. Each change saves at once.
 */
export function SharingEditor({
  adapter,
  editable,
  inherited = [],
  item,
  onSaved,
  owner,
  sharing,
}: SharingEditorProps) {
  const [level, setLevel] = useState<DriveLevel>('view');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<DrivePerson[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const shared = rows(sharing);

  useEffect(() => {
    if (!query.trim()) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      adapter.people(query.trim(), controller.signal).then(setMatches, () => setMatches([]));
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [adapter, query]);

  const save = async (next: DriveSharedWith) => {
    setBusy(true);
    setError(undefined);

    try {
      const known = new Map(
        [...next.viewers, ...next.editors].map((person) => [String(person.id), person]),
      );

      const label = (id: string | number) => known.get(String(id)) ?? { id, label: 'Unknown' };
      const saved = await adapter.share(item, {
        viewers: next.viewers.map(({ id }) => id),
        editors: next.editors.map(({ id }) => id),
        everyone: next.everyone,
      });

      onSaved({
        viewers: saved.viewers.map(label),
        editors: saved.editors.map(label),
        everyone: saved.everyone,
      });
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : 'Sharing could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const add = (person: DrivePerson) => {
    const rest = shared.filter((row) => String(row.person.id) !== String(person.id));

    setQuery('');
    setMatches([]);
    void save(fromRows([...rest, { person, level }], sharing.everyone));
  };

  const general: General = sharing.everyone ?? 'restricted';

  return (
    <div className="fb-drive-share">
      {item.kind === 'folder' ? (
        <p className="fb-drive-share__note">Everything in this folder is shared the same way.</p>
      ) : null}
      <ul aria-label="Shared with" className="fb-drive-share__list">
        <li className="fb-drive-share__row">
          <span className="fb-drive-share__who">{owner ?? 'Owner'}</span>
          <span className="fb-drive-share__level">Owner</span>
        </li>
        {shared.map(({ person, level: current }, index) => (
          <li className="fb-drive-share__row" key={String(person.id)}>
            <span className="fb-drive-share__who">{person.label}</span>
            {editable ? (
              <>
                <Select
                  disabled={busy}
                  onValueChange={(value) =>
                    void save(
                      fromRows(
                        shared.map((row, at) =>
                          at === index ? { ...row, level: value as DriveLevel } : row,
                        ),
                        sharing.everyone,
                      ),
                    )
                  }
                  value={current}
                >
                  <SelectTrigger
                    aria-label={`Access for ${person.label}`}
                    className="fb-drive-share__select"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="view">Viewer</SelectItem>
                    <SelectItem value="edit">Editor</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  aria-label={`Stop sharing with ${person.label}`}
                  disabled={busy}
                  onClick={() =>
                    void save(
                      fromRows(
                        shared.filter((_, at) => at !== index),
                        sharing.everyone,
                      ),
                    )
                  }
                  size="icon"
                  variant="ghost"
                >
                  <CloseIcon aria-hidden />
                </Button>
              </>
            ) : (
              <span className="fb-drive-share__level">{LEVEL_LABELS[current]}</span>
            )}
          </li>
        ))}
      </ul>
      {editable ? (
        <div className="fb-drive-share__add">
          <form
            className="fb-drive-share__form"
            onSubmit={(event) => {
              event.preventDefault();

              if (matches[0]) add(matches[0]);
            }}
          >
            <Input
              aria-label="Find a person by email"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Email"
              value={query}
            />
            <Select onValueChange={(value) => setLevel(value as DriveLevel)} value={level}>
              <SelectTrigger
                aria-label="Access for the new person"
                className="fb-drive-share__select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="view">Viewer</SelectItem>
                <SelectItem value="edit">Editor</SelectItem>
              </SelectContent>
            </Select>
            <Button disabled={busy || !matches[0]} type="submit">
              Share
            </Button>
          </form>
          {query.trim() && matches.length > 0 ? (
            <ul aria-label="People" className="fb-drive-share__matches">
              {matches.map((person) => (
                <li key={String(person.id)}>
                  <button
                    className="fb-drive-share__match fb-slide-right-1"
                    onClick={() => add(person)}
                    type="button"
                  >
                    {person.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <section aria-label="General access" className="fb-drive-share__general">
        <p className="fb-drive-share__note">General access</p>
        {editable ? (
          <Select
            disabled={busy}
            onValueChange={(value) =>
              void save({
                ...sharing,
                everyone: value === 'restricted' ? null : (value as DriveLevel),
              })
            }
            value={general}
          >
            <SelectTrigger aria-label="General access" className="fb-drive-share__general-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="restricted">{GENERAL_LABELS.restricted}</SelectItem>
              <SelectItem value="view">{GENERAL_LABELS.view}</SelectItem>
              <SelectItem value="edit">{GENERAL_LABELS.edit}</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <span className="fb-drive-share__level">{GENERAL_LABELS[general]}</span>
        )}
      </section>
      {inherited.map(({ folder, sharing: passed }) => (
        <section
          aria-label={`Inherited from ${folder.name}`}
          className="fb-drive-share__inherited"
          key={String(folder.id)}
        >
          <p className="fb-drive-share__note">Inherited from {folder.name}</p>
          <ul className="fb-drive-share__list">
            {rows(passed).map(({ person, level: passedLevel }) => (
              <li className="fb-drive-share__row" key={String(person.id)}>
                <span className="fb-drive-share__who">{person.label}</span>
                <span className="fb-drive-share__level">{LEVEL_LABELS[passedLevel]}</span>
              </li>
            ))}
            {passed.everyone ? (
              <li className="fb-drive-share__row">
                <span className="fb-drive-share__who">Everyone signed in</span>
                <span className="fb-drive-share__level">{LEVEL_LABELS[passed.everyone]}</span>
              </li>
            ) : null}
          </ul>
        </section>
      ))}
      {error ? (
        <p className="fb-drive-share__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
