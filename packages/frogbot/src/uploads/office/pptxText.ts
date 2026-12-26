import { strFromU8, unzipSync } from 'fflate';

import { OfficeFileError } from './zipGuard.js';

const PARTS =
  /^ppt\/(?:_rels\/presentation\.xml\.rels|presentation\.xml|slides\/(?:_rels\/)?slide\d+\.xml(?:\.rels)?|notesSlides\/notesSlide\d+\.xml)$/;

const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;

const PIECE = /<a:t>([^<]*)<\/a:t>|<a:br\s*\/>/g;

const WORD_CHARACTER = /\w/;

const ENTITY = /&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-f]+));/gi;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function* sections({
  xml,
  open,
  close,
}: {
  xml: string;
  open: string;
  close: string;
}): Generator<string> {
  let index = 0;

  for (let start = xml.indexOf(open); start !== -1; start = xml.indexOf(open, index)) {
    index = start + open.length;

    if (WORD_CHARACTER.test(xml.charAt(index))) continue;

    const end = xml.indexOf(close, index);

    if (end === -1) return;

    yield xml.slice(index, end);

    index = end + close.length;
  }
}

function attribute(attributes: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1];
}

function decode(value: string): string {
  return value.replace(ENTITY, (match, name?: string, decimal?: string, hex?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? match;

    const code = decimal ? Number(decimal) : Number.parseInt(hex ?? '', 16);

    return Number.isInteger(code) && code > 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : match;
  });
}

function resolve(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);

  const parts = base.split('/').slice(0, -1);

  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }

  return parts.join('/');
}

function relationships(files: Record<string, Uint8Array>, path: string) {
  const slash = path.lastIndexOf('/');
  const rels = files[`${path.slice(0, slash)}/_rels/${path.slice(slash + 1)}.rels`];
  const found: { id: string; target: string; type: string }[] = [];

  if (!rels) return found;

  for (const attributes of sections({ xml: strFromU8(rels), open: '<Relationship', close: '>' })) {
    const id = attribute(attributes, 'Id');
    const target = attribute(attributes, 'Target');

    if (!id || !target || attribute(attributes, 'TargetMode') === 'External') continue;

    found.push({
      id,
      target: resolve(path, decode(target)),
      type: attribute(attributes, 'Type') ?? '',
    });
  }

  return found;
}

function slideOrder(files: Record<string, Uint8Array>): string[] {
  const found = Object.keys(files)
    .filter((name) => SLIDE.test(name))
    .sort((left, right) => Number(SLIDE.exec(left)?.[1]) - Number(SLIDE.exec(right)?.[1]));

  const presentation = files['ppt/presentation.xml'];

  if (!presentation) return found;

  const targets = new Map(
    relationships(files, 'ppt/presentation.xml').map(({ id, target }) => [id, target]),
  );

  const ids = sections({ xml: strFromU8(presentation), open: '<p:sldId', close: '>' });
  const slides = new Set(found);

  const listed = new Set(
    Array.from(ids, (attributes) => targets.get(attribute(attributes, 'r:id') ?? '')).filter(
      (path): path is string => path !== undefined && slides.has(path),
    ),
  );

  return listed.size > 0 ? [...listed] : found;
}

function paragraphs(xml: string): string[] {
  return Array.from(sections({ xml, open: '<a:p', close: '</a:p>' }), (paragraph) => {
    const body = paragraph.slice(paragraph.indexOf('>') + 1);

    return Array.from(body.matchAll(PIECE), ([piece, text]) =>
      piece.startsWith('<a:br') ? '\n' : decode(text ?? ''),
    )
      .join('')
      .trim();
  }).filter((text) => text !== '');
}

function isBody(shape: string): boolean {
  return Array.from(sections({ xml: shape, open: '<p:ph', close: '>' })).some((attributes) =>
    attributes.includes('type="body"'),
  );
}

function notes(xml: string): string[] {
  return Array.from(sections({ xml, open: '<p:sp', close: '</p:sp>' }))
    .filter(isBody)
    .flatMap(paragraphs);
}

/**
 * A PowerPoint file's text for the model, a `## Slide n` section per slide in presentation order
 * with each paragraph on its own line, and the slide's speaker notes under `Notes:`.
 */
export function pptxText(archive: Uint8Array): string {
  const files = unzipSync(archive, { filter: ({ name }) => PARTS.test(name) });
  const order = slideOrder(files);

  if (order.length === 0) throw new OfficeFileError('invalid');

  const unread = new Set(Object.keys(files));

  return order
    .map((path, index) => {
      const lines = paragraphs(strFromU8(files[path]));
      const notesPath = relationships(files, path).find(({ type }) =>
        type.endsWith('/notesSlide'),
      )?.target;

      const notesData = notesPath && unread.delete(notesPath) ? files[notesPath] : undefined;
      const spoken = notesData ? notes(strFromU8(notesData)) : [];
      const section = [`## Slide ${index + 1}`, ...lines];

      if (spoken.length > 0) section.push('', 'Notes:', ...spoken);

      return section.join('\n');
    })
    .join('\n\n');
}
