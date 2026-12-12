import { describe, expect, it } from 'vitest';

import { fromThisComputer } from '../../../../packages/frogbot/src/auth/localSignIn.js';

const next = (host: string, address = '127.0.0.1') => ({
  host,
  'x-forwarded-host': host,
  'x-forwarded-for': address,
  'x-forwarded-port': '3000',
  'x-forwarded-proto': 'http',
});

describe('fromThisComputer', () => {
  it.each([
    ['localhost:3000', '127.0.0.1'],
    ['127.0.0.1:4812', '127.0.0.1'],
    ['[::1]:3000', '::1'],
    ['app.localhost:3000', '::ffff:127.0.0.1'],
  ])('allows %s from %s with the forwarded headers Next adds itself', (host, address) => {
    expect(fromThisComputer(new Headers(next(host, address)))).toBe(true);
  });

  it('allows a request with no forwarded headers', () => {
    expect(fromThisComputer(new Headers({ host: 'localhost:3000' }))).toBe(true);
  });

  it('refuses a client on another machine, as `next dev` on every interface sees it', () => {
    expect(fromThisComputer(new Headers(next('192.168.1.20:3000', '192.168.1.31')))).toBe(false);
  });

  it('refuses a tunnel that keeps the public host', () => {
    expect(fromThisComputer(new Headers(next('demo.trycloudflare.com', '127.0.0.1')))).toBe(false);
  });

  it('refuses a proxy that rewrites the host to localhost but forwards the client', () => {
    const headers = new Headers(next('localhost:3000', '203.0.113.9'));

    expect(fromThisComputer(headers)).toBe(false);
  });

  it('refuses a proxy chain in X-Forwarded-For', () => {
    expect(fromThisComputer(new Headers(next('localhost:3000', '203.0.113.9, 127.0.0.1')))).toBe(
      false,
    );
  });

  it('refuses an X-Forwarded-Host that differs from the host', () => {
    const headers = new Headers({ ...next('localhost:3000'), 'x-forwarded-host': 'example.com' });

    expect(fromThisComputer(headers)).toBe(false);
  });

  it('refuses any Forwarded header', () => {
    const headers = new Headers({ ...next('localhost:3000'), forwarded: 'for=127.0.0.1' });

    expect(fromThisComputer(headers)).toBe(false);
  });

  it('refuses a page on another name that resolves to this computer', () => {
    expect(fromThisComputer(new Headers(next('rebind.example.com:3000')))).toBe(false);
    expect(fromThisComputer(new Headers(next('localhost.example.com:3000')))).toBe(false);
  });
});
