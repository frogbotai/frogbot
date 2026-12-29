import type { HTMLAttributes } from 'react';

/** A sweeping placeholder for content that is loading. Size it with a class or `style`. */
export function ShimmerEffect({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`fb-shimmer${className ? ` ${className}` : ''}`} {...props}>
      <div className="fb-shimmer__shine" />
    </div>
  );
}
