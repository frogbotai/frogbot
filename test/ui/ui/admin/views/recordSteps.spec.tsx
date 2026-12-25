import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  adjacentRecord,
  viewRecordIds,
} from '../../../../../packages/ui/src/admin/views/panel/recordSteps.js';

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
