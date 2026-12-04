import { Slot } from '@radix-ui/react-slot';
import type { ButtonHTMLAttributes } from 'react';

import { type Slide, slideClass } from './slide.js';

const slideClassName = /\bfb-slide-(?:(?:up|right|left|down)-[123]|none)(?![\w-])/;

export type ButtonVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';

export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon';

export function buttonVariants({
  className,
  size = 'default',
  slide,
  variant = 'default',
}: {
  className?: string;
  size?: ButtonSize | null;
  slide?: Slide;
  variant?: ButtonVariant | null;
} = {}) {
  const named = slideClassName.test(className ?? '');
  const direction = slide ?? (named || variant === 'link' ? 'none' : 'up');

  return `fb-button fb-button--${variant ?? 'default'} fb-button--size-${size ?? 'default'}${slideClass(direction)}${className ? ` ${className}` : ''}`;
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean;
  size?: ButtonSize | null;
  /** Hover motion: `up` by default; `none` for `variant="link"` or a `className` that names an `fb-slide-*` class. */
  slide?: Slide;
  variant?: ButtonVariant | null;
}

export function Button({ asChild, className, size, slide, variant, ...props }: ButtonProps) {
  const Component = asChild ? Slot : 'button';

  return <Component className={buttonVariants({ className, size, slide, variant })} {...props} />;
}
