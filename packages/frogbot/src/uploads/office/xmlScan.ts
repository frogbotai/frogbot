const MAX_PENDING_CHARS = 256 * 1024;

const ENTITY = /&#?\w+;/g;

const VISIBLE_ENTITY = /&(?:amp|apos|gt|lt|quot);/;

/** Matches one white space character that XML allows between attributes. */
export const SPACE = '[ \\t\\r\\n]';

/** Matches what comes before the root tag of an XML file: at most a declaration. */
export const PROLOG = `^\\uFEFF?(?:<\\?xml[^<>?]*\\?>)?${SPACE}*`;

/** Matches every `r` attribute that the cell limit counts, also in text. */
export const REFERENCE = /\s(?!xmlns:)(?:[\w.-]*:)?r=["']/;

/** Matches any attribute except `r`, with a value that needs no decoding. */
export const ATTRIBUTE = '(?: (?:[\\w.-]+:[\\w.-]{2,}|[\\w.-]{2,}|[st])="[^"<>&=]*")';

/**
 * Decodes an XML file piece by piece. `read` gets the text not used so far and returns how much of
 * it was used, or undefined to stop. Resolves with the text left at the end, or undefined when
 * `read` stopped or left too much text waiting.
 */
export async function scanXml({
  chunks,
  read,
}: {
  chunks: AsyncIterable<Uint8Array>;
  read: (text: string) => number | undefined;
}): Promise<string | undefined> {
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

  let text = '';

  for await (const chunk of chunks) {
    text += decoder.decode(chunk, { stream: true });

    const used = read(text);

    if (used === undefined || text.length - used > MAX_PENDING_CHARS) return undefined;

    text = text.slice(used);
  }

  return text + decoder.decode();
}

/** Whether XML text is only white space, or undefined when its character references decide that. */
export function isBlank(text: string): boolean | undefined {
  if (!text.includes('&')) return text.trim() === '';

  if (VISIBLE_ENTITY.test(text) || text.replace(ENTITY, '').trim() !== '') return false;

  return undefined;
}
