import type { ClientField } from 'payload';

import { getPath } from '../../cells.js';
import { sentence, type Translate } from '../../notify.js';

type Label = Record<string, string> | string;

type Option = Label | { label: Label; value: string };

function isEmpty(value: unknown): boolean {
  return (
    value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)
  );
}

function readLabel(field: ClientField): Label | undefined {
  const label = 'label' in field ? field.label : undefined;

  return typeof label === 'string' || (label && typeof label === 'object' && !('$$typeof' in label))
    ? label
    : undefined;
}

/**
 * The undo toast's text for one saved cell: `Status changed to Done` for a select or radio,
 * `Due cleared` when the cell is now empty, `Done checked` for a checkbox, otherwise
 * `Title changed`.
 */
export function cellChangeLabel({
  after,
  field,
  label,
  path,
  t,
}: {
  after: Record<string, unknown>;
  field: ClientField;
  /** Translates a field or option label, such as Payload's `getTranslation`. */
  label: (value: Label) => string;
  path: string;
  t: Translate;
}): string {
  const fieldLabel = readLabel(field);
  const name = fieldLabel ? label(fieldLabel) : (path.split('.').pop() ?? path);
  const value = getPath(after, path);

  if (field.type === 'checkbox') {
    return sentence(t(value ? 'frogbot:toastChecked' : 'frogbot:toastUnchecked', { field: name }));
  }

  if (isEmpty(value)) return sentence(t('frogbot:toastCleared', { field: name }));

  if ((field.type === 'select' || field.type === 'radio') && typeof value === 'string') {
    const option = (field.options as Option[]).find((candidate) =>
      typeof candidate === 'object' && 'value' in candidate
        ? candidate.value === value
        : candidate === value,
    );

    const text =
      option && typeof option === 'object' && 'value' in option ? label(option.label) : value;

    return sentence(t('frogbot:toastChanged', { field: name, value: text }));
  }

  return sentence(t('frogbot:toastFieldChanged', { field: name }));
}
