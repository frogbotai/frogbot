import { readSharedStrings, type SharedStrings } from './sharedStrings.js';
import { shortSheet } from './sheetRows.js';
import { scanXml } from './xmlScan.js';

type WorkbookParts = {
  sheets: Set<string>;
  strings: string;
};

type WorkbookProps = {
  names: string[];
  read: (name: string) => AsyncIterable<Uint8Array>;
};

const RELATIONSHIPS = 'xl/_rels/workbook.xml.rels';

const RELATIONSHIP = /<(?:\w+:)?Relationship\s[^<>]*>/g;

const TYPE =
  /\sType="http:\/\/(?:schemas\.openxmlformats\.org\/officeDocument\/2006|purl\.oclc\.org\/ooxml\/officeDocument)\/relationships\/(worksheet|sharedStrings)"/;

const TARGET = /\sTarget="([^"]*)"/;

const ODD_RELATIONSHIPS = /[&']|<!|:(?:Type|Target)=/;

const NO_STRINGS: SharedStrings = { xml: '', count: 0, blank: new Set() };

function workbookParts(relationships: string): WorkbookParts | undefined {
  if (ODD_RELATIONSHIPS.test(relationships)) return undefined;

  const sheets = new Set<string>();

  let strings = 'xl/sharedStrings.xml';

  for (const [relationship] of relationships.matchAll(RELATIONSHIP)) {
    const type = TYPE.exec(relationship)?.[1];
    const target = TARGET.exec(relationship)?.[1] ?? '';
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;

    if (type === 'worksheet') sheets.add(path);

    if (type === 'sharedStrings') strings = path;
  }

  return sheets.has(strings) ? undefined : { sheets, strings };
}

/**
 * The sheets and shared strings of a workbook, without the rows past the first 1,000 of each sheet
 * and the strings only those rows use. Every file it returns was read to its end. A file it can't
 * shorten safely is left out.
 */
export async function shortWorkbook({
  names,
  read,
}: WorkbookProps): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  const encoder = new TextEncoder();

  if (!names.includes(RELATIONSHIPS)) return files;

  const relationships = await scanXml({ chunks: read(RELATIONSHIPS), read: () => 0 });
  const parts = relationships === undefined ? undefined : workbookParts(relationships);

  if (!parts) return files;

  const hasStrings = names.includes(parts.strings);

  const strings = hasStrings
    ? await readSharedStrings({ chunks: read(parts.strings), keep: 0 })
    : NO_STRINGS;

  if (!strings) return files;

  let keep = 0;

  for (const name of names.filter((item) => parts.sheets.has(item))) {
    const sheet = await shortSheet({ chunks: read(name), strings });

    if (sheet) files.set(name, encoder.encode(sheet.xml));

    keep = Math.max(keep, sheet ? sheet.strings : strings.count);
  }

  if (keep < strings.count) {
    const shown = await readSharedStrings({ chunks: read(parts.strings), keep });

    if (shown) files.set(parts.strings, encoder.encode(shown.xml));
  }

  return files;
}
