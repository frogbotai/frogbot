import { strFromU8, unzipSync } from 'fflate';

import { OfficeFileError } from './zipGuard.js';

const PARTS =
  /^ppt\/(?:_rels\/presentation\.xml\.rels|presentation\.xml|slides\/(?:_rels\/)?slide\d+\.xml(?:\.rels)?|notesSlides\/notesSlide\d+\.xml)$/;

const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;

const RELATIONSHIP = /<Relationship\b([^>]*)\/?>/g;

const SLIDE_ID = /<p:sldId\b([^>]*)\/?>/g;

const PARAGRAPH = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;

const PIECE = /<a:t>([^<]*)<\/a:t>|<a:br\s*\/>/g;

const SHAPE = /<p:sp\b[\s\S]*?<\/p:sp>/g;

const ENTITY = /&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-f]+));/gi;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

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

  for (const [, attributes] of strFromU8(rels).matchAll(RELATIONSHIP)) {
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

  const listed = Array.from(strFromU8(presentation).matchAll(SLIDE_ID), ([, attributes]) =>
    targets.get(attribute(attributes, 'r:id') ?? ''),
  ).filter((path): path is string => path !== undefined && found.includes(path));

  return listed.length > 0 ? listed : found;
}

function paragraphs(xml: string): string[] {
  return Array.from(xml.matchAll(PARAGRAPH), ([, body]) =>
    Array.from(body.matchAll(PIECE), ([piece, text]) =>
      piece.startsWith('<a:br') ? '\n' : decode(text ?? ''),
    ).join(''),
  )
    .map((text) => text.trim())
    .filter((text) => text !== '');
}

/** The notes page's own text: its body placeholder, not the slide image or the slide number. */
function notes(xml: string): string[] {
  return Array.from(xml.matchAll(SHAPE), ([shape]) => shape)
    .filter((shape) => /<p:ph\b[^>]*type="body"/.test(shape))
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

  return order
    .map((path, index) => {
      const lines = paragraphs(strFromU8(files[path]));
      const notesPath = relationships(files, path).find(({ type }) =>
        type.endsWith('/notesSlide'),
      )?.target;
      const notesData = notesPath ? files[notesPath] : undefined;
      const spoken = notesData ? notes(strFromU8(notesData)) : [];
      const section = [`## Slide ${index + 1}`, ...lines];

      if (spoken.length > 0) section.push('', 'Notes:', ...spoken);

      return section.join('\n');
    })
    .join('\n\n');
}
