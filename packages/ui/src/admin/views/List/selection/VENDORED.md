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

- `DeleteMany` and `RestoreMany` read responses with `readBulkResult` (`bulkResult.ts`): only an array
  `docs` counts, a failed request shows one error with each distinct reason once, and a request that
  changed nothing reports no success.
- `DeleteMany`'s `afterDelete` result names the changed and failed IDs. `ListSelection` and
  `RestoreMany` leave the selection and the page alone when nothing changed, and keep the failed rows
  selected when some changed (`keepFailedSelected.ts`). An across-pages selection is still cleared.
- `shouldPermanentlyDelete` is inlined in `DeleteMany`.
- Comments stripped; house code style.

Run `pnpm vendored`, port what it lists, then update `Commit:` and `Tag:`.
