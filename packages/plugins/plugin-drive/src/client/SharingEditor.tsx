'use client';

import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@frogbotai/ui';
import { CloseIcon } from '@frogbotai/ui/icons';
import { useState } from 'react';

import type { DriveItem, DriveLevel } from '../types.js';
import type {
  DriveAdapter,
  DriveInheritedSharing,
  DrivePerson,
  DriveSharedWith,
} from './adapter.js';
import { PersonLabel, SharePeople } from './SharePeople.js';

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
  ownerId?: string | number | null;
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
  ownerId,
  sharing,
}: SharingEditorProps) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const shared = rows(sharing);

  const current = new Set(shared.map(({ person }) => String(person.id)));

  if (ownerId != null) current.add(String(ownerId));

  const save = async (next: DriveSharedWith) => {
    if (busy || !editable) return false;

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

      return true;
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : 'Sharing could not be saved.');

      return false;
    } finally {
      setBusy(false);
    }
  };

  const general: General = sharing.everyone ?? 'restricted';

  return (
    <div className="fb-drive-share">
      {item.kind === 'folder' ? (
        <p className="fb-drive-share__note">Access to this folder applies to everything inside.</p>
      ) : null}
      {editable ? (
        <SharePeople
          adapter={adapter}
          busy={busy}
          current={current}
          onShare={(person, level) =>
            save(fromRows([...shared, { person, level }], sharing.everyone))
          }
        />
      ) : null}
      {error ? (
        <p className="fb-drive-share__error" role="alert">
          {error}
        </p>
      ) : null}
      <section className="fb-drive-share__people">
        <h3 className="fb-drive-share__title">People with access</h3>
        <ul aria-label="Shared with" className="fb-drive-share__list">
          {owner || ownerId != null ? (
            <li className="fb-drive-share__row">
              <PersonLabel person={{ id: ownerId ?? 'owner', label: owner ?? 'Unknown' }} />
              <span className="fb-drive-share__level">Owner</span>
            </li>
          ) : null}
          {shared.map(({ person, level: current }, index) => (
            <li className="fb-drive-share__row" key={String(person.id)}>
              <PersonLabel person={person} />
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
                    title={`Stop sharing with ${person.label}`}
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
                    type="button"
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
      </section>
      <section aria-label="General access" className="fb-drive-share__general">
        <h3 className="fb-drive-share__title">General access</h3>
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
        {inherited.length > 0 ? (
          <p className="fb-drive-share__note">
            This setting doesn’t change access inherited from folders.
          </p>
        ) : null}
      </section>
      {inherited.map(({ folder, sharing: passed }) => (
        <section
          aria-label={`Inherited from ${folder.name}`}
          className="fb-drive-share__inherited"
          key={String(folder.id)}
        >
          <h3 className="fb-drive-share__title">Inherited from {folder.name}</h3>
          <ul className="fb-drive-share__list">
            {rows(passed).map(({ person, level: passedLevel }) => (
              <li className="fb-drive-share__row" key={String(person.id)}>
                <PersonLabel person={person} />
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
    </div>
  );
}
