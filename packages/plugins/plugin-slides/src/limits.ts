export const SLIDE_LIMITS = {
  maxSlides: 500,
  maxFaces: 32,
  maxNotesLength: 4_000,
  maxSlideHtmlLength: 200_000,
  maxDeckCssLength: 100_000,
  maxElementsPerSlide: 200,
  maxDivNesting: 15,
  maxPinnedPerHost: 24,
  maxTableRows: 100,
  maxTableCols: 64,
  maxSvgBytes: 52_000,
  maxEmbedBytes: 16_000,
  maxEmbedsPerSlide: 8,
  maxTextChars: 20_000,
  maxDistinctColors: 512,
  /** Tags and comments the parser reads in one slide, drawings and unsupported tags included. */
  maxTagsPerSlide: 5_000,
  /** Levels any tag may be nested. */
  maxTagNesting: 100,
  maxAttributesPerTag: 200,
  /** Levels a deck CSS rule may be nested. */
  maxCssNesting: 10,
  /** Mistakes a deck CSS rule or an inline style may have before it is left out. */
  maxCssMistakesPerRule: 1_000,
} as const;
