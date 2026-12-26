import { unzipSync } from 'fflate';

import { OfficeFileError } from './zipGuard.js';

type XmlTag = {
  name: string;
  attributes: string;
};

type OpenTag = {
  name: string;
  note?: string;
  start: number;
};

const MAX_DEPTH = 256;

const FREE_DEPTH = 32;

const MAX_DEPTH_WORK = 10_000_000;

const MAX_OUTSIDE_ROOT = 1_000;

const MAX_NAME_WORK = 50_000_000;

const MAX_SEARCH_CHARS = 2_000_000_000;

const MAX_FIELD_WORK = 50_000_000;

const MAX_NOTE_CHARS = 50 * 1024 * 1024;

const SECTIONS = [
  ['<!--', '-->'],
  ['<![CDATA[', ']]>'],
  ['<?', '?>'],
];

const START_TAG =
  /<([^\s<>/"'=]+)((?:[ \t\r\n]+[^\s<>/"'=]+[ \t\r\n]*=[ \t\r\n]*(?:"[^"]*"|'[^']*'))*)[ \t\r\n]*(\/?)>/y;

const END_TAG = /<\/([^\s<>/"'=]+)[ \t\r\n]*>/y;

const FIELD_TYPE = /(?:^|[\s:])fldCharType\s*=\s*["']([^"']*)["']/g;

const ID = /(?:^|[\s:])id\s*=\s*["']([^"'&]*)["']/g;

const NUMERIC_ENTITY = /&#\w+;/g;

const WARNED_VALUES = new Set(['pStyle', 'rStyle', 'tblStyle', 'sym', 'br']);

const NOTES = new Set(['footnote', 'endnote', 'comment']);

const REFERENCES = new Map([
  ['footnoteReference', 'footnote'],
  ['endnoteReference', 'endnote'],
  ['commentReference', 'comment'],
]);

function localName(name: string): string {
  return name.slice(name.indexOf(':') + 1);
}

function soleMatch(attributes: string, pattern: RegExp): string | undefined {
  const matches = [...attributes.matchAll(pattern)];

  return matches.length === 1 ? matches[0][1] : undefined;
}

function limit(work: number, max: number): void {
  if (work > max) throw new OfficeFileError('too-large');
}

function sectionEnd(xml: string, start: number): number | undefined {
  const section = SECTIONS.find(([open]) => xml.startsWith(open, start));

  if (!section) return undefined;

  const [open, close] = section;
  const end = xml.indexOf(close, start + open.length);

  if (end === -1) throw new OfficeFileError('invalid');

  return end + close.length;
}

class FieldWork {
  private open = 0;
  private code = '';
  private codeWork = 0;
  private codeRead = 0;
  private work = 0;

  addText(text: string): void {
    this.code += text.replace(NUMERIC_ENTITY, ' ');
  }

  addRun(): void {
    this.work += this.open;

    limit(this.work, MAX_FIELD_WORK);
  }

  addMark(attributes: string): void {
    const type = soleMatch(attributes, FIELD_TYPE);

    if (type === 'begin') {
      this.open += 1;
      this.code = '';
      this.codeWork = 0;
      this.codeRead = 0;

      return;
    }

    if (type === 'end') this.open = Math.max(0, this.open - 1);
    else if (type !== 'separate') this.open += 1;

    if (this.codeRead !== this.code.length) {
      this.codeRead = this.code.length;
      this.codeWork = this.codeRead;

      for (const [spaces] of this.code.matchAll(/\s+/g)) this.codeWork += spaces.length ** 2;
    }

    this.work += this.codeWork;

    limit(this.work, MAX_FIELD_WORK);
  }
}

class NoteWork {
  private readonly sizes = new Map<string, number>();
  private readonly references = new Map<string, number>();
  private largest = 0;

  static key({ kind, attributes }: { kind: string; attributes: string }): string {
    return `${kind}:${soleMatch(attributes, ID) ?? ''}`;
  }

  addNote({ key, size }: { key: string; size: number }): void {
    this.sizes.set(key, Math.max(size, this.sizes.get(key) ?? 0));
    this.largest = Math.max(this.largest, size);
  }

  addReference(key: string): void {
    this.references.set(key, (this.references.get(key) ?? 0) + 1);
  }

  check(): void {
    let chars = 0;

    for (const [key, count] of this.references) {
      const size = key.endsWith(':') ? this.largest : (this.sizes.get(key) ?? 0);

      chars += count * size;
    }

    limit(chars, MAX_NOTE_CHARS);
  }
}

function checkXml({ xml, notes }: { xml: string; notes: NoteWork }): void {
  const stack: OpenTag[] = [];
  const names = new Set<string>();
  const closed = new Map<string, number>();
  const fields = new FieldWork();

  let outside = 0;
  let depthWork = 0;
  let deepest = 0;
  let index = 0;

  const startTag = ({ name, attributes }: XmlTag) => {
    const local = localName(name);
    const reference = REFERENCES.get(local);

    names.add(name);
    deepest = Math.max(deepest, stack.length + 1);
    depthWork += Math.max(0, stack.length - FREE_DEPTH);

    if (WARNED_VALUES.has(local)) names.add(`${local} ${attributes}`);

    if (local === 'fldChar') fields.addMark(attributes);

    if (local === 'r') fields.addRun();

    if (reference) notes.addReference(NoteWork.key({ kind: reference, attributes }));

    limit(deepest, MAX_DEPTH);
    limit(depthWork, MAX_DEPTH_WORK);
    limit(names.size ** 2 * deepest, MAX_NAME_WORK);
  };

  for (let start = xml.indexOf('<'); start !== -1; start = xml.indexOf('<', index)) {
    const parent = stack.at(-1);

    if (parent && localName(parent.name) === 'instrText') fields.addText(xml.slice(index, start));

    if (!parent) limit(++outside, MAX_OUTSIDE_ROOT);

    const end = sectionEnd(xml, start);

    if (end) {
      index = end;

      continue;
    }

    const pattern = xml[start + 1] === '/' ? END_TAG : START_TAG;

    pattern.lastIndex = start;

    const match = pattern.exec(xml);

    if (!match) throw new OfficeFileError('invalid');

    index = pattern.lastIndex;

    const [, name, attributes, selfClosing] = match;

    if (pattern === END_TAG) {
      const open = stack.pop();

      if (open?.name !== name) throw new OfficeFileError('invalid');

      closed.set(name, start);

      if (open.note) notes.addNote({ key: open.note, size: start - open.start });

      continue;
    }

    startTag({ name, attributes });

    if (selfClosing) continue;

    const kind = localName(name);
    const note = NOTES.has(kind) ? NoteWork.key({ kind, attributes }) : undefined;

    stack.push({ name, note, start });
  }

  if (stack.length > 0) throw new OfficeFileError('invalid');

  const searched = [...closed.values()].reduce((total, start) => total + xml.length - start, 0);

  limit(searched, MAX_SEARCH_CHARS);
  notes.check();
}

function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  try {
    return new Map(Object.entries(unzipSync(bytes)));
  } catch (error) {
    throw new OfficeFileError('invalid', { cause: error });
  }
}

/**
 * The files of a Word document for mammoth to read, each XML part checked first: a malformed part is
 * refused as invalid, and one that takes far more work to read than its size suggests as too large.
 */
export function docxFile(bytes: Uint8Array) {
  const files = unzip(bytes);
  const notes = new NoteWork();

  return {
    exists: (path: string) => files.has(path),
    read: (path: string, encoding: string) =>
      new Promise<string>((resolve) => {
        const xml = new TextDecoder(encoding).decode(files.get(path));

        checkXml({ xml, notes });

        resolve(xml);
      }),
  };
}
