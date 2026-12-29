# `@frogbotai/piece-microsoft`

Shared Microsoft sign-in setup and Graph client for FrogBot's Microsoft pieces: clouds, tenant settings, identity scopes, the `/me` account lookup and Graph requests.

## Usage

Product pieces spread the recipe into their own `oauth`, as the Google pieces spread `googleOAuth`:

```ts
import { microsoftEnvironment, microsoftOAuth, microsoftScopes } from '@frogbotai/piece-microsoft';

const settings = microsoftEnvironment.parse({
  cloud: 'usGovernment',
  tenantId: 'contoso.onmicrosoft.com',
});
const recipe = microsoftOAuth(settings);

const oauth = {
  ...recipe,
  scopes: {
    catalog: { ...microsoftScopes, 'Mail.Send': 'Mail.Send' },
    defaults: ['Mail.Send'],
    required: recipe.scopes.required,
  },
};
```

- `microsoftClouds` holds the sign-in host and Graph URL for `commercial` and `usGovernment`.
- `microsoftEnvironment` parses `{ cloud, tenantId }`, defaulting to `commercial` and `common`.
- `microsoftOAuth(environment)` returns the authorize and token URLs for that cloud and tenant, always requests `offline_access` and `User.Read`, asks the user to pick an account, and looks the account up at `<graph>/v1.0/me` (mail, else user principal name).
- `microsoftCloud(loginHost)` finds the cloud for a stored credential.

## Graph client

`createGraphClient({ graphUrl, accessToken })` returns `{ baseUrl, raw, request, page, list, authorize }` for one cloud:

```ts
import { createGraphClient, microsoftCloud } from '@frogbotai/piece-microsoft';

const { graphUrl } = microsoftCloud(credential.cloud);
const graph = createGraphClient({ graphUrl, accessToken: () => credential.accessToken });

const messages = await graph.list('/me/messages', message, { query: { $top: 50 }, signal });
```

- Paths are relative to `/v1.0`. Full URLs, such as a next link, are refused outside the configured cloud.
- A 429, or a 503 with `Retry-After`, waits and retries up to 3 times. Other failures throw `MicrosoftGraphError` with `status` and Graph's `code`.
- `page` returns `{ value, nextLink, deltaLink }`, each link `null` when Graph sends none; `list` follows every page.

The package has no actions and no `create…` factory; `@frogbotai/piece-microsoft-teams` and `@frogbotai/piece-microsoft-outlook` use it.
