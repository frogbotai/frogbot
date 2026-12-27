import type { AnyArtifactKind } from 'frogbot';

import type { DriveRuntime } from './runtime.js';
import { slideBackground } from './slideBackground.js';
import type { DriveArtifactKindInfo, DriveArtifactPreview } from './types.js';

/** Returns starter content for creating a standalone artifact of `kind` in Drive, or `undefined`. */
export function starterContentForKind(kind: AnyArtifactKind): unknown {
  if (kind.defaultContent) return kind.defaultContent();

  return kind.content.safeParse('').success ? '' : undefined;
}

/** Summarizes registered artifact kinds for `GET /api/drive/config`. */
export function describeArtifactKinds(runtime: DriveRuntime): DriveArtifactKindInfo[] {
  return runtime.artifactKinds.map((kind) => ({
    slug: kind.slug,
    label: kind.label,
    ...(kind.icon ? { icon: kind.icon } : {}),
    canCreate: Boolean(kind.defaultContent) || kind.content.safeParse('').success,
  }));
}

function stripTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagText(html: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(html);

  if (!match?.[1]) return undefined;

  const text = stripTags(match[1]);

  return text || undefined;
}

/** Extracts lightweight visual preview metadata for a Drive grid card from an artifact's content. */
export function extractArtifactPreview(
  kind: string,
  content: unknown,
): DriveArtifactPreview | null {
  if (kind === 'slides' && typeof content === 'object' && content !== null) {
    const { slides, cover, css } = content as { slides?: unknown; cover?: unknown; css?: unknown };

    if (Array.isArray(slides)) {
      const chosen =
        typeof cover === 'string' && cover
          ? slides.find((slide) => slide?.id === cover)
          : undefined;

      const slide = (chosen ?? slides[0]) as { html?: unknown; title?: unknown } | undefined;
      const html =
        typeof slide?.html === 'string'
          ? slide.html.replace(/<aside\b[\s\S]*?(?:<\/aside\s*>|$)/gi, '')
          : '';

      const headline =
        (typeof slide?.title === 'string' && slide.title.trim()) ||
        (html
          ? (extractTagText(html, 'h1') ?? extractTagText(html, 'h2') ?? extractTagText(html, 'h3'))
          : undefined);

      const background = slideBackground(html, typeof css === 'string' ? css : '');

      return {
        kind: 'slides',
        slideCount: slides.length,
        ...(headline ? { headline: headline.slice(0, 120) } : {}),
        ...(background ? { background } : {}),
      };
    }
  }

  if (kind === 'document' && typeof content === 'string') {
    const snippet = content
      .replace(/^#+\s*/gm, '')
      .replace(/[*_`~[\]()>#-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);

    return { kind: 'document', ...(snippet ? { snippet } : {}) };
  }

  if (kind === 'page' && typeof content === 'string') {
    const title =
      extractTagText(content, 'title') ??
      extractTagText(content, 'h1') ??
      extractTagText(content, 'h2');

    return { kind: 'page', ...(title ? { title: title.slice(0, 120) } : {}) };
  }

  return { kind: 'generic' };
}
