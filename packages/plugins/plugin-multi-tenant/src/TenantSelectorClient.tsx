'use client';

import {
  ConfirmationModal,
  FieldLabel,
  ReactSelect,
  useModal,
  useTranslation,
} from '@frogbotai/ui/admin';
import { useTenantSelection } from '@payloadcms/plugin-multi-tenant/client';
import type { MultiTenantPluginConfig } from '@payloadcms/plugin-multi-tenant/types';
import { getTranslation } from '@payloadcms/translations';
import { useCallback, useState } from 'react';

import { TenantMenuPortal } from './TenantMenuPortal.js';

type Choice = { value: unknown };

const confirmSlug = 'confirm-leave-without-saving';
const inputId = 'input-setTenant';
const components = { MenuPortal: TenantMenuPortal };

const floatingMenu = {
  menu: <S extends object>(styles: S) => ({
    ...styles,
    bottom: undefined,
    position: 'static' as const,
    top: undefined,
  }),
  menuList: <S extends { maxHeight?: unknown }>(styles: S) => ({
    ...styles,
    maxHeight: `var(--rs-floating-menu-max-height, ${String(styles.maxHeight)}px)`,
  }),
};

type TenantSelectorClientProps = {
  label?: MultiTenantPluginConfig['tenantSelectorLabel'];
  viewType?: string;
};

/** Payload's tenant picker, with a menu that opens flush under its box at the window's edge. */
export function TenantSelectorClient({ label, viewType }: TenantSelectorClientProps) {
  const { entityType, hasAccessToAllTenants, modified, options, selectedTenantID, setTenant } =
    useTenantSelection();

  const { closeModal, openModal } = useModal();
  const { i18n, t } = useTranslation();
  const [pending, setPending] = useState<Choice>();

  const switchTenant = useCallback(
    (option?: Choice) => {
      const id = option?.value;

      setTenant({
        id: typeof id === 'string' || typeof id === 'number' ? id : undefined,
        refresh: true,
      });
    },
    [setTenant],
  );

  const onChange = useCallback(
    (selected: Choice | Choice[] | null) => {
      const option = Array.isArray(selected) ? selected[0] : (selected ?? undefined);

      if (option && String(option.value) === String(selectedTenantID)) return;

      if (entityType === 'global' && modified) {
        setPending(option);
        openModal(confirmSlug);
      } else {
        switchTenant(option);
      }
    },
    [entityType, modified, openModal, selectedTenantID, switchTenant],
  );

  if (options.length === 0 || (options.length === 1 && !hasAccessToAllTenants)) return null;

  const text = label
    ? getTranslation(label, i18n)
    : t('plugin-multi-tenant:nav-tenantSelector-label' as Parameters<typeof t>[0]);

  const readOnly =
    entityType !== 'global' && viewType !== undefined && ['document', 'version'].includes(viewType);

  const choices = options.map((option) => ({
    label: getTranslation(option.label, i18n),
    value: option.value,
  }));

  return (
    <div className="tenant-selector">
      <div
        className={['field-type', 'select', 'tenant-selector__select', readOnly && 'read-only']
          .filter(Boolean)
          .join(' ')}
        data-size="large"
        id="field-setTenant"
      >
        <FieldLabel htmlFor={inputId} label={text} path="setTenant" />
        <div className="field-type__wrap">
          <ReactSelect
            aria-label={text}
            components={components}
            disabled={readOnly}
            inputId={inputId}
            isClearable={viewType === 'dashboard' || viewType === 'list'}
            onChange={onChange}
            options={choices}
            styles={floatingMenu}
            value={choices.find((choice) => String(choice.value) === String(selectedTenantID))}
          />
        </div>
      </div>
      <ConfirmationModal
        body={t('general:changesNotSaved')}
        cancelLabel={t('general:stayOnThisPage')}
        confirmLabel={t('general:leaveAnyway')}
        heading={t('general:leaveWithoutSaving')}
        modalSlug={confirmSlug}
        onCancel={() => closeModal(confirmSlug)}
        onConfirm={() => switchTenant(pending)}
      />
    </div>
  );
}
