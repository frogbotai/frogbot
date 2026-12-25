'use client';

import {
  createContext,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { type SidePanelBarProps, useSidePanelEscape } from './side-panel-bar.js';
import { clampSidePanelWidth, SIDE_PANEL_WIDTH, useResizeHandle } from './side-panel-resize.js';

/** Something the side panel shows: a file, a record, an artifact or a tool's live screen. */
export type SidePanelEntry = {
  /** What it is, for example `file` or `record`; the panel's content picks its view by it. */
  kind: string;
  /** Its id within its kind, written to the URL as `?panel=<kind>:<id>`. */
  id: string;
  /**
   * Its name for the bar and the ••• menu, for example `report.pdf`. An entry read from the URL
   * has its id here until its content names it.
   */
  label: string;
  /** Content held in memory for an entry that can't be loaded again by id, such as pasted text. Such entries stay out of the URL. */
  data?: unknown;
  /**
   * How its content shows it this time, for example `preview` for a record the agent opened with
   * `open_record`. It
   * stays out of the URL, so a reload shows the content's own default.
   */
  view?: string;
};

/** How an entry opens. */
export type SidePanelOpenOptions = {
  /**
   * The agent suggested it, as an artifact card does while it streams: the panel opens only when
   * it's closed, so a suggestion never takes it from the person, and `open` resolves `'held'`
   * otherwise.
   */
  agent?: boolean;
  /**
   * Who asked for it, making the entry shown now the back link's target: `panel` for a link inside
   * the panel, `agent` for an open someone asked the agent for, as through `open_record`. An
   * `agent` open takes an open panel and never asks about unsaved edits: the guard saves them or
   * holds the open, and `open` resolves `'held'`.
   */
  from?: 'agent' | 'panel';
  /**
   * The content shown now moved to it on its own, as a record panel does after Duplicate: it takes
   * the shown entry's place and keeps the back link, without asking the guard.
   */
  replace?: boolean;
};

/** Whether `open` showed the entry, or something kept the entry shown now. */
export type SidePanelOpenResult = 'held' | 'shown';

export type SidePanelContextValue = {
  /** The entry shown now, while the panel is open. */
  entry?: SidePanelEntry;
  /** The entry the back link returns to, when the panel was drilled into. */
  parent?: SidePanelEntry;
  /** Every entry opened since the provider mounted, the latest first. */
  opened: readonly SidePanelEntry[];
  expanded: boolean;
  /**
   * Shows an entry, resolving `'shown'` once it shows. It resolves `'held'` when a suggestion from
   * the agent meets an open panel, an `agent` open meets unsaved edits, or the person chooses to stay
   * when the leave dialog asks. Opening the entry shown now keeps its view.
   */
  open: (entry: SidePanelEntry, options?: SidePanelOpenOptions) => Promise<SidePanelOpenResult>;
  close: () => void;
  /** Returns to the parent entry. */
  back: () => void;
  setExpanded: (expanded: boolean) => void;
  /**
   * Lets the content shown now hold off a close, back or switch, for example to ask about unsaved
   * edits: `guard` gets the change and runs it, or doesn't. Pass `undefined` to stop guarding.
   */
  setGuard: (guard: SidePanelGuard | undefined) => void;
  /**
   * Tells the panel a layer inside it, such as a drawer, has Esc, until just after the returned
   * release runs, so the Esc that closed the layer doesn't close the panel too. Use
   * `useSidePanelLayer` instead of calling it directly.
   */
  holdEscape: () => () => void;
};

/** How a guard treats a change that unsaved edits would hold off. */
export type SidePanelGuardOptions = {
  /** `false` never opens a dialog: edits it can't save at once hold the change, and `held` runs. */
  ask?: boolean;
  /** Runs when the change won't run: held without asking, or the person chose to stay. */
  held?: () => void;
};

/** Runs or holds off a change to what the panel shows. */
export type SidePanelGuard = (proceed: () => void, options?: SidePanelGuardOptions) => void;

/** Below this width the panel covers the page as a sheet. */
export const SIDE_PANEL_SHEET_QUERY = '(max-width: 63.99rem)';

const baseClass = 'fb-side-panel-host';

const SidePanelContext = createContext<SidePanelContextValue | undefined>(undefined);

const EscapeContext = createContext<() => boolean>(() => false);

function sameEntry(a: SidePanelEntry | undefined, b: SidePanelEntry | undefined) {
  return Boolean(a && b && a.kind === b.kind && a.id === b.id);
}

function withoutView(entry: SidePanelEntry): SidePanelEntry {
  if (entry.view === undefined) return entry;

  const { view: _view, ...rest } = entry;

  return rest;
}

function readParam(param: string): SidePanelEntry | undefined {
  const value = new URL(window.location.href).searchParams.get(param);
  const colon = value?.indexOf(':') ?? -1;

  if (!value || colon < 1 || colon === value.length - 1) return undefined;

  const id = value.slice(colon + 1);

  return { kind: value.slice(0, colon), id, label: id };
}

function writeParam(param: string, entry: SidePanelEntry | undefined) {
  const url = new URL(window.location.href);
  const value = entry && entry.data === undefined ? `${entry.kind}:${entry.id}` : undefined;

  if ((url.searchParams.get(param) ?? undefined) === value) return;

  url.searchParams.delete(param);

  const raw =
    value === undefined
      ? ''
      : `${param}=${encodeURIComponent(value).replace(/%3A/gi, ':').replace(/%2F/gi, '/')}`;

  const search = [url.search.slice(1), raw].filter(Boolean).join('&');

  const {
    __NA: _app,
    __PRIVATE_NEXTJS_INTERNALS_TREE: _tree,
    _N: _pages,
    ...state
  } = (window.history.state ?? {}) as Record<string, unknown>;

  window.history.replaceState(state, '', `${url.pathname}${search ? `?${search}` : ''}${url.hash}`);
}

/**
 * Holds what the side panel shows: one entry at a time, an in-memory back stack for entries
 * opened from inside the panel, and the list of everything opened since it mounted. The open
 * entry lives in `?panel=<kind>:<id>`, written with `replaceState`, so a reload or shared link
 * reopens it. Pass `param={false}` to keep the URL as it is.
 */
export function SidePanelProvider({
  children,
  param = 'panel',
}: {
  children: ReactNode;
  param?: string | false;
}) {
  const [entry, setEntry] = useState<SidePanelEntry>();
  const [parents, setParents] = useState<SidePanelEntry[]>([]);
  const [opened, setOpened] = useState<SidePanelEntry[]>([]);
  const [expanded, setExpanded] = useState(false);
  const entryRef = useRef(entry);
  const parentsRef = useRef(parents);
  const guardRef = useRef<SidePanelGuard | undefined>(undefined);
  const layersRef = useRef(0);

  useEffect(() => {
    entryRef.current = entry;
  });

  useEffect(() => {
    const initial = param ? readParam(param) : undefined;

    if (!initial) return;

    entryRef.current = initial;
    setEntry(initial);
    setOpened([initial]);
  }, [param]);

  const show = useCallback(
    (next: SidePanelEntry | undefined, stack: SidePanelEntry[]) => {
      entryRef.current = next;
      parentsRef.current = stack;
      setEntry(next);
      setParents(stack);
      if (!next) setExpanded(false);
      if (next) {
        setOpened((list) => [withoutView(next), ...list.filter((item) => !sameEntry(item, next))]);
      }

      if (param) writeParam(param, next);
    },
    [param],
  );

  const guarded = useCallback((change: () => void, options?: SidePanelGuardOptions) => {
    const guard = guardRef.current;

    if (guard) guard(change, options);
    else change();
  }, []);

  const open = useCallback<SidePanelContextValue['open']>(
    (next, options) => {
      const current = entryRef.current;
      const parents = parentsRef.current;

      if (current && sameEntry(current, next)) {
        if (next.label !== current.label) show({ ...current, ...withoutView(next) }, parents);

        return Promise.resolve('shown');
      }

      if (current && options?.agent) return Promise.resolve('held');

      if (current && options?.replace) {
        show(next, parents);

        return Promise.resolve('shown');
      }

      return new Promise((resolve) => {
        const change = () => {
          const shown = entryRef.current;

          show(next, shown && options?.from ? [...parentsRef.current, withoutView(shown)] : []);
          resolve('shown');
        };

        const held = () => resolve('held');

        guarded(change, options?.from === 'agent' ? { ask: false, held } : { held });
      });
    },
    [guarded, show],
  );

  const close = useCallback(() => guarded(() => show(undefined, [])), [guarded, show]);

  const back = useCallback(() => {
    const parents = parentsRef.current;
    const parent = parents.at(-1);

    if (parent) guarded(() => show(parent, parents.slice(0, -1)));
  }, [guarded, show]);

  const setGuard = useCallback((guard: SidePanelGuard | undefined) => {
    guardRef.current = guard;
  }, []);

  const holdEscape = useCallback(() => {
    let held = true;

    layersRef.current += 1;

    return () => {
      if (!held) return;

      held = false;

      window.setTimeout(() => {
        layersRef.current -= 1;
      }, 0);
    };
  }, []);

  const escapeHeld = useCallback(() => layersRef.current > 0, []);

  const value = useMemo<SidePanelContextValue>(
    () => ({
      back,
      close,
      entry,
      expanded,
      holdEscape,
      open,
      opened,
      parent: parents.at(-1),
      setExpanded,
      setGuard,
    }),
    [back, close, entry, expanded, holdEscape, open, opened, parents, setGuard],
  );

  return (
    <SidePanelContext value={value}>
      <EscapeContext value={escapeHeld}>{children}</EscapeContext>
    </SidePanelContext>
  );
}

/** The side panel around the caller, or `undefined` outside a `SidePanelProvider`. */
export function useSidePanel(): SidePanelContextValue | undefined {
  return use(SidePanelContext);
}

/**
 * Keeps Esc from closing the side panel while `open` is true, for a layer inside it that closes
 * on Esc itself without marking the key handled, such as a drawer.
 */
export function useSidePanelLayer(open: boolean): void {
  const holdEscape = useSidePanel()?.holdEscape;

  useEffect(() => (open && holdEscape ? holdEscape() : undefined), [holdEscape, open]);
}

/** Wraps `children` in a `SidePanelProvider` unless one is already above them. */
export function EnsureSidePanel({ children }: { children: ReactNode }) {
  if (useSidePanel()) return children;

  return <SidePanelProvider>{children}</SidePanelProvider>;
}

function subscribeSheet(callback: () => void) {
  const media = window.matchMedia(SIDE_PANEL_SHEET_QUERY);

  media.addEventListener('change', callback);

  return () => media.removeEventListener('change', callback);
}

function useSidePanelSheet(): boolean {
  return useSyncExternalStore(
    subscribeSheet,
    () => window.matchMedia(SIDE_PANEL_SHEET_QUERY).matches,
    () => false,
  );
}

/** The Expand or Collapse button for this panel's `SidePanelBar`; none on a sheet, which already covers the page. */
export function useSidePanelExpand(): Pick<SidePanelBarProps, 'labels' | 'onExpand'> {
  const panel = useSidePanel();
  const sheet = useSidePanelSheet();

  if (!panel || sheet) return {};

  return {
    labels: { expand: panel.expanded ? 'Collapse' : 'Expand' },
    onExpand: () => panel.setExpanded(!panel.expanded),
  };
}

function readWidth(key: string): number {
  try {
    const saved = Number(window.localStorage.getItem(key));

    return saved ? clampSidePanelWidth(saved) : SIDE_PANEL_WIDTH.default;
  } catch {
    return SIDE_PANEL_WIDTH.default;
  }
}

function saveWidth(key: string, width: number) {
  try {
    window.localStorage.setItem(key, String(width));
  } catch {
    return;
  }
}

type SidePanelHostProps = {
  children: ReactNode;
  className?: string;
  label?: string;
  storageKey?: string;
};

/**
 * The region beside a page that shows the open side panel entry: `children` render inside it
 * while an entry is open. It resizes from its left edge and keeps the width in `localStorage`
 * under `storageKey`, expands over the page, and below 64rem covers the page as a sheet. Esc
 * closes it unless a menu, listbox or dialog inside has the key.
 */
export function SidePanelHost(props: SidePanelHostProps) {
  const panel = useSidePanel();

  if (!panel?.entry) return null;

  return <SidePanelHostInner {...props} entry={panel.entry} panel={panel} />;
}

function maxWidth(panel: HTMLElement | null): number {
  const shell = panel?.parentElement?.clientWidth;

  if (!shell) return SIDE_PANEL_WIDTH.max;

  return Math.max(SIDE_PANEL_WIDTH.min, Math.min(SIDE_PANEL_WIDTH.max, Math.floor(shell * 0.7)));
}

const LAYERS = '.payload__modal-container, .payload-toast-container, [data-sonner-toaster]';

const TOAST_HOST =
  ':scope > section[aria-label^="Notifications"][aria-live][aria-relevant="additions text"]';

function holdsLayer(element: Element) {
  return (
    element.matches(LAYERS) ||
    element.querySelector(LAYERS) !== null ||
    element.querySelector(TOAST_HOST) !== null
  );
}

function useSheetFocus(ref: RefObject<HTMLElement | null>, sheet: boolean) {
  useEffect(() => {
    const opener = document.activeElement;
    const panel = ref.current;
    const others: Element[] = [];

    if (sheet && panel) {
      for (let node: Element = panel; node.parentElement && node !== document.body;) {
        for (const sibling of node.parentElement.children) {
          if (sibling !== node && !sibling.hasAttribute('inert') && !holdsLayer(sibling)) {
            others.push(sibling);
          }
        }

        node = node.parentElement;
      }

      for (const element of others) element.setAttribute('inert', '');

      if (!panel.contains(document.activeElement)) {
        (panel.querySelector<HTMLElement>(FOCUSABLE) ?? panel).focus();
      }
    }

    return () => {
      for (const element of others) element.removeAttribute('inert');

      const active = document.activeElement;

      if (!active || active === document.body || panel?.contains(active)) {
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      }
    };
  }, [ref, sheet]);
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

function SidePanelHostInner({
  children,
  className,
  entry,
  label = 'Side panel',
  panel,
  storageKey = 'fb-side-panel-width',
}: SidePanelHostProps & { entry: SidePanelEntry; panel: SidePanelContextValue }) {
  const sheet = useSidePanelSheet();
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState<number>(SIDE_PANEL_WIDTH.default);
  const clamp = (next: number) =>
    clampSidePanelWidth(next, { max: maxWidth(ref.current), min: SIDE_PANEL_WIDTH.min });

  useEffect(() => {
    setWidth(
      clampSidePanelWidth(readWidth(storageKey), {
        max: maxWidth(ref.current),
        min: SIDE_PANEL_WIDTH.min,
      }),
    );
  }, [storageKey]);

  useSheetFocus(ref, sheet);

  const escapeHeld = use(EscapeContext);

  useSidePanelEscape(panel.close, escapeHeld);

  const resize = useResizeHandle({
    clamp,
    onCommit: (next) => saveWidth(storageKey, next),
    onResize: setWidth,
    panelRef: ref,
    width,
  });

  const classes = [
    baseClass,
    panel.expanded && `${baseClass}--expanded`,
    sheet && `${baseClass}--sheet`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <aside
      aria-label={label}
      className={classes}
      data-panel-kind={entry.kind}
      ref={ref}
      style={{ '--fb-side-panel-width': `${width}px` } as CSSProperties}
      tabIndex={-1}
    >
      {sheet || panel.expanded ? null : (
        <div
          aria-label="Resize panel"
          aria-orientation="vertical"
          aria-valuemax={maxWidth(ref.current)}
          aria-valuemin={SIDE_PANEL_WIDTH.min}
          aria-valuenow={width}
          className={`${baseClass}__resize`}
          role="separator"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a focusable separator is the WAI-ARIA window splitter widget
          tabIndex={0}
          {...resize}
        />
      )}
      {children}
    </aside>
  );
}
