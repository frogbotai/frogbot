'use client';

import { type AvatarUser, resolveUserAvatar, UserAvatar } from '@frogbotai/ui';
import { $createTextNode, type TextNode } from '@payloadcms/richtext-lexical/lexical';
import { useLexicalComposerContext } from '@payloadcms/richtext-lexical/lexical/react/LexicalComposerContext';
import {
  LexicalTypeaheadMenuPlugin,
  MenuOption,
  useBasicTypeaheadTriggerMatch,
} from '@payloadcms/richtext-lexical/lexical/react/LexicalTypeaheadMenuPlugin';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { $createMentionNode } from '../node.js';
import {
  type MentionCollection,
  type MentionData,
  type MentionFeatureClientProps,
  recordLabel,
} from '../shared.js';

const LIMIT = 5;
const DEBOUNCE_MS = 300;
const menu = 'slash-menu-popup';

type Row = Record<string, unknown> & { id: number | string };

type Agent = { hidden?: boolean; label?: string; mode?: string; slug: string };

class MentionOption extends MenuOption {
  data: MentionData;
  detail?: string;
  group: string;
  name?: string;
  person: AvatarUser;

  constructor(args: {
    data: MentionData;
    detail?: string;
    group: string;
    name?: string;
    person: AvatarUser;
  }) {
    super(`${args.data.kind ?? args.data.relationTo}:${String(args.data.value)}`);

    this.data = args.data;
    this.detail = args.detail;
    this.group = args.group;
    this.name = args.name;
    this.person = args.person;
  }
}

function recordOption(row: Row, collection: MentionCollection): MentionOption {
  const title = row[collection.titleField];
  const email = collection.auth && typeof row.email === 'string' ? row.email : undefined;
  const label = recordLabel(row, collection.titleField);
  const named = typeof title === 'string' && title && collection.titleField !== 'email';

  return new MentionOption({
    data: { label, relationTo: collection.slug, value: row.id },
    detail: named ? email : undefined,
    group: collection.label,
    name: named ? title : collection.auth ? undefined : label,
    person: row,
  });
}

function searchURL(api: string, collection: MentionCollection, query: string): string {
  const { auth, avatarFields, slug, titleField } = collection;
  const params = new URLSearchParams({ depth: '0', limit: String(LIMIT), sort: titleField });
  const fields = [...new Set([titleField, ...(auth ? ['email'] : [])])];

  [...fields, ...avatarFields].forEach((field) => params.set(`select[${field}]`, 'true'));

  if (query && titleField === 'id') {
    params.set('where[id][equals]', query);
  } else if (query) {
    fields.forEach((field, index) => params.set(`where[or][${index}][${field}][like]`, query));
  }

  return `${api}/${slug}?${params}`;
}

async function fetchJSON<T>(url: string, signal: AbortSignal, fallback: T): Promise<T> {
  const response = await fetch(url, { credentials: 'include', signal });

  return response.ok ? ((await response.json()) as T) : fallback;
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);

    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

function useAgents(api: string, allowed: string[], open: boolean): Agent[] {
  const key = allowed.join(',');
  const [agents, setAgents] = useState<Agent[] | null>(null);

  useEffect(() => {
    if (!open || agents || !key) return;

    const controller = new AbortController();
    const slugs = key.split(',');

    fetchJSON<{ agents?: Agent[] }>(`${api}/agents`, controller.signal, { agents: [] })
      .then(({ agents: listed = [] }) =>
        setAgents(
          slugs.flatMap((slug) => {
            const agent = listed.find((candidate) => candidate.slug === slug);

            return agent && !agent.hidden && agent.mode !== 'subagent' ? [agent] : [];
          }),
        ),
      )
      .catch(() => undefined);

    return () => controller.abort();
  }, [agents, api, key, open]);

  return agents ?? [];
}

type Results = { options: MentionOption[]; query: string | null };

function useOptions(clientProps: MentionFeatureClientProps, query: string | null): Results {
  const { agents: allowed, api } = clientProps;
  const collectionsKey = JSON.stringify(clientProps.collections);
  const searched = useDebounced(query, DEBOUNCE_MS);
  const agents = useAgents(api, allowed, query !== null);
  const [records, setRecords] = useState<Results>({ options: [], query: null });

  useEffect(() => {
    if (searched === null) return;

    const controller = new AbortController();
    const collections = JSON.parse(collectionsKey) as MentionCollection[];

    Promise.all(
      collections.map((collection) =>
        fetchJSON<{ docs?: Row[] }>(searchURL(api, collection, searched), controller.signal, {
          docs: [],
        }).then(({ docs = [] }) => docs.map((row) => recordOption(row, collection))),
      ),
    )
      .then((groups) => setRecords({ options: groups.flat(), query: searched }))
      .catch(() => undefined);

    return () => controller.abort();
  }, [api, collectionsKey, searched]);

  if (query === null || records.query !== query) return { options: [], query: records.query };

  const needle = query.toLowerCase();

  const agentOptions = agents
    .filter((agent) =>
      [agent.label, agent.slug].some((text) => text?.toLowerCase().includes(needle)),
    )
    .slice(0, LIMIT)
    .map(
      (agent) =>
        new MentionOption({
          data: { kind: 'agent', label: agent.label ?? agent.slug, value: agent.slug },
          group: 'Agents',
          name: agent.label ?? agent.slug,
          person: { id: agent.slug },
        }),
    );

  return { options: [...agentOptions, ...records.options], query };
}

function highlight(text: string, query: string): ReactNode {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;

  if (at < 0) return text;

  return (
    <>
      {text.slice(0, at)}
      <strong>{text.slice(at, at + query.length)}</strong>
      {text.slice(at + query.length)}
    </>
  );
}

function emptyText({ agents, collections }: MentionFeatureClientProps): string {
  return !agents.length && collections.length === 1 && collections[0].auth
    ? 'No people match'
    : 'No matches';
}

/** The `@` typeahead: lists agents, then records by collection, and inserts the one you pick. */
export function MentionPlugin({ clientProps }: { clientProps: MentionFeatureClientProps }) {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const results = useOptions(clientProps, query);
  const trigger = useBasicTypeaheadTriggerMatch('@', { minLength: 0 });

  const select = useCallback(
    (option: MentionOption, queryNode: TextNode | null, close: () => void) => {
      editor.update(() => {
        const mention = $createMentionNode(option.data);
        const space = $createTextNode(' ');

        if (queryNode) queryNode.replace(mention);

        mention.insertAfter(space);
        space.select();
        close();
      });
    },
    [editor],
  );

  const options = results.query === query ? results.options : [];
  const empty = Boolean(query) && results.query === query && !options.length;
  const grouped = new Set(options.map((option) => option.group)).size > 1;

  return (
    <LexicalTypeaheadMenuPlugin<MentionOption>
      menuRenderFn={(
        anchor,
        { options: shown, selectedIndex, selectOptionAndCleanUp, setHighlightedIndex },
        matching,
      ) =>
        anchor.current && (shown.length || empty)
          ? createPortal(
              <div className={`${menu} fb-mention-menu`} role="listbox">
                {[...new Set(shown.map((option) => option.group))].map((group) => (
                  <div className={`${menu}__group`} key={group}>
                    {grouped ? <div className={`${menu}__group-title`}>{group}</div> : null}
                    {shown.map((option, index) =>
                      option.group === group ? (
                        <button
                          aria-selected={selectedIndex === index}
                          className={`${menu}__item fb-mention-menu__item${selectedIndex === index ? ` ${menu}__item--selected` : ''}`}
                          key={option.key}
                          onClick={() => {
                            setHighlightedIndex(index);
                            selectOptionAndCleanUp(option);
                          }}
                          onMouseEnter={() => setHighlightedIndex(index)}
                          ref={option.setRefElement}
                          role="option"
                          tabIndex={-1}
                          type="button"
                        >
                          <UserAvatar
                            {...resolveUserAvatar({
                              avatar: clientProps.avatar,
                              user: option.person,
                            })}
                            name={option.name}
                            size={20}
                          />
                          <span className={`${menu}__item-text fb-mention-menu__name`}>
                            {highlight(option.data.label, matching)}
                          </span>
                          {option.detail ? (
                            <span className="fb-mention-menu__email">
                              {highlight(option.detail, matching)}
                            </span>
                          ) : null}
                        </button>
                      ) : null,
                    )}
                  </div>
                ))}
                {shown.length ? null : (
                  <div className={`${menu}__group`}>
                    <p className="fb-mention-menu__empty">{emptyText(clientProps)}</p>
                  </div>
                )}
              </div>,
              anchor.current,
            )
          : null
      }
      onQueryChange={setQuery}
      onSelectOption={select}
      options={options}
      triggerFn={trigger}
    />
  );
}
