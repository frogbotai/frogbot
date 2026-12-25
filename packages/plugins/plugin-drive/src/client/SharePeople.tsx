'use client';

import {
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  UserAvatar,
} from '@frogbotai/ui';
import { useEffect, useState } from 'react';

import type { DriveLevel } from '../types.js';
import type { DriveAdapter, DrivePerson } from './adapter.js';

type Results = { query: string; matches?: DrivePerson[] };

function usePeople(adapter: DriveAdapter, query: string) {
  const [results, setResults] = useState<Results>();

  useEffect(() => {
    if (!query) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      adapter.people(query, controller.signal).then(
        (matches) => {
          if (!controller.signal.aborted) setResults({ query, matches });
        },
        () => {
          if (!controller.signal.aborted) setResults({ query });
        },
      );
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [adapter, query]);

  return results?.query === query ? results : undefined;
}

/** Only an explicit choice or a single unambiguous match can grant access. */
export function SharePeople({
  adapter,
  busy,
  current,
  onShare,
}: {
  adapter: DriveAdapter;
  busy: boolean;
  current: Set<string>;
  onShare: (person: DrivePerson, level: DriveLevel) => Promise<boolean>;
}) {
  const [level, setLevel] = useState<DriveLevel>('view');
  const [query, setQuery] = useState('');
  const text = query.trim();
  const results = usePeople(adapter, text);
  const matches = results?.matches;

  const share = async (person: DrivePerson) => {
    if (busy || current.has(String(person.id))) return;

    if (await onShare(person, level)) {
      setQuery('');
      setLevel('view');
    }
  };

  return (
    <div className="fb-drive-share__add">
      <h3 className="fb-drive-share__title">Add people</h3>
      <div className="fb-drive-share__form">
        <Input
          aria-label="Find a person by email"
          autoComplete="off"
          disabled={busy}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (!event.nativeEvent.isComposing && matches?.length === 1 && matches[0]) {
                void share(matches[0]);
              }
            }

            if (event.key === 'Escape' && query) {
              event.preventDefault();
              event.stopPropagation();
              setQuery('');
            }
          }}
          placeholder="Search by email"
          value={query}
        />
        <Select
          disabled={busy}
          onValueChange={(value) => setLevel(value as DriveLevel)}
          value={level}
        >
          <SelectTrigger aria-label="Access for the new person" className="fb-drive-share__select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="view">Viewer</SelectItem>
            <SelectItem value="edit">Editor</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {text && !matches?.length ? (
        <p className="fb-drive-share__note" role="status">
          {!results
            ? 'Searching…'
            : !matches
              ? 'Couldn’t look up people. Try again.'
              : 'No matching people.'}
        </p>
      ) : null}
      {matches?.length ? (
        <ul aria-label="People" className="fb-drive-share__matches">
          {matches.map((person) => {
            const known = current.has(String(person.id));

            return (
              <li key={String(person.id)}>
                <button
                  className="fb-drive-share__match fb-slide-right-1"
                  disabled={busy || known}
                  onClick={() => void share(person)}
                  type="button"
                >
                  <PersonLabel person={person} />
                  <span>{known ? 'Already added' : 'Share'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/** Identifies people with the same display name by email where available. */
export function PersonLabel({ person }: { person: DrivePerson }) {
  const { email, id, label } = person;

  return (
    <>
      <span aria-hidden>
        <UserAvatar colorSeed={id} name={label} size={28} />
      </span>
      <span className="fb-drive-share__who" title={email ?? label}>
        <span>{label}</span>
        {email && email !== label ? <span className="fb-drive-share__note">{email}</span> : null}
      </span>
    </>
  );
}
