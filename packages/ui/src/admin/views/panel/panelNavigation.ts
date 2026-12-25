import type { ClientCollectionConfig, SanitizedPermissions } from 'payload';
import { formatAdminURL } from 'payload/shared';

import { shallowPopEvent, shallowRouteState } from '../../utilities/shallowRoute.js';
import { getPanelSettings, type PanelSettings } from './config.js';
import type {
  RecordPanelContextValue,
  RecordPanelGuardOptions,
  RecordPanelNav,
  RecordPanelOpenOptions,
  RecordPanelParent,
} from './types.js';

/** How many records the back link can step through. */
export const MAX_PANEL_PARENTS = 5;

type RecordRef = { collection: string; id: string };

/**
 * Reads `?record=`: `<id>` names a record of the view's collection, and `<slug>:<id>` one of
 * another collection, when `slug` is one.
 */
export function parseRecordParam(
  param: string | undefined,
  viewCollection: string,
  isCollection: (slug: string) => boolean,
): RecordRef | undefined {
  if (!param) return undefined;

  const colon = param.indexOf(':');

  if (colon > 0 && colon < param.length - 1) {
    const collection = param.slice(0, colon);
    if (isCollection(collection)) return { collection, id: param.slice(colon + 1) };
  }

  return { collection: viewCollection, id: param };
}

/**
 * The `?record=` value for a record: its id in the view's collection, `<slug>:<id>` in another,
 * or in the view's own when the id has a colon, so it reads back as the same record.
 */
export function formatRecordParam(viewCollection: string, collection: string, id: string): string {
  return collection === viewCollection && !id.includes(':') ? id : `${collection}:${id}`;
}

export function editURL(adminRoute: string, collectionSlug: string, id?: number | string): string {
  return formatAdminURL({
    adminRoute,
    path: `/collections/${collectionSlug}/${id === undefined ? 'create' : encodeURIComponent(String(id))}`,
  });
}

/** The `history.state` key on the entry a phone sheet pushed, so Back closes the sheet. */
export const SHEET_HISTORY_STATE = 'fbPanel';

/** Whether the current history entry is one a phone sheet pushed. */
export function onSheetEntry(): boolean {
  return Boolean((window.history.state as Record<string, unknown> | null)?.[SHEET_HISTORY_STATE]);
}

/**
 * Writes `?record=` without a navigation. It replaces the history entry, so Back doesn't step
 * through each record, except with `push`, which a phone sheet opening uses so Back closes it.
 * Closing a sheet that pushed its entry goes back over it instead, leaving no entry behind, even
 * a Create sheet, whose URL has no `?record=` to clear;
 * `keep` clears `?record=` but keeps that entry, for a sheet that stays open on a new record.
 * Returns a promise of the move when it goes back, since the browser changes the URL later.
 */
export function replaceRecordParam(
  param: string | undefined,
  { keep = false, push = false }: { keep?: boolean; push?: boolean } = {},
): Promise<void> | undefined {
  const pushed = onSheetEntry();

  if (param === undefined && pushed && !keep && !push) {
    const moved = new Promise<void>((resolve) => {
      for (const event of ['popstate', shallowPopEvent]) {
        window.addEventListener(event, () => resolve(), { capture: true, once: true });
      }
    });

    window.history.back();

    return moved;
  }

  const url = new URL(window.location.href);
  if ((url.searchParams.get('record') ?? undefined) === param && !push) return undefined;

  if (param === undefined) url.searchParams.delete('record');
  else url.searchParams.set('record', param);

  const state = {
    [shallowRouteState]: true,
    ...(push || pushed ? { [SHEET_HISTORY_STATE]: true } : {}),
  };

  const href = `${url.pathname}${url.search}`;

  if (push) window.history.pushState(state, '', href);
  else window.history.replaceState(state, '', href);

  return undefined;
}

export function isNewTabClick(event?: RecordPanelOpenOptions) {
  return Boolean(event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1));
}

export function wantsTitle(options?: RecordPanelOpenOptions) {
  return options?.focus === 'title' || (options?.detail ?? 0) > 1;
}

/**
 * The parents and move for a record opened from inside the panel: back to it when it is already
 * in the chain, otherwise pushed with at most `MAX_PANEL_PARENTS` parents, the oldest dropped.
 */
export function stackOnto(
  parents: RecordPanelParent[],
  next: RecordRef,
): { label?: string; nav: RecordPanelNav; parents: RecordPanelParent[] } {
  const index = parents.findIndex(
    (parent) => parent.collection === next.collection && parent.id === next.id,
  );

  return index >= 0
    ? { label: parents[index].title, nav: 'pop', parents: parents.slice(0, index) }
    : { nav: 'push', parents: parents.slice(-MAX_PANEL_PARENTS) };
}

/**
 * The record panel as the panel's body sees it while a record of another collection is on top:
 * `collectionSlug`, `open`, `create`, `guard`, `reload` and `recordParam` speak for that
 * collection, `openId` is the record's, and `notify` drops its events, since the view's
 * listeners can't tell its ids from their own.
 */
export function scopeToCollection(
  panel: RecordPanelContextValue,
  collection: string,
  scoped: {
    guard: (action: () => void, collection: string, options?: RecordPanelGuardOptions) => void;
    reload: (id: number | string, collection: string, updatedAt?: string) => void;
    settings: PanelSettings;
  },
): RecordPanelContextValue {
  const { state } = panel;

  return {
    ...panel,
    collectionSlug: collection,
    create: (initialData, options) => panel.create(initialData, { collection, ...options }),
    enabled: true,
    guard: (action, options) => scoped.guard(action, collection, options),
    notify: () => undefined,
    open: (id, options) => panel.open(id, { collection, ...options }),
    openId: state.mode === 'edit' ? state.id : undefined,
    recordParam: (id) => formatRecordParam(panel.collectionSlug, collection, String(id)),
    reload: (id, updatedAt) => scoped.reload(id, collection, updatedAt),
    settings: scoped.settings,
  };
}

/**
 * Whether a record of another collection opens in the panel: the user can read the collection
 * and it has the panel, which every collection has inside another side panel.
 */
export function opensInPanel(
  collectionConfig: ClientCollectionConfig | undefined,
  permissions: SanitizedPermissions | undefined,
  embedded: boolean,
): boolean {
  return Boolean(
    collectionConfig &&
    permissions?.collections?.[collectionConfig.slug]?.read &&
    (embedded || getPanelSettings(collectionConfig) !== false),
  );
}

/**
 * The nearest parent the user can still read, with the ones before it: parents deleted or no
 * longer readable are skipped, `none` means none is left, and `failed` that a check failed for
 * another reason.
 */
export async function liveParent(
  stack: RecordPanelParent[],
  apiRoute: string,
): Promise<'failed' | 'none' | { parent: RecordPanelParent; remaining: RecordPanelParent[] }> {
  const remaining = [...stack];

  for (let parent = remaining.pop(); parent; parent = remaining.pop()) {
    const response = await fetch(
      formatAdminURL({
        apiRoute,
        path: `/${parent.collection}/${encodeURIComponent(parent.id)}?depth=0`,
      }),
      { credentials: 'include' },
    ).catch(() => undefined);

    if (response?.ok) return { parent, remaining };
    if (response?.status !== 403 && response?.status !== 404) return 'failed';
  }

  return 'none';
}

const noop = () => undefined;

/** The record panel outside a collection view, which does nothing. */
export const CLOSED: RecordPanelContextValue = {
  back: noop,
  close: noop,
  collectionSlug: '',
  create: noop,
  embedded: false,
  enabled: false,
  expand: noop,
  guard: (action) => action(),
  lastNav: 'switch',
  notify: noop,
  open: noop,
  recordParam: String,
  reload: noop,
  reset: noop,
  setForm: noop,
  settings: false,
  state: { mode: 'closed' },
  subscribe: () => noop,
  switchTo: noop,
};

const DOUBLE_CLICK_MS = 300;

let pendingClose: ReturnType<typeof setTimeout> | undefined;

/**
 * Opens a record from a card, chip or bar, or closes the panel when that record is already open,
 * so a second click on the open record puts it away. A mouse click waits out the double-click
 * window before closing, so the second click of a double click keeps the record open and selects
 * its title instead. A Cmd, Ctrl, Shift or middle click still opens the full page in a new tab.
 * List rows open with `open` only: a second click there edits.
 */
export function toggleRecord(
  panel: Pick<RecordPanelContextValue, 'close' | 'open' | 'openId'>,
  id: number | string,
  event?: RecordPanelOpenOptions,
): void {
  clearTimeout(pendingClose);
  pendingClose = undefined;

  if (panel.openId !== String(id) || isNewTabClick(event) || wantsTitle(event)) {
    panel.open(id, event);

    return;
  }

  if (event?.detail === 1) pendingClose = setTimeout(panel.close, DOUBLE_CLICK_MS);
  else panel.close();
}

/**
 * The record `?record=` names, or the embedded panel's `record`: inside another side panel it is
 * always the view's collection. `withoutPanel` is set for a record of another collection that has
 * `panel: false`, which opens on its edit page instead.
 */
export function readLinkedRecord({
  collectionSlug,
  embedded,
  getEntityConfig,
  isCollection,
  recordParam,
}: {
  collectionSlug: string;
  embedded: boolean;
  getEntityConfig: (args: { collectionSlug: string }) => ClientCollectionConfig;
  isCollection: (slug: string) => boolean;
  recordParam: string | undefined;
}): (RecordRef & { withoutPanel: boolean }) | undefined {
  if (embedded) {
    return recordParam
      ? { collection: collectionSlug, id: recordParam, withoutPanel: false }
      : undefined;
  }

  const linked = parseRecordParam(recordParam, collectionSlug, isCollection);
  if (!linked) return undefined;

  const withoutPanel =
    linked.collection !== collectionSlug &&
    getPanelSettings(getEntityConfig({ collectionSlug: linked.collection })) === false;

  return { ...linked, withoutPanel };
}
