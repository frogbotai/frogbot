'use client';

import { PopupList } from '@payloadcms/ui';

import { ROW_HEIGHTS, type RowHeight, type RowHeightValue } from './grid.js';
import { useListGrid } from './ListGrid.client.js';

const labels: Record<RowHeight, string> = { compact: 'Compact', default: 'Default', tall: 'Tall' };

/**
 * The list's row heights, for the toolbar's `Display` menu. A view that starts at a pixel height
 * offers it first as "Default (N px)". Below the phone breakpoint it also picks two-line rows or
 * the table for phones.
 */
export function RowHeightOptions() {
  const { phoneLayout, rowHeight, setPhoneLayout, setRowHeight, settings } = useListGrid();
  const { startHeight } = settings;
  const choices: Array<{ label: string; value: RowHeightValue }> = [
    ...(typeof startHeight === 'number'
      ? [{ label: `Default (${startHeight} px)`, value: startHeight }]
      : []),
    ...ROW_HEIGHTS.map((height) => ({ label: labels[height], value: height })),
  ];

  return (
    <>
      <PopupList.RadioGroup className="fb-row-height">
        {choices.map(({ label, value }) => (
          <PopupList.RadioGroupItem
            active={value === rowHeight}
            key={String(value)}
            onClick={() => setRowHeight(value)}
          >
            {label}
          </PopupList.RadioGroupItem>
        ))}
      </PopupList.RadioGroup>
      <div className="fb-row-height__phone">
        <PopupList.Divider />
        <PopupList.GroupLabel label="On phones" />
        <PopupList.RadioGroup>
          {(['rows', 'table'] as const).map((layout) => (
            <PopupList.RadioGroupItem
              active={layout === phoneLayout}
              key={layout}
              onClick={() => setPhoneLayout(layout)}
            >
              {layout === 'rows' ? 'Rows' : 'Table'}
            </PopupList.RadioGroupItem>
          ))}
        </PopupList.RadioGroup>
      </div>
    </>
  );
}
