import { fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  adjacentRecord,
  viewRecordIds,
} from '../../../../../packages/ui/src/admin/views/panel/recordSteps.js';
import { useRecordStepKeys } from '../../../../../packages/ui/src/admin/views/panel/useRecordStepKeys.js';

function Steps({ open, openId }: { open: () => void; openId: string }) {
  const viewRef = useRef<HTMLDivElement>(null);

  useRecordStepKeys({
    asideRef: { current: null },
    isLayerOpenRef: { current: () => false },
    open: true,
    openRecord: { current: { open, openId } },
    viewRef,
  });

  return (
    <div ref={viewRef}>
      <div data-rows-pending="" id="first" />
      <div data-rows-pending="" id="before" />
      <div data-record-id="a" />
      <div data-record-id="b" />
      <div data-rows-pending="" id="after" />
      <div data-rows-pending="" id="last" />
      <div data-record-id="c" />
    </div>
  );
}

describe('viewRecordIds', () => {
  it('follows data-record-order over DOM order, and counts a multi-day record once', () => {
    const { container } = render(
      <div>
        <div data-record-id="all-day" data-record-order="2" />
        <div data-record-id="monday-3pm" data-record-order="1" />
        <div data-record-id="monday-9am" data-record-order="0" />
        <div data-record-id="all-day" data-record-order="2" />
      </div>,
    );

    expect(viewRecordIds(container)).toEqual(['monday-9am', 'monday-3pm', 'all-day']);
  });

  it('keeps DOM order without data-record-order', () => {
    const { container } = render(
      <div>
        <div data-record-id="b" />
        <div data-record-id="a" />
      </div>,
    );

    expect(viewRecordIds(container)).toEqual(['b', 'a']);
  });

  it('stops a step at a group whose rows are still to load, instead of skipping it', () => {
    const { container } = render(
      <div>
        <div data-record-id="a" />
        <div data-rows-pending="" />
        <div data-rows-pending="" />
        <div data-record-id="b" />
      </div>,
    );

    const ids = viewRecordIds(container);

    expect(ids).toEqual(['a', '', '', 'b']);
    expect(adjacentRecord(ids, 'a', 1)).toBe('');
    expect(adjacentRecord(ids, 'b', -1)).toBe('');
  });
});

describe('a step onto rows still to load', () => {
  it.each([
    ['j', 'b', 'after'],
    ['k', 'a', 'before'],
  ])('brings their group into view on `%s`, so they load', (key, openId, group) => {
    const open = vi.fn();
    const { container } = render(<Steps open={open} openId={openId} />);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue();

    fireEvent.keyDown(document.body, { key });

    expect(scroll.mock.contexts).toEqual([container.querySelector(`#${group}`)]);
    expect(open).not.toHaveBeenCalled();

    scroll.mockRestore();
  });
});
