'use client';

import { ConfigProvider, useConfig } from '@payloadcms/ui';
import type { ClientCollectionConfig, ClientConfig, ClientField } from 'payload';
import { createContext, type ReactNode, use, useMemo } from 'react';

import { resolveFieldAtPath } from '../fieldPath.js';
import { getUseAsDone } from '../records/state.js';
import {
  getPanelSettings,
  inlineSidebarFields,
  omitPanelFields,
  resolveAutoRowPaths,
  resolvePropertyPaths,
  resolveTitlePath,
} from './config.js';

/** A field the panel renders as a label and value row. */
export type PanelRow = { field: ClientField; parentPath: string; path: string };

/** The other end of a calendar or timeline range, for a field that is one end of it. */
export type PanelRange = { other: string; role: 'end' | 'start' };

type PanelLayout = {
  autoRows: PanelRow[];
  collectionConfig: ClientCollectionConfig;
  properties: PanelRow[];
  ranges: Record<string, PanelRange>;
  titlePath?: string;
};

const PanelLayoutContext = createContext<PanelLayout | undefined>(undefined);

/** The panel's title field and property list, with the collection's own field configs. */
export function usePanelLayout(): PanelLayout | undefined {
  return use(PanelLayoutContext);
}

/**
 * Gives the panel's edit form a client config without the title, row, hidden and `useAsDone`
 * fields, and with sidebar fields moved into the main column, so Payload's form renders the long
 * fields in config order, before `afterFields`, and none twice. The title and the property rows
 * render theirs from the original configs, and the header's Mark complete edits the done field.
 */
export function PanelConfig({
  children,
  collectionSlug,
}: {
  children: ReactNode;
  collectionSlug: string;
}) {
  const { config, getEntityConfig } = useConfig();
  const collectionConfig = getEntityConfig({ collectionSlug });

  const { layout, panelConfig } = useMemo(() => {
    const settings = getPanelSettings(collectionConfig);
    const titlePath = resolveTitlePath(collectionConfig);
    const paths = settings ? resolvePropertyPaths(collectionConfig, settings) : [];
    const properties = paths.flatMap((path) => {
      const found = resolveFieldAtPath(collectionConfig.fields, path);

      return found && path !== titlePath
        ? [{ field: found.field, parentPath: found.parentPath, path }]
        : [];
    });

    const useAsDone = getUseAsDone(collectionConfig);
    const excluded = new Set([
      ...(settings ? settings.hidden : []),
      ...properties.map(({ path }) => path),
      ...(titlePath ? [titlePath] : []),
      ...(useAsDone ? [useAsDone] : []),
    ]);

    const autoRows = settings
      ? resolveAutoRowPaths(collectionConfig, excluded).flatMap((path) => {
          const found = resolveFieldAtPath(collectionConfig.fields, path);

          return found ? [{ field: found.field, parentPath: found.parentPath, path }] : [];
        })
      : [];

    const omitted = new Set([...excluded, ...autoRows.map(({ path }) => path)]);

    const next: ClientConfig = {
      ...config,
      collections: config.collections.map((collection) =>
        collection.slug === collectionSlug
          ? {
              ...collection,
              fields: inlineSidebarFields(omitPanelFields(collection.fields, omitted)),
            }
          : collection,
      ),
    };

    const views = (collectionConfig.admin?.custom?.frogbot as { views?: unknown[] } | undefined)
      ?.views as Array<{ end?: unknown; start?: unknown }> | undefined;

    const range = views?.find(
      (view) => typeof view.start === 'string' && typeof view.end === 'string',
    );

    const ranges: Record<string, PanelRange> =
      range && range.start !== range.end
        ? {
            [range.end as string]: { other: range.start as string, role: 'end' },
            [range.start as string]: { other: range.end as string, role: 'start' },
          }
        : {};

    return {
      layout: { autoRows, collectionConfig, properties, ranges, titlePath },
      panelConfig: next,
    };
  }, [collectionConfig, collectionSlug, config]);

  return (
    <PanelLayoutContext value={layout}>
      <ConfigProvider config={panelConfig}>{children}</ConfigProvider>
    </PanelLayoutContext>
  );
}
