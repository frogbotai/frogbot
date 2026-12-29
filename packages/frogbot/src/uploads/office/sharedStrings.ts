import { ATTRIBUTE, isBlank, PROLOG, REFERENCE, scanXml, SPACE } from './xmlScan.js';

export type SharedStrings = {
  xml: string;
  count: number;
  blank: Set<number>;
};

const MAX_BLANK_STRINGS = 10_000;

const OPENING = new RegExp(`${PROLOG}<((?:\\w+:)?)sst(?:${SPACE}+[\\w.:-]+="[^"<>]*")*${SPACE}*>`);

const FONT_TAG =
  '(?:b|charset|color|condense|extend|family|i|outline|rFont|scheme|shadow|strike|sz|u|vertAlign)';

function stringPattern(prefix: string): RegExp {
  const open = `<${prefix}`;
  const close = `</${prefix}`;

  const text = `(?:${open}t/>|${open}t(?: xml:space="preserve")?>[^<]*${close}t>)`;
  const style = `(?:${open}rPr>(?:${open}${FONT_TAG}${ATTRIBUTE}* ?/>)*${close}rPr>)?`;
  const run = `${open}r>${style}${text}${close}r>`;
  const phonetic = `${open}rPh${ATTRIBUTE}*>${text}${close}rPh>|${open}phoneticPr${ATTRIBUTE}* ?/>`;
  const body = `((?:${text}|(?:${run})+)(?:${phonetic})*)`;

  return new RegExp(`\\s*<${prefix}si(?:/>|>${body}${close}si>)`, 'y');
}

function isBlankString({ body, prefix }: { body: string; prefix: string }): boolean | undefined {
  const [spoken] = body.split(`<${prefix}rPh`, 1);
  const texts = spoken.matchAll(/>([^<]+)</g);

  return isBlank(Array.from(texts, ([, text]) => text).join(''));
}

/**
 * Reads a workbook's shared strings and keeps the first `keep` of them, or returns undefined when
 * the XML has a shape that Excel files don't have.
 */
export async function readSharedStrings({
  chunks,
  keep,
}: {
  chunks: AsyncIterable<Uint8Array>;
  keep: number;
}): Promise<SharedStrings | undefined> {
  const kept: string[] = [];
  const blank = new Set<number>();

  let prefix = '';
  let pattern: RegExp | undefined;
  let count = 0;

  const rest = await scanXml({
    chunks,
    read: (text) => {
      let start = 0;

      if (!pattern) {
        const opening = OPENING.exec(text);

        if (!opening) return 0;

        start = opening.index + opening[0].length;

        kept.push(text.slice(0, start));
        prefix = opening[1];
        pattern = stringPattern(prefix);
      }

      let end = start;
      let keptEnd = start;

      pattern.lastIndex = start;

      for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        const [, body = ''] = match;

        if (REFERENCE.test(body)) return undefined;

        const empty = isBlankString({ body, prefix });

        if (empty === undefined || blank.size > MAX_BLANK_STRINGS) return undefined;

        if (empty) blank.add(count);

        count += 1;
        end = pattern.lastIndex;

        if (count <= keep) keptEnd = end;
      }

      kept.push(text.slice(start, keptEnd));

      return end;
    },
  });

  const closing = `</${prefix}sst>`;

  return rest?.trim() === closing ? { xml: `${kept.join('')}${closing}`, count, blank } : undefined;
}
