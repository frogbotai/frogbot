import './TenantSelector.css';

import type { TenantSelector as PayloadTenantSelector } from '@payloadcms/plugin-multi-tenant/rsc';
import type { ComponentProps } from 'react';

import { TenantSelectorClient } from './TenantSelectorClient.js';

type TenantSelectorProps = ComponentProps<typeof PayloadTenantSelector>;

/** The tenant picker, in FrogBot's sidebar style. Its label shows only when the app sets one. */
export function TenantSelector({ label, viewType }: TenantSelectorProps) {
  return (
    <div
      className={label ? 'fb-tenant-selector' : 'fb-tenant-selector fb-tenant-selector--unlabeled'}
    >
      <TenantSelectorClient label={label} viewType={viewType} />
    </div>
  );
}
