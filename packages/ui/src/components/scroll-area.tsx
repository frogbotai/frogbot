'use client';
import * as Primitive from '@radix-ui/react-scroll-area';
import type { ComponentProps } from 'react';

export type ScrollAreaProps = Omit<ComponentProps<typeof Primitive.Root>, 'asChild'> & {
  orientation?: 'horizontal' | 'vertical';
};

export function ScrollArea(input: ScrollAreaProps) {
  const {
    asChild: _asChild,
    className,
    children,
    orientation = 'vertical',
    ...props
  } = input as ScrollAreaProps & ComponentProps<typeof Primitive.Root>;

  return (
    <Primitive.Root className={`fb-scroll-area${className ? ` ${className}` : ''}`} {...props}>
      <Primitive.Viewport className="fb-scroll-area__viewport">{children}</Primitive.Viewport>
      <ScrollBar orientation={orientation} />
      <Primitive.Corner />
    </Primitive.Root>
  );
}

export function ScrollBar(input: Omit<ComponentProps<typeof Primitive.Scrollbar>, 'asChild'>) {
  const {
    asChild: _asChild,
    className,
    orientation = 'vertical',
    ...props
  } = input as ComponentProps<typeof Primitive.Scrollbar>;

  return (
    <Primitive.Scrollbar
      orientation={orientation}
      className={`fb-scroll-area__scrollbar fb-scroll-area__scrollbar--${orientation}${className ? ` ${className}` : ''}`}
      {...props}
    >
      <Primitive.Thumb className="fb-scroll-area__thumb" />
    </Primitive.Scrollbar>
  );
}
