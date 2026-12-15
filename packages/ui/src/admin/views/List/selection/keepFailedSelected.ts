import type { useSelection } from '@payloadcms/ui';

type Selection = Pick<
  ReturnType<typeof useSelection>,
  'selected' | 'setSelection' | 'toggleAll'
> & {
  selectAll: string;
};

/**
 * After a bulk action changed some records, deselects the changed ones and keeps the rest
 * selected when the action failed for some. Clears the whole selection when nothing failed,
 * or when every record across pages was selected, since those rows aren't all on the page.
 */
export function keepFailedSelected({
  selection,
  changedIDs,
  failed,
}: {
  selection: Selection;
  changedIDs: (number | string)[];
  failed: boolean;
}): void {
  if (!failed || selection.selectAll === 'allAvailable') {
    selection.toggleAll();

    return;
  }

  for (const id of changedIDs) {
    if (selection.selected.get(id)) selection.setSelection(id);
  }
}
