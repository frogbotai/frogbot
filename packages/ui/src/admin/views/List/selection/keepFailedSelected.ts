import type { useSelection } from '@payloadcms/ui';

type Selection = Pick<
  ReturnType<typeof useSelection>,
  'selected' | 'setSelection' | 'toggleAll'
> & {
  selectAll: string;
};

/**
 * What a bulk action left selected: `unchanged` when it failed without changing anything,
 * `kept` when only the failed rows stay selected, `cleared` when the whole selection was cleared.
 */
export type SelectionAfterBulk = 'cleared' | 'kept' | 'unchanged';

/**
 * Settles the selection after a bulk action. A request that failed and changed nothing leaves it
 * as it is. A partial success deselects the changed rows and keeps the failed ones selected,
 * unless every record across pages was selected, since those rows aren't all on the page.
 * Anything else clears it, as Payload does.
 */
export function keepFailedSelected({
  selection,
  changedIDs,
  failed,
}: {
  selection: Selection;
  changedIDs: (number | string)[];
  failed: boolean;
}): SelectionAfterBulk {
  if (failed && changedIDs.length === 0) return 'unchanged';

  if (!failed || selection.selectAll === 'allAvailable') {
    selection.toggleAll();

    return 'cleared';
  }

  for (const id of changedIDs) {
    if (selection.selected.get(id)) selection.setSelection(id);
  }

  return 'kept';
}
