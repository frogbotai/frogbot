'use client';

import './PanelPickers.css';

import {
  FieldError,
  FieldLabel,
  ReactSelect,
  type ReactSelectOption,
  useAuth,
  useConfig,
  useField,
  useTranslation,
} from '@payloadcms/ui';
import type { RelationshipFieldClient } from 'payload';
import { formatAdminURL } from 'payload/shared';
import * as qs from 'qs-esm';
import { useEffect, useMemo, useRef, useState } from 'react';

import { UserAvatar } from '../../../components/user-avatar.js';
import CheckIcon from '../../../icons/icons/CheckIcon.js';
import { useUserAvatar } from '../../utilities/useUserAvatar.js';
import type { Translate } from '../notify.js';
import { emptyText } from './emptyText.js';
import { PanelFieldLabel } from './PanelFieldLabel.client.js';

type Id = number | string;

/**
 * A person as the picker shows them: a name, an email when the collection has one, their photo
 * from `avatarField()`, and an id.
 */
export type Person = { avatarURL?: string; email?: string; id: Id; name?: string };

export type PanelPersonFieldProps = {
  field: RelationshipFieldClient;
  path: string;
  readOnly?: boolean;
};

const LIMIT = 10;

function toId(value: unknown): Id | undefined {
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'id' in value) return value.id as Id;

  return undefined;
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

function PersonLabel({ person, name }: { name?: string; person: Person }) {
  const picture = useUserAvatar()(person);

  return (
    <>
      <UserAvatar {...picture} name={name} size={20} />
      <span className="fb-panel-person__name">{name ?? person.email}</span>
    </>
  );
}

/**
 * A relationship to people, as a property row: an avatar and the name at rest, and a picker whose
 * rows show the avatar, the name and the email, with you first and marked "(you)". Typing searches
 * the name and email on the server, within the field's `filterOptions` as Payload's relationship
 * input applies them. An empty value offers "Assign to me" when the filter lets you in. People
 * pickers are relationships to an auth collection, or fields with `admin.custom.frogbot.person: true`.
 */
export function PanelPersonField({ field, path, readOnly = false }: PanelPersonFieldProps) {
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const { user } = useAuth();
  const { config, getEntityConfig } = useConfig();
  const { filterOptions, setValue, showError, value } = useField<unknown>({ path });
  const relationTo = field.relationTo as string;
  const filter = filterOptions?.[relationTo];
  const scope = typeof filter === 'object' ? filter : undefined;
  const target = getEntityConfig({ collectionSlug: relationTo });
  const titleField = target?.admin?.useAsTitle;
  const hasEmail =
    Boolean(target?.auth) || target?.fields.some((f) => 'name' in f && f.name === 'email');

  const api = config.routes.api;
  const id = path.replace(/\./g, '__');
  const inputId = `field-${id}-input`;
  const selectedId = toId(value);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [found, setFound] = useState<Id[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);
  const requested = useRef(new Set<string>());
  const emailQueryable = useRef(true);
  const viewer = user && user.collection === relationTo ? (user as { id: Id }).id : undefined;
  const [allowed, setAllowed] = useState<{ id: Id; scope: string; yes: boolean }>();
  const scopeKey = JSON.stringify(scope ?? null);
  const me =
    viewer === undefined || filter === false
      ? undefined
      : !scope || (allowed?.id === viewer && allowed.scope === scopeKey && allowed.yes)
        ? viewer
        : undefined;

  const toPerson = useMemo(
    () =>
      (doc: Record<string, unknown>): Person => ({
        avatarURL: text(doc.avatarURL),
        email: text(doc.email),
        id: doc.id as Id,
        name: titleField && titleField !== 'id' ? text(doc[titleField]) : undefined,
      }),
    [titleField],
  );

  useEffect(() => {
    const missing = [selectedId, me].filter(
      (one): one is Id =>
        one !== undefined && !people[String(one)] && !requested.current.has(String(one)),
    );

    if (!missing.length) return;

    for (const one of missing) requested.current.add(String(one));

    const query = qs.stringify(
      { depth: 0, limit: missing.length, where: { id: { in: missing } } },
      { addQueryPrefix: true },
    );

    void fetch(formatAdminURL({ apiRoute: api, path: `/${relationTo}${query}` }), {
      credentials: 'include',
    })
      .then((response) => (response.ok ? response.json() : undefined))
      .then((result?: { docs: Record<string, unknown>[] }) => {
        if (!result) return;

        setPeople((known) => ({
          ...known,
          ...Object.fromEntries(result.docs.map((doc) => [String(doc.id), toPerson(doc)])),
        }));
      });
  }, [api, me, people, relationTo, selectedId, toPerson]);

  useEffect(() => {
    if (viewer === undefined || scopeKey === 'null') return;
    const query = qs.stringify(
      { depth: 0, limit: 1, where: { and: [{ id: { equals: viewer } }, JSON.parse(scopeKey)] } },
      { addQueryPrefix: true },
    );

    void fetch(formatAdminURL({ apiRoute: api, path: `/${relationTo}${query}` }), {
      credentials: 'include',
    })
      .then((response) => (response.ok ? response.json() : undefined))
      .then((result?: { docs: Record<string, unknown>[] }) =>
        setAllowed({
          id: viewer,
          scope: scopeKey,
          yes: Boolean(result?.docs.some((doc) => String(doc.id) === String(viewer))),
        }),
      );
  }, [api, relationTo, scopeKey, viewer]);

  const load = (term: string) => {
    const request = ++latest.current;

    if (filter === false) {
      setFound([]);
      setLoading(false);

      return;
    }

    const words = term.trim();
    const withEmail = hasEmail && emailQueryable.current;
    const or = [
      ...(titleField && titleField !== 'id' ? [{ [titleField]: { like: words } }] : []),
      ...(withEmail ? [{ email: { like: words } }] : []),
    ];

    const match = words && or.length ? { or } : undefined;
    const where = match && scope ? { and: [scope, match] } : (match ?? scope);
    const query = qs.stringify(
      { depth: 0, limit: LIMIT, ...(where ? { where } : {}) },
      { addQueryPrefix: true },
    );

    setLoading(true);

    void fetch(formatAdminURL({ apiRoute: api, path: `/${relationTo}${query}` }), {
      credentials: 'include',
    })
      .then(
        async (response): Promise<'retry' | undefined | { docs: Record<string, unknown>[] }> => {
          if (response.status === 400 && withEmail && match) {
            emailQueryable.current = false;

            return 'retry';
          }

          return response.ok ? response.json() : undefined;
        },
      )
      .then((result) => {
        if (request !== latest.current) return;
        if (result === 'retry') return load(term);
        const docs = result?.docs ?? [];

        setPeople((known) => ({
          ...known,
          ...Object.fromEntries(docs.map((doc) => [String(doc.id), toPerson(doc)])),
        }));

        setFound(docs.map((doc) => doc.id as Id));
      })
      .finally(() => {
        if (request === latest.current) setLoading(false);
      });
  };

  const person = (one: Id): Person => people[String(one)] ?? { id: one };
  const pinned = me !== undefined && (!search || found.includes(me)) ? [me] : [];
  const ids = [...pinned, ...found.filter((one) => one !== me)];
  const options: ReactSelectOption[] = ids.map((one) => ({
    label: person(one).name ?? person(one).email ?? String(one),
    value: one,
  }));

  const selected =
    selectedId === undefined
      ? []
      : [
          {
            label: person(selectedId).name ?? person(selectedId).email ?? String(selectedId),
            value: selectedId,
          },
        ];

  const placeholder = emptyText(field, i18n);

  return (
    <div
      className={['field-type', 'fb-panel-person', showError && 'error', readOnly && 'read-only']
        .filter(Boolean)
        .join(' ')}
      id={`field-${id}`}
    >
      <PanelFieldLabel
        fallback={
          <FieldLabel
            htmlFor={inputId}
            label={field.label}
            localized={field.localized}
            path={path}
            required={field.required}
          />
        }
        htmlFor={inputId}
        path={path}
      />
      <div className="field-type__wrap fb-panel-person__wrap">
        <FieldError path={path} showError={showError} />
        <div className="fb-panel-person__input">
          <ReactSelect
            classNames={{ menu: () => 'fb-panel-person__menu' }}
            disabled={readOnly}
            filterOption={() => true}
            formatOptionLabel={(option, { context }) => {
              const one = person(option.value as Id);

              return (
                <span className="fb-panel-person__option">
                  <PersonLabel name={one.name ?? String(option.label)} person={one} />
                  {context === 'menu' && one.id === me ? (
                    <span className="fb-panel-person__you">{t('frogbot:panelPersonYou')}</span>
                  ) : null}
                  {context === 'menu' && one.email && one.name ? (
                    <span className="fb-panel-person__email">{one.email}</span>
                  ) : null}
                  {context === 'menu' && one.id === selectedId ? (
                    <CheckIcon aria-hidden className="fb-panel-select__check" size={16} />
                  ) : null}
                </span>
              );
            }}
            inputId={inputId}
            isClearable={!field.required}
            isLoading={loading}
            onChange={(next) => {
              const option = Array.isArray(next) ? next[0] : next;
              setValue(option ? (option as ReactSelectOption).value : null);
            }}
            onInputChange={(term) => {
              setSearch(term);
              load(term);
            }}
            onMenuOpen={() => load(search)}
            options={options}
            placeholder={placeholder}
            showError={showError}
            value={selected}
          />
        </div>
        {selectedId === undefined && me !== undefined && !readOnly ? (
          <button
            className="fb-panel-person__me fb-slide-right-1"
            onClick={() => setValue(me)}
            type="button"
          >
            {t('frogbot:panelAssignToMe')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Whether a relationship row picks people: one auth collection, or `admin.custom.frogbot.person`. */
export function isPersonField(
  field: RelationshipFieldClient,
  isAuth: (slug: string) => boolean,
): boolean {
  if (field.hasMany || typeof field.relationTo !== 'string') return false;
  const custom = field.admin?.custom?.frogbot as { person?: unknown } | undefined;

  return custom?.person === true || isAuth(field.relationTo);
}
