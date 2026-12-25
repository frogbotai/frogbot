import { defaultTreeAdapter, type DefaultTreeAdapterTypes, parseFragment } from 'parse5';

export type SlideElement = DefaultTreeAdapterTypes.Element;

type SlideNode = DefaultTreeAdapterTypes.ChildNode;

type SlideParent = DefaultTreeAdapterTypes.ParentNode;

const MAX_TAGS = 5_000;

const MAX_DEPTH = 100;

export const PARSE_LIMIT_REASON = `Slide has over ${MAX_TAGS} tags, or nests them over ${MAX_DEPTH} levels deep.`;

const COMMENT_OR_EMBED =
  /<!--[\s\S]*?(?:-->|$)|(<x-embed\b(?:"[^"]*"|'[^']*'|[^>])*(?:>|$))([\s\S]*?)(?=<\/x-embed\s*>|$)/gi;

class TooManyTags extends Error {}

function createTreeAdapter(): typeof defaultTreeAdapter {
  let tags = 0;

  return {
    ...defaultTreeAdapter,
    createElement(...args) {
      tags += 1;

      if (tags > MAX_TAGS) throw new TooManyTags();

      return defaultTreeAdapter.createElement(...args);
    },
  };
}

function isTooDeep(slide: SlideParent): boolean {
  let level: SlideNode[] = slide.childNodes;

  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MAX_DEPTH) return true;

    level = level.flatMap((node) => ('childNodes' in node ? node.childNodes : []));
  }

  return false;
}

/**
 * Parses a slide, or returns `undefined` when it is past a parsing limit. What an `<x-embed>` holds
 * is a document of its own, so spaces take its place and source positions stay right.
 */
export function parseSlide(html: string): SlideParent | undefined {
  const source = html.replace(COMMENT_OR_EMBED, (match, embed?: string, content = '') =>
    embed ? embed + ' '.repeat(content.length) : match,
  );

  try {
    const slide = parseFragment(source, {
      sourceCodeLocationInfo: true,
      treeAdapter: createTreeAdapter(),
    });

    return isTooDeep(slide) ? undefined : slide;
  } catch (error) {
    if (error instanceof TooManyTags) return undefined;

    throw error;
  }
}

/** Lists the elements with one of the given tags, leaving out what is inside speaker notes. */
export function findElements(parent: SlideParent, tags: string[]): SlideElement[] {
  return parent.childNodes.flatMap((node) => {
    if (!('tagName' in node)) return [];
    if (tags.includes(node.tagName)) return [node];

    return node.tagName === 'aside' ? [] : findElements(node, tags);
  });
}

export function readText(node: SlideNode, separator = ''): string {
  if ('value' in node) return node.value;

  return 'childNodes' in node
    ? node.childNodes.map((child) => readText(child, separator)).join(separator)
    : '';
}
