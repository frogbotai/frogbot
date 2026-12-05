import { describe, expect, it } from 'vitest';

import { adminDocumentPath } from '../../../packages/plugins/plugin-deep-research/src/client/adminPath.js';

describe('adminDocumentPath', () => {
  it('never starts with // when the admin is mounted at the root', () => {
    expect(adminDocumentPath('/', 'files', 1)).toBe('/collections/files/1');
  });

  it('joins a mounted admin route with one slash', () => {
    expect(adminDocumentPath('/admin', 'files', 1)).toBe('/admin/collections/files/1');
    expect(adminDocumentPath('/admin/', 'files', '6650f0')).toBe('/admin/collections/files/6650f0');
  });

  it('encodes the collection and id', () => {
    expect(adminDocumentPath('/admin', 'my files', 'a/b')).toBe(
      '/admin/collections/my%20files/a%2Fb',
    );
  });
});
