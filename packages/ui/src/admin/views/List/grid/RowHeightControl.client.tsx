'use client';

import { Button, ChevronIcon, Popup, PopupList } from '@payloadcms/ui';

import { ROW_HEIGHTS, type RowHeight, type RowHeightValue } from './grid.js';
import { useListGrid } from './ListGrid.client.js';

const labels: Record<RowHeight, string> = { compact: 'Compact', default: 'Default', tall: 'Tall' };

/**
 * The list toolbar's "Row height" menu, built like Payload's group-by control. A view that starts
 * at a pixel height offers it first as "Default (N px)". The button lights up while the choice
 * differs from the view's starting height.
 */
export function RowHeightControl() {
  const { phoneLayout, rowHeight, setPhoneLayout, setRowHeight, settings } = useListGrid();
  const { startHeight } = settings;
  const choices: Array<{ label: string; value: RowHeightValue }> = [
    ...(typeof startHeight === 'number'
      ? [{ label: `Default (${startHeight} px)`, value: startHeight }]
      : []),
    ...ROW_HEIGHTS.map((height) => ({ label: labels[height], value: height })),
  ];

  return (
    <Popup
      className="fb-row-height"
      horizontalAlign="right"
      id="row-height"
      popupType="menu"
      render={({ close }) => (
        <>
          <div className="fb-row-height__phone">
            <PopupList.GroupLabel label="On phones" />
            <PopupList.RadioGroup>
              {(['rows', 'table'] as const).map((layout) => (
                <PopupList.RadioGroupItem
                  active={layout === phoneLayout}
                  key={layout}
                  onClick={() => {
                    setPhoneLayout(layout);
                    close();
                  }}
                >
                  {layout === 'rows' ? 'Rows' : 'Table'}
                </PopupList.RadioGroupItem>
              ))}
            </PopupList.RadioGroup>
            <PopupList.Divider />
          </div>
          <PopupList.RadioGroup>
            {choices.map(({ label, value }) => (
              <PopupList.RadioGroupItem
                active={value === rowHeight}
                key={String(value)}
                onClick={() => {
                  setRowHeight(value);
                  close();
                }}
              >
                {label}
              </PopupList.RadioGroupItem>
            ))}
          </PopupList.RadioGroup>
        </>
      )}
      renderButton={({ active, onClick, onKeyDown, ...ariaProps }) => (
        <Button
          buttonStyle="secondary"
          extraButtonProps={{ onKeyDown }}
          icon={<ChevronIcon direction={active ? 'up' : 'down'} size={16} />}
          id="toggle-row-height"
          onClick={onClick}
          selected={active || rowHeight !== startHeight}
          size="medium"
          {...ariaProps}
        >
          Row height
        </Button>
      )}
      verticalAlign="bottom"
    />
  );
}
