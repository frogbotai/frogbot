import { isURLSafeSlug } from '../utilities/isURLSafeSlug.js';
import { validateOAuthRecipe } from './oauth.js';
import { validateProvider } from './provider.js';
import type { PieceDefinition } from './types.js';

const reserved = new Set([
  'admin',
  'auth',
  'channel',
  'client',
  'email',
  'label',
  'oauth',
  'piece',
  'provider',
  'slug',
  'triggers',
  'webhook',
]);

const methodSlug = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Throws when a piece definition can't be built: a bad or repeated slug, or a part missing its other half. */
export function validateDefinition(definition: PieceDefinition): void {
  const { slug: piece, actions, triggers = [] } = definition;

  if (!isURLSafeSlug(piece)) {
    throw new Error(`[frogbot] Piece slug '${piece}' is not URL-safe.`);
  }

  const actionSlugs = actions.map(({ slug }) => slug);

  checkSlugs({ piece, kind: 'action', slugs: actionSlugs, taken: reserved });

  checkSlugs({
    piece,
    kind: 'trigger',
    slugs: triggers.map(({ slug }) => slug),
    taken: new Set([...reserved, ...actionSlugs]),
  });

  for (const trigger of triggers) {
    if (trigger.type === 'app' && !trigger.event) {
      throw new Error(
        `[frogbot] Piece '${piece}' app trigger '${trigger.slug}' requires an event.`,
      );
    }

    if (trigger.type === 'webhook' && (!trigger.onEnable || !trigger.onDisable)) {
      throw new Error(
        `[frogbot] Piece '${piece}' webhook trigger '${trigger.slug}' requires onEnable and onDisable.`,
      );
    }
  }

  if (definition.auth && !definition.client) {
    throw new Error(`[frogbot] Piece '${piece}' declares auth but no client.`);
  }

  validateOAuthRecipe(definition);
  validateProvider(definition);
}

function checkSlugs({
  piece,
  kind,
  slugs,
  taken,
}: {
  piece: string;
  kind: 'action' | 'trigger';
  slugs: string[];
  taken: ReadonlySet<string>;
}): void {
  const seen = new Set<string>();

  for (const slug of slugs) {
    if (!methodSlug.test(slug)) {
      throw new Error(
        `[frogbot] Piece '${piece}' ${kind} slug '${slug}' is not a valid method name.`,
      );
    }

    if (taken.has(slug)) {
      throw new Error(`[frogbot] Piece '${piece}' ${kind} slug '${slug}' is reserved.`);
    }

    if (seen.has(slug)) {
      throw new Error(`[frogbot] Piece '${piece}' declares duplicate ${kind} '${slug}'.`);
    }

    seen.add(slug);
  }
}
