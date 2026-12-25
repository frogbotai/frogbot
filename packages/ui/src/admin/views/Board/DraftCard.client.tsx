'use client';

import { useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';

import { InlineAddCard } from '../../../board/InlineAddCard.js';
import { isEmptyValue } from '../../fields/kind.js';
import { resolveFieldAtPath } from '../fieldPath.js';
import { InlineAddPicker } from '../inlineAdd/InlineAddPicker.client.js';
import { missingFieldText } from './newCard.js';
import type { BoardDraft, useInlineAdd } from './useInlineAdd.js';

/** A card being typed into a column, with a picker for each required field it still needs. */
export function DraftCard({
  draft,
  fields,
  inline,
  onOpenForm,
  pickers,
}: {
  draft: BoardDraft;
  /** The collection's fields, which `pickers` names by dot path. */
  fields: ClientField[];
  inline: ReturnType<typeof useInlineAdd>;
  onOpenForm: () => void;
  pickers: string[];
}) {
  const { i18n } = useTranslation();

  return (
    <InlineAddCard
      error={draft.error}
      onCancel={() => inline.remove(draft.id)}
      onChange={(title) => inline.change(draft.id, title)}
      onOpenForm={onOpenForm}
      onSubmit={(next) => inline.submit(draft.id, next)}
      pickers={pickers.flatMap((path) => {
        const field = resolveFieldAtPath(fields, path)?.field;
        const pick = draft.picks[path];

        if (!field) return [];

        return {
          error: missingFieldText(field, path, i18n),
          input: (
            <InlineAddPicker
              field={field}
              invalid={draft.tried}
              onPick={(next) => inline.pick(draft.id, path, next)}
              path={path}
              pick={pick}
            />
          ),
          path,
          set: !isEmptyValue(pick?.value),
        };
      })}
      saving={draft.saving}
      tried={draft.tried}
      value={draft.title}
    />
  );
}
