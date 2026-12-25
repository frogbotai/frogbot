'use client';

import { useField } from '@payloadcms/ui';
import type { ComponentProps } from 'react';

import { DateMenu } from './DateMenu.client.js';
import { OptionMenu } from './OptionMenu.client.js';

/** The menu a date, select, radio or relationship field edits with, bound to its value in the form. */
export function FieldMenu(props: Omit<ComponentProps<typeof OptionMenu>, 'onChange' | 'value'>) {
  const { setValue, value } = useField<unknown>({ path: props.path });
  const Menu = props.field.type === 'date' ? DateMenu : OptionMenu;

  return <Menu {...props} onChange={(next: unknown) => setValue(next)} value={value} />;
}
