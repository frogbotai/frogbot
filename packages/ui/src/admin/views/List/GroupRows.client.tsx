'use client';

import { useServerFunctions } from '@payloadcms/ui';
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { scrollParent } from '../../../lib/scroll-parent.js';
import { useRefreshSettle } from '../records/useLiveRefresh.js';
import {
  type GroupRows,
  type ListGroup,
  type ListGroupsQuery,
  RENDER_LIST_GROUPS,
  type RenderListGroupsArgs,
} from './groupRows.js';
import type { RowProps } from './rowProps.js';

/** How far above and below the screen, in pixels, a group's rows load before they show. */
export const GROUP_NEAR_MARGIN = 600;
/** How long groups must stop coming near before they show, so a fast scroll skips those it passes. */
export const GROUP_NEAR_DELAY = 100;

type LoadedGroup = { away?: boolean; failed?: boolean; render?: unknown; rows?: GroupRows };

type LoadedGroups = Record<string, LoadedGroup>;

type GroupRowsContext = {
  groups: LoadedGroups;
  render: unknown;
  setNear: (group: ListGroup, near: boolean) => void;
};

const Context = createContext<GroupRowsContext>({
  groups: {},
  render: undefined,
  setNear: () => undefined,
});

/** Gives the list's groups the rows `useGroupRows` loads. */
export const GroupRowsProvider = Context;

const NO_GROUPS: LoadedGroups = {};

const LOADED_ROW = '--fb-loaded-row';
const IN_USE = ':focus, [data-cell-editing], tr[data-selected]';

function mergeRowProps(all: RowProps[]): RowProps {
  const merged: RowProps = {};

  for (const { cellValues, doneEditable, doneIds, editableCells, rowColors } of all) {
    if (cellValues) merged.cellValues = { ...merged.cellValues, ...cellValues };
    if (doneEditable) merged.doneEditable = [...(merged.doneEditable ?? []), ...doneEditable];
    if (doneIds) merged.doneIds = [...(merged.doneIds ?? []), ...doneIds];
    if (editableCells) merged.editableCells = { ...merged.editableCells, ...editableCells };
    if (rowColors) merged.rowColors = { ...merged.rowColors, ...rowColors };
  }

  return merged;
}

/**
 * Loads the rows of the groups the page shows without them, in one request for the groups near
 * the screen. Next.js runs server functions one after another, so the next request waits for the
 * last one, then asks for the groups near by then instead of those scrolled past. A group that
 * goes away from the screen keeps its rows out of the page, ready to show again. After each
 * server `render`, such as after a save, the groups near the screen load again behind the rows
 * they show, and the others drop theirs. A request that fails waits for `retry`, the network, the
 * next server render, or its group coming near again.
 */
export function useGroupRows({
  query,
  render,
  rowProps,
}: {
  query?: ListGroupsQuery;
  render: unknown;
  /** What the list adds to the rows the page has. */
  rowProps: RowProps;
}) {
  const { serverFunction } = useServerFunctions();
  const queryKey = JSON.stringify(query);
  const [loaded, setLoaded] = useState({ groups: NO_GROUPS, queryKey });
  const groups = loaded.queryKey === queryKey ? loaded.groups : NO_GROUPS;
  const near = useRef(new Map<string, ListGroup>());
  const loading = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ groups, query, queryKey, render, serverFunction });

  latest.current = { groups, query, queryKey, render, serverFunction };

  const loadNear = useCallback(async () => {
    const { groups, query, queryKey, render, serverFunction } = latest.current;
    const wanted = [...near.current.values()].filter(({ key }) => groups[key]?.render !== render);

    if (loading.current || !query || !wanted.length) return;

    loading.current = true;

    const args: RenderListGroupsArgs = { ...query, groups: wanted };
    const result = await Promise.resolve(serverFunction({ name: RENDER_LIST_GROUPS, args }))
      .then((rows) => rows as Record<string, GroupRows>)
      .catch(() => undefined);

    loading.current = false;

    setLoaded((current) => {
      if (latest.current.queryKey !== queryKey) return { ...current };

      const before = current.queryKey === queryKey ? current.groups : NO_GROUPS;
      const after: LoadedGroups = { ...before };

      for (const { key } of wanted) {
        const rows = result?.[key];
        const away = !near.current.has(key);

        if (away && render !== latest.current.render) delete after[key];
        else if (rows) after[key] = { away, render, rows };
        else if (!away) after[key] = { ...before[key], failed: true, render };
      }

      return { groups: after, queryKey };
    });
  }, []);

  const showNear = useCallback(() => {
    setLoaded((current) => {
      const { queryKey, render } = latest.current;
      const before = current.queryKey === queryKey ? current.groups : NO_GROUPS;
      const waiting = [...near.current.keys()].filter((key) => !before[key]);
      const all = Object.entries(before);
      const shown = all.flatMap<[string, LoadedGroup]>(([key, group]) => {
        const away = !near.current.has(key);

        if (away && (group.failed || group.render !== render)) return [];

        return [[key, group.away === away ? group : { ...group, away }]];
      });

      if (
        before === current.groups &&
        !waiting.length &&
        shown.length === all.length &&
        shown.every(([, group], index) => group === all[index][1])
      ) {
        return current;
      }

      for (const key of waiting) shown.push([key, {}]);

      return { groups: Object.fromEntries(shown), queryKey };
    });
  }, []);

  useEffect(showNear, [queryKey, render, showNear]);

  useEffect(() => void loadNear(), [loaded, loadNear, queryKey, render]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const setNear = useCallback(
    (group: ListGroup, isNear: boolean) => {
      if (isNear) near.current.set(group.key, group);
      else near.current.delete(group.key);

      clearTimeout(timer.current);

      timer.current = setTimeout(() => {
        showNear();
        void loadNear();
      }, GROUP_NEAR_DELAY);
    },
    [loadNear, showNear],
  );

  const retry = useCallback(() => {
    setLoaded((current) => ({
      ...current,
      groups: Object.fromEntries(
        Object.entries(current.groups).map(([key, group]) => [
          key,
          group.failed ? { rows: group.rows } : group,
        ]),
      ),
    }));
  }, []);

  const all = Object.values(groups);
  const failed = all.some((group) => group.failed);

  useEffect(() => {
    if (!failed) return undefined;

    window.addEventListener('online', retry);

    return () => window.removeEventListener('online', retry);
  }, [failed, retry]);

  useRefreshSettle(all.some((group) => !group.away && group.render !== render));

  return {
    context: useMemo(() => ({ groups, render, setNear }), [groups, render, setNear]),
    failed,
    retry,
    rowProps: mergeRowProps([
      ...all.flatMap(({ away, rows }) => (rows && !away ? rows.rowProps : [])),
      rowProps,
    ]),
  };
}

function measureLoadedRow(content: HTMLElement) {
  const list = content.closest('.fb-list-group')?.parentElement;

  if (!list || list.style.getPropertyValue(LOADED_ROW)) return;

  const body = [...list.querySelectorAll('tbody')].find(({ rows }) => rows.length);

  if (body?.offsetHeight) {
    list.style.setProperty(LOADED_ROW, `${body.offsetHeight / body.rows.length}px`);
  }
}

/**
 * One group's own rows, while it is `active`: open, with rows the page left out. They load as the
 * group's `containerRef` comes near the screen. The `Table` leaves the page once the group goes
 * away, unless it holds the focus, a cell being edited or the open record, or the group has no
 * `placeholder` table to keep its height. `height` is what its rows took.
 */
export function useLoadedGroup({
  active,
  containerRef,
  group,
  placeholder,
}: {
  active: boolean;
  containerRef: RefObject<HTMLElement | null>;
  group: ListGroup;
  placeholder: boolean;
}): { data?: GroupRows['data']; height?: number; loading: boolean; Table?: ReactNode } {
  const { groups, render, setNear } = use(Context);
  const latest = useRef(group);
  const [height, setHeight] = useState<number>();
  const { key } = group;
  const loaded = active ? groups[key] : undefined;

  latest.current = group;

  useEffect(() => {
    const element = containerRef.current;

    if (!active || !element) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        const near =
          entries.at(-1)?.isIntersecting === true || element.querySelector(IN_USE) !== null;

        const body = element.querySelector('tbody');

        measureLoadedRow(element);
        if (!near && body?.rows.length) setHeight(body.offsetHeight);
        setNear(latest.current, near);
      },
      { root: scrollParent(element), rootMargin: `${GROUP_NEAR_MARGIN}px 0px` },
    );

    observer.observe(element);

    return () => {
      observer.disconnect();
      setNear(latest.current, false);
    };
  }, [active, containerRef, key, setNear]);

  return {
    data: loaded?.rows?.data,
    height: loaded?.away ? height : undefined,
    loading: active && (!loaded || loaded.render !== render),
    Table: loaded?.away && placeholder ? undefined : loaded?.rows?.Table,
  };
}
