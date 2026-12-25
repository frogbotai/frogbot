# Vendored: Payload list selection

Ported from the Payload monorepo — `packages/ui/src/`.

- Upstream: https://github.com/payloadcms/payload
- Path: `packages/ui/src`
- Commit: `a493e60a77e9116b29bd9ff026641f48b6184336`
- Tag: `v4.0.0-beta.14`
- License: MIT, reproduced in [`THIRD_PARTY_NOTICES.md`](../../../../../THIRD_PARTY_NOTICES.md)

Ported because Payload's bulk delete and restore count `docs.length` as changed records even when
the request fails, and FrogBot's error `Problem` uses `docs` for its documentation link. A refused
delete then reported "47 Pages moved to trash" and cleared the selection. `ListSelection` is ported
with them because it owns the delete's `afterDelete`, and `RestoreMany` and the bar markup aren't
exported from `@payloadcms/ui`.

## Files

| Local                      | Upstream                             |
| -------------------------- | ------------------------------------ |
| `ListSelection.client.tsx` | `views/List/ListSelection/index.tsx` |
| `DeleteMany.client.tsx`    | `elements/DeleteMany/index.tsx`      |
| `RestoreMany.client.tsx`   | `elements/RestoreMany/index.tsx`     |
| `ListSelectionBar.tsx`     | `elements/ListSelection/index.tsx`   |

## Local modifications

- The Select all button reads "Select all 6", not "Select all (6)", to match the bulk bar's design
  (DR-176).
- `DeleteMany` and `RestoreMany` read responses with `readBulkResult` (`bulkResult.ts`): only an array
  `docs` counts, a failed request shows one error with each distinct reason once, and a request that
  changed nothing reports no success.
- `DeleteMany`'s `afterDelete` result names the changed and failed IDs. `ListSelection` and
  `RestoreMany` leave the selection and the page alone when a request failed and changed nothing.
  When it changed some, they keep the failed rows selected and stay on the current page
  (`keepFailedSelected.ts`); an across-pages selection is still cleared. A success clears and
  reloads as Payload does, even when it changed nothing.
- Both navigate from `window.location.search` (`useAfterBulkAction.ts`), not `useSearchParams()`.
  The list rewrites its URL with `history.replaceState`, which Next's search params don't see, so
  navigating from them restores the old URL and Payload's `SelectionProvider` clears the selection.
- `shouldPermanentlyDelete` is inlined in `DeleteMany`. Each opening of its dialog starts from the
  trash again, and the text and confirm button name the operation: Move to trash, or Delete
  permanently (FrogBot's `deletePermanentlyCount`, `moveToTrash`, `confirmDeletePermanently`).
- `DeleteMany`'s success toast uses FrogBot's `toastTrashedMany` / `toastDeletedMany` with the
  record labels ("2 deals moved to the trash"), like the rest of FrogBot's toasts.
- `ListSelection` wraps the bar in `.fb-list-selection` (`ListSelection.css`) so it scrolls
  sideways in a narrow toolbar.
- Comments stripped; house code style.

Delete the port when Payload's bulk delete and restore count only an array `docs` (or FrogBot's
`Problem` drops its top-level `docs`, #1239) and keep the failed rows selected after a refused or
partial request.

Run `pnpm vendored`, port what it lists, then update `Commit:` and `Tag:`.
