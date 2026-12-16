import './TenantSelector.css';

import { TenantSelector as PayloadTenantSelector } from '@payloadcms/plugin-multi-tenant/rsc';
import type { ComponentProps } from 'react';

type TenantSelectorProps = ComponentProps<typeof PayloadTenantSelector>;

/** The tenant picker, in FrogBot's sidebar style. Its label shows only when the app sets one. */
export function TenantSelector(props: TenantSelectorProps) {
  return (
    <div
      className={
        props.label ? 'fb-tenant-selector' : 'fb-tenant-selector fb-tenant-selector--unlabeled'
      }
    >
      <PayloadTenantSelector {...props} />
    </div>
  );
}
