import type { ComponentProps, CSSProperties } from 'react';

/** Props for {@link GlowSpinner}. */
export type GlowSpinnerProps = Omit<ComponentProps<'span'>, 'children'> & {
  /** What is loading, read by screen readers. Without it the spinner is decorative. */
  label?: string;
  /** Width and height in pixels. Defaults to 20. */
  size?: number;
};

/** FrogBot's loading spinner: a rainbow ring that turns and pulses, and holds still under reduced motion. */
export function GlowSpinner({ className, label, size, style, ...props }: GlowSpinnerProps) {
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
