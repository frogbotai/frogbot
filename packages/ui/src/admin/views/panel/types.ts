import type { Data } from 'payload';

import type { SidePanelGuardOptions } from '../../../components/side-panel-host.js';
import type { PanelSettings } from './config.js';

/** How `guard` treats a change over unsaved edits, and which record it guards. */
export type RecordPanelGuardOptions = SidePanelGuardOptions & { record?: number | string };

/**
 * A save or delete the panel made, so views can update the record behind it, or the panel closing
 * without either, so a view can drop what it drew for it, such as a pending create.
 */
export type RecordPanelEvent =
  | { doc: Data & { id: number | string }; operation: 'create' | 'update'; type: 'saved' }
  | { id: number | string; type: 'deleted' }
  | { mode: 'create' | 'edit'; type: 'closed' };

/** What the form inside the panel reports: unsaved edits to guard, and the title for a back link. */
export type RecordPanelForm = {
  /** The collection autosaves drafts, so leaving saves the pending edit instead of asking. */
  autosave?: boolean;
  /** Saves the pending autosave edit now; resolves whether it saved. */
  flush?: () => Promise<boolean>;
  modified: boolean;
  /** The form shows Live Preview. */
  previewing?: boolean;
  title?: string;
  /** The saved record's `updatedAt`. */
  updatedAt?: string;
};

/**
 * An inline cell edit open in the view: `pending` while it holds an unsaved or saving value, and
 * `commit` to save it, resolving whether it saved.
 */
export type RecordPanelCellEdit = { commit: () => Promise<boolean>; pending: () => boolean };

/**
 * The panel's slot for the view's open cell edit: `setCellEdit` is called with the edit, and with
 * `undefined` when it closes; `cellEditPending` says whether `guard` would save it before leaving.
 */
export type RecordPanelCellEditSlot = {
  cellEditPending: () => boolean;
  setCellEdit: (edit: RecordPanelCellEdit | undefined) => void;
};

/** A record the panel was drilled into from, which its back link returns to. */
export type RecordPanelParent = { collection: string; id: string; title: string };

/**
 * Options for `open`: a click's modifier keys and click count, `from: 'panel'` when a record opens
 * from inside the panel, `focus: 'title'` to select its title, as a double click (`detail` 2)
 * does, and `collection` for a record of another collection. Without `collection`, a record opened
 * from inside the panel belongs to the open record's collection, and any other to the view's.
 */
export type RecordPanelOpenOptions = Partial<
  Pick<MouseEvent, 'button' | 'ctrlKey' | 'detail' | 'metaKey' | 'shiftKey'>
> & { collection?: string; focus?: 'title'; from?: 'panel' };

/** A request for the open record's title to take focus with its text selected. */
export type RecordPanelTitleFocus = { collection: string; id: string; key: number };

/**
 * Options for `create`: `from: 'panel'` when the record is created from inside the panel, and
 * `collection` as for `open`.
 */
export type RecordPanelCreateOptions = { collection?: string; from?: 'panel' };

/** How the panel last moved: into a record opened from inside it, back to its parent, or to another record. */
export type RecordPanelNav = 'pop' | 'push' | 'switch';

/** What the panel shows: a record, a create form, each in its own collection, or nothing. */
export type RecordPanelState =
  | {
      collection: string;
      id: string;
      mode: 'edit';
      /** It renders in Live Preview, as when the agent opened it or it was showing the preview. */
      preview?: boolean;
      version?: number;
    }
  | { collection: string; initialData?: Data; key: number; mode: 'create' }
  | { mode: 'closed' };

export type RecordPanelContextValue = {
  /**
   * Returns to the parent the panel was drilled into from, asking first when the form has unsaved
   * edits. Parents deleted or no longer readable are skipped; with none left, the back link goes
   * away. When the check fails for another reason, the panel stays where it is.
   */
  back: () => void;
  /** Closes the panel, asking first when the form has unsaved edits. */
  close: () => void;
  /**
   * The view's collection. Inside the panel's body it is the open record's collection, which
   * differs from the view's while a related record of another collection is on top.
   */
  collectionSlug: string;
  /**
   * Opens a create form in the panel; the first save switches it to the new record. With
   * `from: 'panel'` the open record becomes the parent its back link returns to, as with `open`.
   */
  create: (initialData?: Data, options?: RecordPanelCreateOptions) => void;
  /** Whether the panel runs inside another side panel, such as the chat's, which owns its frame. */
  embedded: boolean;
  /** Whether the collection has the panel. With `panel: false` records open their edit page. */
  enabled: boolean;
  /** How the panel last moved, which picks its slide: `push`, `pop` or `switch`. */
  lastNav: RecordPanelNav;
  /**
   * Runs `action`, first saving an open cell edit and then asking with the leave-without-saving
   * confirm when the form has unsaved edits. A cell edit that fails to save keeps its error and
   * `action` never runs. With `record`, it asks only when that record is open, and leaving renders
   * the record again without the edits, as before a cell edit on it. With `ask: false` it never
   * asks: it saves an autosaved form first, and otherwise, or when an edit is still open or the
   * save fails, runs `held` instead of `action`.
   */
  guard: (action: () => void, options?: RecordPanelGuardOptions) => void;
  /** Opens the open record's full edit page. */
  expand: () => void;
  /**
   * Sends a panel save or delete to every view listening with `useRecordPanelEvents`. Events of a
   * record of another collection are dropped, since its ids can match the view's records.
   */
  notify: (event: RecordPanelEvent) => void;
  /**
   * Opens a record in the panel, switching from the open one. A Cmd, Ctrl, Shift or middle click
   * opens its edit page in a new tab instead. With `from: 'panel'` the open record becomes the
   * parent its back link returns to; any other open starts fresh. A double click, or
   * `focus: 'title'`, also selects the record's title, even when it is already open. A record of
   * another collection opens in the panel when the user can read it and its collection has the
   * panel, and on its edit page otherwise. The stack keeps five parents; opening one of them goes
   * back to it.
   */
  open: (id: number | string, options?: RecordPanelOpenOptions) => void;
  /** The open record's id, while one of the view's collection is open. */
  openId?: string;
  /** The record the back link returns to, when the panel was drilled into. */
  parent?: RecordPanelParent;
  /**
   * Renders the open record again after it changed elsewhere, as after a cell edit. Does nothing
   * when another record is open or the panel's form has unsaved edits, or, given the change's
   * `updatedAt`, when the open copy is that new already, as after the panel's own save. A record
   * shown in Live Preview stays in it.
   */
  reload: (id: number | string, updatedAt?: string) => void;
  /**
   * The `?record=` value that names a record of `collectionSlug`: its id, or `<slug>:<id>` when
   * the collection isn't the view's, as in `?record=projects:42`.
   */
  recordParam: (id: number | string) => string;
  /** Closes the panel without asking, as after a delete or a missing record. */
  reset: () => void;
  settings: PanelSettings;
  /** Called by the form inside the panel with its unsaved state. */
  setForm: (form: RecordPanelForm | undefined) => void;
  state: RecordPanelState;
  subscribe: (listener: (event: RecordPanelEvent) => void) => () => void;
  /** The latest request for the open record's title to take focus, from `open`. */
  titleFocus?: RecordPanelTitleFocus;
  /**
   * Shows another record in place without asking, as after a duplicate. With `from`, it does so
   * only while the panel still shows that record.
   */
  switchTo: (id: number | string, options?: { from?: number | string }) => void;
};
