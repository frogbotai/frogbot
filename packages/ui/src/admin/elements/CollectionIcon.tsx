import type { ReactNode } from 'react';

import { iconRegistry, isIconName } from '../../icons/registry.js';

/** Props of a collection's built-in icon: its `admin.icon` name and the size to draw it at. */
export type CollectionIconProps = {
  icon: string;
  size?: number;
};

export function CollectionIcon({ icon, size }: CollectionIconProps): ReactNode {
  if (!isIconName(icon)) return null;

  const Icon = iconRegistry[icon];

  return <Icon size={size} />;
}
