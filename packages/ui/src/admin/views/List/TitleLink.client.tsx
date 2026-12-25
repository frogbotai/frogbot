'use client';

import { Link } from '@payloadcms/ui';
import type { ReactNode } from 'react';

/**
 * The record link around a list title cell that Payload left unlinked because another column
 * comes first, so the title opens, middle-clicks and right-clicks like the first column's link.
 */
export function TitleLink({ children, href }: { children: ReactNode; href: string }) {
  return (
    <Link className="fb-title-link" href={href} prefetch={false}>
      {children}
    </Link>
  );
}
