import type { AnyTool } from '../tools/types.js';
import { isRecord } from '../utilities/isRecord.js';
import { isURLSafeSlug } from '../utilities/isURLSafeSlug.js';
import { ARTIFACT_TOOL_SLUGS, artifactTools } from './tools.js';
import type { AnyArtifactKind } from './types.js';

function checkKind(kind: unknown, owner: string): asserts kind is AnyArtifactKind {
  if (!isRecord(kind) || typeof kind.slug !== 'string' || !kind.slug.trim()) {
    throw new Error(`[frogbot] Every artifact kind in ${owner} needs a \`slug\`.`);
  }

  const name = `Artifact kind '${kind.slug}' in ${owner}`;

  if (!isURLSafeSlug(kind.slug)) {
    throw new Error(`[frogbot] ${name} has a slug that isn't URL-safe.`);
  }

  if (typeof kind.label !== 'string' || !kind.label.trim()) {
    throw new Error(`[frogbot] ${name} needs a \`label\`.`);
  }

  if (typeof kind.component !== 'string' && !isRecord(kind.component)) {
    throw new Error(`[frogbot] ${name} needs a \`component\` path.`);
  }

  if (!isRecord(kind.content) || typeof kind.content.safeParse !== 'function') {
    throw new Error(`[frogbot] ${name} needs \`content\` as a zod schema.`);
  }

  if (
    typeof kind.instructions !== 'function' &&
    (typeof kind.instructions !== 'string' || !kind.instructions.trim())
  ) {
    throw new Error(`[frogbot] ${name} needs \`instructions\`.`);
  }
}

/** Checks an agent's `artifacts` and returns its tools with the artifact tools and the kinds' own tools appended. */
export function withArtifactTools({
  artifacts,
  slug,
  tools,
}: {
  artifacts: unknown;
  slug: string;
  tools: AnyTool[] | undefined;
}): AnyTool[] | undefined {
  if (artifacts === undefined) return tools;

  const owner = `agent '${slug}'`;

  if (!Array.isArray(artifacts)) {
    throw new Error(`[frogbot] Agent '${slug}' artifacts must be an array.`);
  }

  if (artifacts.length === 0) return tools;

  const seen = new Set<string>();

  for (const kind of artifacts) {
    checkKind(kind, owner);

    if (seen.has(kind.slug)) {
      throw new Error(`[frogbot] Duplicate artifact kind '${kind.slug}' in ${owner}.`);
    }

    seen.add(kind.slug);
  }

  for (const tool of tools ?? []) {
    if ((ARTIFACT_TOOL_SLUGS as readonly string[]).includes(tool.slug)) {
      throw new Error(`[frogbot] Tool slug '${tool.slug}' is reserved for artifacts.`);
    }
  }

  const kinds = artifacts as AnyArtifactKind[];
  const kindTools = kinds.flatMap((kind) => kind.tools ?? []);

  return [...(tools ?? []), ...artifactTools(kinds), ...kindTools];
}

function isKindLike(kind: unknown): kind is AnyArtifactKind {
  return isRecord(kind) && typeof kind.slug === 'string';
}

/** Every artifact kind the app's agents use, once each. Two different kinds can't share a slug. */
export function collectArtifactKinds(
  agents: readonly { slug: string; artifacts?: readonly AnyArtifactKind[] }[] | undefined,
): AnyArtifactKind[] {
  const kinds = new Map<string, AnyArtifactKind>();

  for (const agent of agents ?? []) {
    const listed: unknown[] = Array.isArray(agent.artifacts) ? agent.artifacts : [];

    for (const kind of listed.filter(isKindLike)) {
      const existing = kinds.get(kind.slug);

      if (
        existing &&
        existing !== kind &&
        JSON.stringify(existing.component) !== JSON.stringify(kind.component)
      ) {
        throw new Error(
          `[frogbot] Two artifact kinds use the slug '${kind.slug}'. Give one another slug, or share one kind object.`,
        );
      }

      if (!existing) kinds.set(kind.slug, kind);
    }
  }

  return [...kinds.values()];
}
