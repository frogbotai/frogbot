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

import type { DriveGrant, DriveGrantTarget, DriveItem, DriveLevel } from '../types.js';
import type { DriveAdapter, DriveInheritedGrants, DrivePerson } from './adapter.js';

function grantUser(grant: DriveGrant): string | undefined {
  const user = grant.user;

  if (typeof user === 'object' && user !== null) return String(user.id);

  return user === undefined || user === null ? undefined : String(user);
}

function grantLabel(grant: DriveGrant, people: ReadonlyMap<string, string>): string {
  if (grant.to === 'everyone') return 'Everyone signed in';

  if (grant.to === 'role') return `Role: ${grant.role ?? ''}`;

  const user = grantUser(grant) ?? '';
  const named = grant.user as { email?: unknown; name?: unknown } | undefined;

  return (
    people.get(user) ??
    (typeof named?.name === 'string' ? named.name : undefined) ??
    (typeof named?.email === 'string' ? named.email : undefined) ??
    `Person ${user}`
  );
}

function plain(grant: DriveGrant): DriveGrant {
  if (grant.to === 'everyone') return { to: 'everyone', level: grant.level };

  if (grant.to === 'role') return { to: 'role', role: grant.role ?? '', level: grant.level };

  return { to: 'user', user: grantUser(grant) ?? '', level: grant.level };
}

function sameTarget(a: DriveGrant, b: DriveGrant): boolean {
  return (
    a.to === b.to &&
    (a.to !== 'role' || a.role === b.role) &&
    (a.to !== 'user' || grantUser(a) === grantUser(b))
  );
}

export type SharingEditorProps = {
  adapter: DriveAdapter;
  item: DriveItem;
  grants: readonly DriveGrant[];
  /** Whether the person may change the grants; otherwise they're listed only. */
  editable: boolean;
  /** The owner's name, shown first. */
  owner?: string;
  /** The grants it takes from the folders above it, listed read-only under its own. */
  inherited?: readonly DriveInheritedGrants[];
  onSaved: (grants: DriveGrant[]) => void;
};

/**
 * Who a file or folder is shared with, and at what level. A folder's grants reach everything
 * inside it, so the folders above an item list theirs under its own, read-only. Each change saves
 * at once.
 */
export function SharingEditor({
  adapter,
  editable,
  grants,
  inherited = [],
  item,
  onSaved,
  owner,
}: SharingEditorProps) {
  const [to, setTo] = useState<DriveGrantTarget>('user');
  const [level, setLevel] = useState<DriveLevel>('view');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<DrivePerson[]>([]);
  const [people, setPeople] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (to !== 'user' || !query.trim()) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      adapter.people(query.trim(), controller.signal).then(setMatches, () => setMatches([]));
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [adapter, query, to]);

  const save = async (next: DriveGrant[]) => {
    setBusy(true);
    setError(undefined);

    try {
      onSaved(await adapter.share(item, next.map(plain)));
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : 'Sharing could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const add = (grant: DriveGrant) => {
    const rest = grants.filter((existing) => !sameTarget(existing, grant));

    setQuery('');
    setMatches([]);
    void save([...rest, grant]);
  };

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
        {grants.map((grant, index) => (
          <li
            className="fb-drive-share__row"
            key={`${grant.to}:${grant.role ?? grantUser(grant) ?? index}`}
          >
            <span className="fb-drive-share__who">{grantLabel(grant, people)}</span>
            {editable ? (
              <>
                <Select
                  disabled={busy}
                  onValueChange={(value) =>
                    void save(
                      grants.map((other, at) =>
                        at === index ? { ...other, level: value as DriveLevel } : other,
                      ),
                    )
                  }
                  value={grant.level}
                >
                  <SelectTrigger aria-label="Access" className="fb-drive-share__select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="view">View</SelectItem>
                    <SelectItem value="edit">Edit</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  aria-label={`Stop sharing with ${grantLabel(grant, people)}`}
                  disabled={busy}
                  onClick={() => void save(grants.filter((_, at) => at !== index))}
                  size="icon"
                  variant="ghost"
                >
                  <CloseIcon aria-hidden />
                </Button>
              </>
            ) : (
              <span className="fb-drive-share__level">
                {grant.level === 'edit' ? 'Edit' : 'View'}
              </span>
            )}
          </li>
        ))}
      </ul>
      {inherited.map(({ folder, grants: passed }) => (
        <section
          aria-label={`Inherited from ${folder.name}`}
          className="fb-drive-share__inherited"
          key={String(folder.id)}
        >
          <p className="fb-drive-share__note">Inherited from {folder.name}</p>
          <ul className="fb-drive-share__list">
            {passed.map((grant, index) => (
              <li
                className="fb-drive-share__row"
                key={`${grant.to}:${grant.role ?? grantUser(grant) ?? index}`}
              >
                <span className="fb-drive-share__who">{grantLabel(grant, people)}</span>
                <span className="fb-drive-share__level">
                  {grant.level === 'edit' ? 'Edit' : 'View'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {editable ? (
        <div className="fb-drive-share__add">
          <div className="fb-drive-share__controls">
            <Select onValueChange={(value) => setTo(value as DriveGrantTarget)} value={to}>
              <SelectTrigger aria-label="Share with" className="fb-drive-share__select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="user">Person</SelectItem>
                <SelectItem value="role">Role</SelectItem>
                <SelectItem value="everyone">Everyone</SelectItem>
              </SelectContent>
            </Select>
            <Select onValueChange={(value) => setLevel(value as DriveLevel)} value={level}>
              <SelectTrigger
                aria-label="Access for the new share"
                className="fb-drive-share__select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="view">View</SelectItem>
                <SelectItem value="edit">Edit</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {to === 'everyone' ? (
            <Button disabled={busy} onClick={() => add({ to: 'everyone', level })}>
              Share with everyone
            </Button>
          ) : (
            <form
              className="fb-drive-share__form"
              onSubmit={(event) => {
                event.preventDefault();

                const value = query.trim();

                if (!value) return;

                if (to === 'role') add({ to: 'role', role: value, level });
                else if (matches[0]) add({ to: 'user', user: matches[0].id, level });
              }}
            >
              <Input
                aria-label={to === 'role' ? 'Role' : 'Find a person by email'}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={to === 'role' ? 'Role, such as sales' : 'Email'}
                value={query}
              />
              <Button disabled={busy || !query.trim()} type="submit">
                Share
              </Button>
            </form>
          )}
          {to === 'user' && query.trim() && matches.length > 0 ? (
            <ul aria-label="People" className="fb-drive-share__matches">
              {matches.map((person) => (
                <li key={String(person.id)}>
                  <button
                    className="fb-drive-share__match fb-slide-right-1"
                    onClick={() => {
                      setPeople((known) => new Map(known).set(String(person.id), person.label));
                      add({ to: 'user', user: person.id, level });
                    }}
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
      {error ? (
        <p className="fb-drive-share__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
