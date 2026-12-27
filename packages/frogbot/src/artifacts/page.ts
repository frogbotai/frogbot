import { z } from 'zod';

import type { ArtifactKind } from './types.js';

export const PAGE_MAX_CHARACTERS = 200_000;

const instructions =
  'A self-contained HTML page shown in a sandbox, such as a calculator, a chart or a small interactive demo. Write one HTML document with inline `<style>` and `<script>`. It loads nothing from the network: no external scripts, stylesheets, fonts, images or `fetch`, and links do nothing; embed images as data URIs. Style it with the theme variables `var(--background)`, `var(--foreground)`, `var(--card)`, `var(--muted-foreground)`, `var(--primary)`, `var(--border)` and `var(--font-sans)` so it fits light and dark. Scripts run once you finish writing. When the person asks you to fix an error, read the page, then use `artifact_edit` or `artifact_write`.';

/** A self-contained HTML page, run in an opaque-origin sandbox whose CSP blocks `fetch` and every external resource, with FrogBot's theme tokens. */
export const pageArtifact: ArtifactKind<z.ZodString> = {
  slug: 'page',
  label: 'Page',
  icon: 'browser',
  component: '@frogbotai/ui/chat/artifacts#PageArtifact',
  content: z.string().max(PAGE_MAX_CHARACTERS).describe('One self-contained HTML document'),
  defaultContent: () =>
    '<!doctype html>\n<html lang="en">\n  <body>\n    <h1>Untitled page</h1>\n  </body>\n</html>\n',
  instructions,
};
