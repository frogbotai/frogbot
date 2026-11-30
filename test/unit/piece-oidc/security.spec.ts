import { describe, expect, it } from 'vitest';

import { createOidc } from '../../../packages/pieces/piece-oidc/src/index.js';
import { createOkta } from '../../../packages/pieces/piece-okta/src/index.js';

const oauth = { clientId: 'id', clientSecret: 'secret' };

describe('OpenID Connect issuer transport', () => {
  it('refuses a plain-http issuer that is not this machine', () => {
    expect(() => createOidc({ issuer: 'http://idp.example.com', oauth })).toThrow();
    expect(() => createOkta({ issuer: 'http://acme.okta.com', oauth })).toThrow();
  });

  it('still takes https and loopback http issuers', () => {
    expect(() => createOidc({ issuer: 'https://idp.example.com', oauth })).not.toThrow();
    expect(() => createOidc({ issuer: 'http://127.0.0.1:8080/sso', oauth })).not.toThrow();
  });
});
