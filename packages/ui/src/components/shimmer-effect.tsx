import type { HTMLAttributes } from 'react';

export type ShimmerEffectProps = HTMLAttributes<HTMLDivElement> & {
  /** Leaves out the sweep, for a placeholder nobody can see yet. Default `false`. */
  still?: boolean;
};

/** A sweeping placeholder for content that is loading. Size it with a class or `style`. */
export function ShimmerEffect({ className, still = false, ...props }: ShimmerEffectProps) {
  return (
    <div className={`fb-shimmer${className ? ` ${className}` : ''}`} {...props}>
      {still ? null : <div className="fb-shimmer__shine" />}
    </div>
  );
}
