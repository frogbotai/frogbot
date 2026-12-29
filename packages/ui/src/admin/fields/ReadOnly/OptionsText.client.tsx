'use client';

import '../OptionPills/index.css';

import { useTranslation } from '@payloadcms/ui';
import type { ClientField, Option } from 'payload';

import { OptionPill } from '../../../components/option-pill.js';
import { getOptionColor, hasOptionColors } from '../optionColor.js';
import { optionLabel } from '../optionLabel.js';
import { toValueList } from './readOnlyText.js';

/** A select or radio value as text: option labels, or coloured pills when the field has option colours. */
export function OptionsText({ field, value }: { field: ClientField; value: unknown }) {
  const { i18n } = useTranslation();
  const options: Option[] = 'options' in field && Array.isArray(field.options) ? field.options : [];
  const values = toValueList(value);

  if (!values.length) return null;

  if (!hasOptionColors(field)) {
    return values.map((item) => optionLabel({ i18n, options, value: item })).join(', ');
  }

  return (
    <span className="option-pills">
      {values.map((item) => (
        <OptionPill color={getOptionColor({ field, value: item }) ?? 'gray'} key={String(item)}>
          {optionLabel({ i18n, options, value: item })}
        </OptionPill>
      ))}
    </span>
  );
}
