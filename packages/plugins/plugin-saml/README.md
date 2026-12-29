# @frogbotai/plugin-saml

SAML 2.0 single sign-on for FrogBot auth collections. The login page shows "Continue with Okta", people are matched by email (and optionally a pinned IdP subject), and sign-up rules, `beforeSignIn` hooks such as two-factor, and the session work as they do for OAuth sign-in.

Full guide: [SAML single sign-on](https://docs.frogbot.ai/plugins/saml).

## Setup

```bash
pnpm add @frogbotai/plugin-saml
```

```ts
import { samlPlugin } from '@frogbotai/plugin-saml';
import { buildConfig } from 'frogbot';

export default buildConfig({
  serverURL: 'https://app.example.com',
  collections: [{ slug: 'users', auth: true, fields: [] }],
  plugins: [
    samlPlugin({
      collection: 'users',
      slug: 'okta',
      label: 'Okta',
      idp: {
        entityId: process.env.SAML_IDP_ENTITY_ID!,
        ssoUrl: process.env.SAML_IDP_SSO_URL!,
        certificates: [process.env.SAML_IDP_CERT!],
      },
      email: { from: 'nameID' },
    }),
  ],
});
```

Give the IdP the entity ID and ACS URL from `GET /api/users/saml/okta/metadata`. The assertion must be signed with SHA-256 and not encrypted.

## Endpoints

| Endpoint                                     | Does                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /api/<collection>/saml/<slug>`          | Starts sign-in and redirects to the IdP. Optional `returnTo` path.                         |
| `POST /api/<collection>/saml/<slug>/acs`     | Checks the IdP's signed response and answers `303` to the finish link. Creates no session. |
| `GET /api/<collection>/saml/<slug>/finish`   | Checks this browser's flow cookie, then signs the person in.                               |
| `GET /api/<collection>/saml/<slug>/metadata` | SP metadata XML for the IdP.                                                               |
