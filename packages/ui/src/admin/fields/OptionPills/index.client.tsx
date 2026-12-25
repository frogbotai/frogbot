'use client';

import { DefaultCell } from '@payloadcms/ui';
import type { DefaultCellComponentProps } from 'payload';

import { OptionsText } from '../ReadOnly/OptionsText.client.js';

/** A select or radio cell with option colours, as pills in Payload's own cell. */
export function OptionPills(props: DefaultCellComponentProps) {
  const { cellData, field } = props;
  const pills = <OptionsText field={field} value={cellData} />;

  return (
    <DefaultCell
      {...props}
      field={{ ...field, options: [{ label: pills, value: cellData }] } as typeof field}
    />
  );
}
