'use client';

import { DefaultCell } from '@payloadcms/ui';
import type { DefaultCellComponentProps } from 'payload';

import { isEmptyValue } from '../kind.js';

export function BarcodeCell(props: DefaultCellComponentProps) {
  if (isEmptyValue(props.cellData)) return null;

  return <DefaultCell {...props} />;
}
