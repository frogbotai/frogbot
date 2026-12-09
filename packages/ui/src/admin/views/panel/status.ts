import type { ClientCollectionConfig } from 'payload';
import { hasAutosaveEnabled, hasDraftsEnabled } from 'payload/shared';

/** A save button the record panel's header shows: each clicks Payload's own button. */
export type PanelSaveButton = 'publish' | 'save' | 'saveDraft';

/** How the collection saves, from its `versions` config, the same as Payload's edit view. */
export type PanelSaveMode = {
  autosave: boolean;
  drafts: boolean;
  showSaveDraftButton: boolean;
};

/** What the record panel's status slot shows. */
export type RecordPanelStatus = {
  buttons: PanelSaveButton[];
  marker?: 'saved' | 'saving' | 'unsaved';
  /** Payload's version status, shown next to Publish while the draft differs from the published record. */
  tag?: 'changed' | 'draft';
};

export type RecordPanelStatusArgs = PanelSaveMode & {
  canSave: boolean;
  editing: boolean;
  modified: boolean;
  /** The browser is offline, so autosave can't save the form's edits. */
  offline?: boolean;
  /** An autosave is pending or in flight. */
  saving: boolean;
  versionStatus?: 'changed' | 'draft' | 'published';
};

/** The collection's save mode, read the way Payload's `DocumentControls` reads it. */
export function panelSaveMode(collectionConfig: ClientCollectionConfig): PanelSaveMode {
  const autosave = hasAutosaveEnabled(collectionConfig);
  const drafts = collectionConfig.versions ? collectionConfig.versions.drafts : undefined;

  return {
    autosave,
    drafts: hasDraftsEnabled(collectionConfig),
    showSaveDraftButton: Boolean(
      autosave &&
      typeof drafts === 'object' &&
      typeof drafts.autosave === 'object' &&
      drafts.autosave.showSaveDraftButton,
    ),
  };
}

/**
 * The status slot for each save mode, as Payload's edit view has it. Without drafts: Save and
 * an Unsaved marker while the form has edits or is new. Drafts without autosave: Save draft and
 * Publish, with the Unsaved marker. Drafts with autosave: Publish (and Save draft when the
 * collection asks for it) with a Saving… or Saved marker; the caller counts an edit waiting for
 * autosave as saving, once that has taken 300 ms, and an edit kept while offline is Unsaved.
 * Without save access: nothing.
 */
export function recordPanelStatus({
  autosave,
  canSave,
  drafts,
  editing,
  modified,
  offline,
  saving,
  showSaveDraftButton,
  versionStatus,
}: RecordPanelStatusArgs): RecordPanelStatus {
  if (!canSave) return { buttons: [] };

  if (!drafts) {
    return {
      buttons: modified || !editing ? ['save'] : [],
      marker: modified ? 'unsaved' : undefined,
    };
  }

  const tag =
    editing && !modified && !saving && versionStatus !== 'published' ? versionStatus : undefined;

  if (!autosave) {
    return { buttons: ['saveDraft', 'publish'], marker: modified ? 'unsaved' : undefined, tag };
  }

  return {
    buttons: showSaveDraftButton ? ['saveDraft', 'publish'] : ['publish'],
    marker: editing ? (saving ? 'saving' : modified && offline ? 'unsaved' : 'saved') : undefined,
    tag,
  };
}
