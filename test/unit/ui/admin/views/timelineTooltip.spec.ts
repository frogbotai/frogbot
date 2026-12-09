import { describe, expect, it } from 'vitest';

import { getBarTooltip } from '../../../../../packages/ui/src/admin/views/Timeline/tooltip.js';

describe('timeline bar tooltip', () => {
  it('lists the title, then each field with a value as Label: value', () => {
    expect(
      getBarTooltip({
        fields: [
          { label: 'Status', options: { doing: 'In progress' }, path: 'status' },
          { date: true, label: 'Due', path: 'due' },
          { label: 'Owner', path: 'owner', titleField: 'name' },
          { label: 'Tags', path: 'tags' },
          { label: 'Urgent', path: 'urgent' },
          { label: 'Notes', path: 'notes' },
        ],
        formatDate: (value) => value.slice(0, 10),
        row: {
          due: '2026-09-08T16:00:00.000Z',
          notes: '',
          owner: { id: 'u1', name: 'Ada' },
          status: 'doing',
          tags: ['a', 'b'],
          urgent: false,
        },
        title: 'Plan the launch',
      }),
    ).toBe(
      'Plan the launch\nStatus: In progress\nDue: 2026-09-08\nOwner: Ada\nTags: a, b\nUrgent: No',
    );
  });
});
