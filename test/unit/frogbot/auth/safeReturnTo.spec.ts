import { safeReturnTo } from 'frogbot';
import { describe, expect, it } from 'vitest';

const origin = 'https://app.example.com';

describe('safeReturnTo', () => {
  it.each([
    ['/orders?page=2#top', '/orders?page=2#top'],
    ['https://app.example.com/orders?page=2', '/orders?page=2'],
  ])('keeps %j as a path', (value, path) => {
    expect(safeReturnTo(value, origin)).toBe(path);
    expect(safeReturnTo(value, `${origin}/`)).toBe(path);
  });

  it.each([
    'https://evil.example.com/orders',
    '//evil.example.com',
    '/\\evil.example.com',
    '/%2e%2e//evil.example.com',
    'https://user:pass@app.example.com/orders',
    'javascript:alert(1)',
    '/orders\n',
    '//',
    'http://',
    '',
  ])('refuses %j', (value) => {
    expect(safeReturnTo(value, origin)).toBeNull();
  });

  it('refuses every link when the site address is not a URL', () => {
    expect(safeReturnTo('/orders', 'app.example.com')).toBeNull();
  });
});
