import { describe, expect, it } from 'vitest';

import { deleteAccess } from '../../../../../packages/ui/src/admin/views/deleteAccess.js';

describe('deleteAccess', () => {
  it('keeps a denied trash permission denied when permanent delete is granted', () => {
    expect(
      deleteAccess({ hasDeletePermission: true, hasTrashPermission: undefined, trash: true }),
    ).toEqual({ hasDeletePermission: true, hasTrashPermission: false, mode: 'permanent' });
  });

  it('trashes by default when trash is granted', () => {
    expect(
      deleteAccess({ hasDeletePermission: true, hasTrashPermission: true, trash: true }),
    ).toEqual({ hasDeletePermission: true, hasTrashPermission: true, mode: 'trash' });
  });

  it('trashes when trash is the only permission', () => {
    expect(
      deleteAccess({ hasDeletePermission: undefined, hasTrashPermission: true, trash: true }),
    ).toEqual({ hasDeletePermission: false, hasTrashPermission: true, mode: 'trash' });
  });

  it('offers nothing when both are denied', () => {
    expect(
      deleteAccess({ hasDeletePermission: undefined, hasTrashPermission: undefined, trash: true }),
    ).toEqual({ hasDeletePermission: false, hasTrashPermission: false, mode: undefined });
  });

  it('never trashes a collection without trash', () => {
    expect(
      deleteAccess({ hasDeletePermission: true, hasTrashPermission: true, trash: false }),
    ).toEqual({ hasDeletePermission: true, hasTrashPermission: false, mode: 'permanent' });
  });
});
