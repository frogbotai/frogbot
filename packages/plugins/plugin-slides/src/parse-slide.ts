import {
  type DefaultTreeAdapterMap,
  type DefaultTreeAdapterTypes,
  Parser,
  type Token,
  Tokenizer,
  TokenizerMode,
} from 'parse5';

import { SLIDE_LIMITS } from './limits.js';

export type SlideElement = DefaultTreeAdapterTypes.Element;

type SlideNode = DefaultTreeAdapterTypes.ChildNode;

type SlideParent = DefaultTreeAdapterTypes.ParentNode;

const { maxAttributesPerTag, maxTagNesting, maxTagsPerSlide } = SLIDE_LIMITS;

export const PARSE_LIMIT_REASON = `Slide has over ${maxTagsPerSlide} tags, nests them over ${maxTagNesting} levels deep, or has a tag with over ${maxAttributesPerTag} attributes.`;

class OverLimit extends Error {}

class SlideTokenizer extends Tokenizer {
  protected override _leaveAttrName(): void {
    super._leaveAttrName();

    const token = this.currentToken;

    if (token && 'attrs' in token && token.attrs.length > maxAttributesPerTag) {
      throw new OverLimit();
    }
  }
}

class SlideParser extends Parser<DefaultTreeAdapterMap> {
  override tokenizer = new SlideTokenizer(this.options, this);

  private elements = 0;

  private tags = 0;

  private countTag(): void {
    this.tags += 1;

    if (this.tags > maxTagsPerSlide) throw new OverLimit();
  }

  override onItemPush(...item: Parameters<Parser<DefaultTreeAdapterMap>['onItemPush']>): void {
    super.onItemPush(...item);
    this.elements += 1;

    if (this.elements > maxTagsPerSlide || this.openElements.stackTop > maxTagNesting) {
      throw new OverLimit();
    }
  }

  override onComment(token: Token.CommentToken): void {
    this.countTag();
    super.onComment(token);
  }

  override onStartTag(token: Token.TagToken): void {
    this.countTag();
    super.onStartTag(token);

    const { current } = this.openElements;

    if (!current || !('tagName' in current) || current.tagName !== 'x-embed') return;

    if (token.selfClosing) this.openElements.pop();
    else this.tokenizer.state = TokenizerMode.RAWTEXT;
  }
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

    return parser.getFragment();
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
