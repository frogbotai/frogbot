'use client';

import './index.css';

import { DefaultCell, useTranslation } from '@payloadcms/ui';
import type { DefaultCellComponentProps, Option } from 'payload';

import { OptionPill } from '../../../components/option-pill.js';
import { getOptionColor } from '../optionColor.js';
import { optionLabel } from '../optionLabel.js';

export function OptionPills(props: DefaultCellComponentProps) {
  const { cellData, field } = props;
  const { i18n } = useTranslation();

  const options: Option[] = 'options' in field && Array.isArray(field.options) ? field.options : [];
  const values: unknown[] = Array.isArray(cellData) ? cellData : [cellData];

  const pills = (
    <span className="option-pills">
      {values.map((value) => (
        <OptionPill color={getOptionColor({ field, value }) ?? 'gray'} key={String(value)}>
          {optionLabel({ i18n, options, value })}
        </OptionPill>
      ))}
    </span>
  );

  return (
    <DefaultCell
      {...props}
      field={{ ...field, options: [{ label: pills, value: cellData }] } as typeof field}
    />
  );
}
