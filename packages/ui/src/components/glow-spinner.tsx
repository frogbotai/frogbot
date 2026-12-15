'use client';

import { type ComponentProps, type CSSProperties, useEffect, useState } from 'react';

/** Props for {@link GlowSpinner}. */
export type GlowSpinnerProps = Omit<ComponentProps<'span'>, 'children'> & {
  /** Milliseconds to render nothing first, so an action that finishes sooner never flashes it. Defaults to 0. */
  delay?: number;
  /** What is loading, read by screen readers. Without it the spinner is decorative. */
  label?: string;
  /** Width and height in pixels. Defaults to 20. */
  size?: number;
};

/** FrogBot's loading spinner: a rainbow ring that turns and pulses, and holds still under reduced motion. */
export function GlowSpinner({
  className,
  delay = 0,
  label,
  size,
  style,
  ...props
}: GlowSpinnerProps) {
  const [shown, setShown] = useState(delay === 0);

  useEffect(() => {
    if (!delay) return;
    const timer = setTimeout(() => setShown(true), delay);

    return () => clearTimeout(timer);
  }, [delay]);

  if (!shown) return null;

  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={`fb-glow-spinner${className ? ` ${className}` : ''}`}
      role={label ? 'img' : undefined}
      style={
        size === undefined
          ? style
          : ({ ...style, '--fb-glow-spinner-size': `${size}px` } as CSSProperties)
      }
      {...props}
    >
      <span className="fb-glow-spinner__ring" />
    </span>
  );
}
