'use client';

import './PanelSkeleton.css';

import { useConfig } from '@payloadcms/ui';

import { Skeleton } from '../../../components/skeleton.js';
import { getPanelSettings, resolvePropertyPaths } from './config.js';

const MAX_ROWS = 6;
const VALUE_WIDTHS = [70, 45, 60, 40, 55, 65];
const DESCRIPTION_WIDTHS = [100, 90, 60];

/**
 * The panel body's shape while a record loads for the first time: the title, one row per
 * property (at most 6), a divider and three lines of description. The title shows the record's
 * name at once when the view knows it.
 */
export function PanelSkeleton({
  collectionSlug,
  title,
}: {
  collectionSlug: string;
  title?: string;
}) {
  const { getEntityConfig } = useConfig();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const settings = collectionConfig ? getPanelSettings(collectionConfig) : false;
  const rows = Math.min(
    MAX_ROWS,
    settings && collectionConfig ? resolvePropertyPaths(collectionConfig, settings).length : 3,
  );

  return (
    <div aria-hidden className="fb-record-panel-skeleton">
      {title ? (
        <p className="fb-record-panel-skeleton__title">{title}</p>
      ) : (
        <Skeleton className="fb-record-panel-skeleton__title-bar" />
      )}
      <div className="fb-record-panel-skeleton__rows">
        {Array.from({ length: rows }, (_, index) => (
          <div className="fb-record-panel-skeleton__row" key={index}>
            <Skeleton className="fb-record-panel-skeleton__label" />
            <Skeleton
              className="fb-record-panel-skeleton__value"
              style={{ width: `${VALUE_WIDTHS[index % VALUE_WIDTHS.length]}%` }}
            />
          </div>
        ))}
      </div>
      <hr className="fb-record-panel-skeleton__divider" />
      {DESCRIPTION_WIDTHS.map((width) => (
        <Skeleton
          className="fb-record-panel-skeleton__line"
          key={width}
          style={{ width: `${width}%` }}
        />
      ))}
    </div>
  );
}
