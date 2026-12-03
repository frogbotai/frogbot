import { describe, expect, it } from 'vitest';

import { recordFromAdminHref } from '../../../../../packages/ui/src/admin/views/Chat/panelContext.client.js';

const read = (href: string) =>
  recordFromAdminHref({ href, known: (slug) => slug === 'posts', prefix: '/admin/collections/' });

describe('recordFromAdminHref', () => {
  it('reads a record from its edit page link', () => {
    expect(read('/admin/collections/posts/3')).toEqual({ collection: 'posts', id: '3' });
    expect(read('/admin/collections/posts/create')).toBeUndefined();
    expect(read('/admin/collections/pages/3')).toBeUndefined();
    expect(read('https://example.com/admin/collections/posts/3')).toBeUndefined();
  });

  it('reads a malformed or half-streamed link as no record instead of throwing', () => {
    expect(read('/admin/collections/posts/%E0%A4')).toBeUndefined();
    expect(read('http://[oops')).toBeUndefined();
    expect(read('http://[::1')).toBeUndefined();
  });
});
