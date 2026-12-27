# `@frogbotai/piece-figma`

Find a frame from a pasted Figma link, read its text, layout and styles, see a preview, and save its logos and photos as files in FrogBot. Read-only.

## Usage

```ts
import { createFigma } from '@frogbotai/piece-figma';

export const figma = createFigma({ auth: { accessToken: process.env.FIGMA_TOKEN! } });

export const figmaSignIn = createFigma({
  oauth: {
    clientId: process.env.FIGMA_CLIENT_ID!,
    clientSecret: process.env.FIGMA_CLIENT_SECRET!,
  },
});
```

A personal access token goes in `X-Figma-Token`; a sign-in's OAuth token goes in `Authorization: Bearer`. Sign-in uses PKCE and HTTP basic client authentication, and renews tokens at `https://api.figma.com/v1/oauth/refresh`.

## OAuth scopes

- Always requested: none.
- Defaults: `file_content:read`.
- Also available, for `customApiCall`: `file_metadata:read`, `file_versions:read`, `file_comments:read`, `file_comments:write`, `file_dev_resources:read`, `file_dev_resources:write`, `library_assets:read`, `library_content:read`, `team_library_content:read`, `projects:read`, `current_user:read`, `webhooks:read`, `webhooks:write`.

The sign-in reads no account profile, because that needs `current_user:read` on top of the one scope the actions use.

## Actions

Ported from Activepieces' Figma piece 0.7.6 (`d72cd7c73b2`). The native piece is built around reading one frame, so several upstream reads fold into `findFrame` and `inspectNode`, and everything that writes or needs another scope is left out.

| Upstream action slug      | Native action      | Notes                                                                                                             |
| ------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `get_file`                | `findFrame`        | A whole-file link lists pages and top-level frames at `depth=2`; the full tree is too large to return.            |
| `get_file_outline`        | `findFrame`        | The same outline, with frame sizes.                                                                               |
| `get_file_nodes`          | `inspectNode`      | Distilled design data to a depth, with child ids past it, instead of Figma's raw node JSON.                       |
| `export_node_images`      | `exportNodes`      | Saves files through the app's files collection. `renderPreview` renders one node at a size the model can see.     |
| —                         | `exportImageFills` | New: original image fills, which upstream doesn't read.                                                           |
| `get_file_metadata`       | Dropped            | Needs `file_metadata:read`. Use `customApiCall` with `GET /v1/files/:key/meta`.                                   |
| `list_file_versions`      | Dropped            | Needs `file_versions:read`. Use `customApiCall`; every read takes a `version`.                                    |
| `get_comments`            | Dropped            | Needs `file_comments:read`. Use `customApiCall`.                                                                  |
| `post_comment`            | Dropped            | Writes. The piece is read-only; use `customApiCall` with `file_comments:write`.                                   |
| `delete_comment`          | Dropped            | Writes, as `post_comment`.                                                                                        |
| `list_comment_reactions`  | Dropped            | Needs `file_comments:read`. Use `customApiCall`.                                                                  |
| `add_comment_reaction`    | Dropped            | Writes, as `post_comment`.                                                                                        |
| `remove_comment_reaction` | Dropped            | Writes, as `post_comment`.                                                                                        |
| `list_file_components`    | Dropped            | Needs `library_content:read`. `inspectNode` names each instance's component; use `customApiCall` for the library. |
| `list_file_styles`        | Dropped            | Needs `library_content:read`. Use `customApiCall`.                                                                |
| `get_current_user`        | Dropped            | Needs `current_user:read`. Use `customApiCall` with `GET /v1/me`.                                                 |
| `custom_api_call`         | `customApiCall`    | `https://api.figma.com` only; the token header and redirects are refused.                                         |

## Triggers

| Upstream trigger slug | Native trigger | Type    | Notes                                                                 |
| --------------------- | -------------- | ------- | --------------------------------------------------------------------- |
| `new_comment`         | Dropped        | webhook | Needs `webhooks:write` and a paid Figma plan; the piece is read-only. |
| `new_file_version`    | Dropped        | webhook | As `new_comment`.                                                     |
| `file_updated`        | Dropped        | webhook | As `new_comment`.                                                     |
| `library_published`   | Dropped        | webhook | As `new_comment`.                                                     |
| `file_deleted`        | Dropped        | webhook | As `new_comment`.                                                     |

Figma's hosted MCP server is out of scope: Figma admits only clients in its catalog, and FrogBot's MCP client has no OAuth.
