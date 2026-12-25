import {
  type DefaultTreeAdapterMap,
  type DefaultTreeAdapterTypes,
  Parser,
  type Token,
  TokenizerMode,
} from 'parse5';

export type SlideElement = DefaultTreeAdapterTypes.Element;

type SlideNode = DefaultTreeAdapterTypes.ChildNode;

type SlideParent = DefaultTreeAdapterTypes.ParentNode;

const MAX_TAGS = 5_000;

const MAX_DEPTH = 100;

export const PARSE_LIMIT_REASON = `Slide has over ${MAX_TAGS} tags, or nests them over ${MAX_DEPTH} levels deep.`;

class OverLimit extends Error {}

class SlideParser extends Parser<DefaultTreeAdapterMap> {
  private tags = 0;

  override onItemPush(...item: Parameters<Parser<DefaultTreeAdapterMap>['onItemPush']>): void {
    super.onItemPush(...item);
    this.tags += 1;

    if (this.tags > MAX_TAGS || this.openElements.stackTop > MAX_DEPTH) throw new OverLimit();
  }

  override onStartTag(token: Token.TagToken): void {
    super.onStartTag(token);

    const { current } = this.openElements;

    if (!current || !('tagName' in current) || current.tagName !== 'x-embed') return;

    if (token.selfClosing) this.openElements.pop();
    else this.tokenizer.state = TokenizerMode.RAWTEXT;
  }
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
 * is a document of its own, so it is kept as text.
 */
export function parseSlide(html: string): SlideParent | undefined {
  const parser = SlideParser.getFragmentParser<DefaultTreeAdapterMap>(null, {
    sourceCodeLocationInfo: true,
  });

  try {
    parser.tokenizer.write(html, true);

    const slide = parser.getFragment();

    return isTooDeep(slide) ? undefined : slide;
  } catch (error) {
    if (error instanceof OverLimit) return undefined;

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
