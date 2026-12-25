'use client';
import * as Primitive from '@radix-ui/react-switch';
import type { ComponentProps } from 'react';

export type SwitchProps = Omit<ComponentProps<typeof Primitive.Root>, 'asChild'> & {
  size?: 'default' | 'sm';
};

export function Switch(input: SwitchProps) {
  const {
    asChild: _asChild,
    className,
    size = 'default',
    ...props
  } = input as SwitchProps & ComponentProps<typeof Primitive.Root>;

  return (
    <Primitive.Root
      className={`fb-switch fb-switch--${size}${className ? ` ${className}` : ''}`}
      {...props}
    >
      <Primitive.Thumb className="fb-switch__thumb" />
    </Primitive.Root>
  );
}
