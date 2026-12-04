import { readZip } from './office-zip.js';

const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SLIDE = /^ppt\/slides\/slide(\d+)\.xml$/;
const IMAGE_TYPES: Record<string, string> = {
  bmp: 'image/bmp',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const utf8 = new TextDecoder();

/** One slide's text, a paragraph per line, and its raster images. */
export type PptxSlide = {
  number: number;
  paragraphs: string[];
  images: { data: Uint8Array<ArrayBuffer>; type: string }[];
};

function xml(data: Uint8Array | undefined): Document | undefined {
  if (!data) return undefined;

  const document = new DOMParser().parseFromString(utf8.decode(data), 'application/xml');

  return document.getElementsByTagName('parsererror').length > 0 ? undefined : document;
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);

  const parts = base.split('/').slice(0, -1);

  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }

  return parts.join('/');
}

function relationships(files: Record<string, Uint8Array>, path: string): Map<string, string> {
  const slash = path.lastIndexOf('/');
  const rels = `${path.slice(0, slash)}/_rels/${path.slice(slash + 1)}.rels`;
  const targets = new Map<string, string>();

  for (const rel of Array.from(xml(files[rels])?.getElementsByTagName('Relationship') ?? [])) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');

    if (id && target && rel.getAttribute('TargetMode') !== 'External') {
      targets.set(id, resolvePath(path, target));
    }
  }

  return targets;
}

function slideOrder(files: Record<string, Uint8Array>): string[] {
  const found = Object.keys(files)
    .filter((name) => SLIDE.test(name))
    .sort((left, right) => Number(SLIDE.exec(left)?.[1]) - Number(SLIDE.exec(right)?.[1]));

  const targets = relationships(files, 'ppt/presentation.xml');
  const listed = Array.from(
    xml(files['ppt/presentation.xml'])?.getElementsByTagNameNS('*', 'sldId') ?? [],
  )
    .map((slide) => targets.get(slide.getAttributeNS(RELATIONSHIPS, 'id') ?? ''))
    .filter((path): path is string => path !== undefined && found.includes(path));

  return listed.length > 0 ? listed : found;
}

function paragraphs(document: Document): string[] {
  return Array.from(document.getElementsByTagNameNS(DRAWING, 'p'))
    .map((paragraph) =>
      Array.from(paragraph.getElementsByTagNameNS(DRAWING, '*'))
        .map((node) =>
          node.localName === 't' ? node.textContent : node.localName === 'br' ? '\n' : '',
        )
        .join(''),
    )
    .filter((text) => text.trim() !== '');
}

function imageRefs(document: Document, rels: Map<string, string>): string[] {
  return Array.from(document.getElementsByTagNameNS(DRAWING, 'blip'))
    .map((blip) => rels.get(blip.getAttributeNS(RELATIONSHIPS, 'embed') ?? ''))
    .filter((path): path is string => path !== undefined);
}

function imageType(path: string): string | undefined {
  return IMAGE_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
}

/** Reads the first `limit` slides in presentation order, and how many slides there are. */
export function readPresentation(
  bytes: Uint8Array,
  limit: number,
): { slides: PptxSlide[]; total: number } {
  const files = readZip(
    bytes,
    (name) =>
      name === 'ppt/presentation.xml' ||
      name === 'ppt/_rels/presentation.xml.rels' ||
      /^ppt\/slides\/(?:_rels\/)?slide\d+\.xml(?:\.rels)?$/.test(name),
  );

  const order = slideOrder(files);
  const parsed = order.slice(0, limit).map((path) => {
    const document = xml(files[path]);
    const rels = relationships(files, path);

    return {
      paragraphs: document ? paragraphs(document) : [],
      refs: document ? imageRefs(document, rels).filter((ref) => imageType(ref)) : [],
    };
  });

  const wanted = new Set(parsed.flatMap(({ refs }) => refs));
  const media = wanted.size > 0 ? readZip(bytes, (name) => wanted.has(name)) : {};

  return {
    total: order.length,
    slides: parsed.map(({ paragraphs: text, refs }, index) => ({
      number: index + 1,
      paragraphs: text,
      images: [...new Set(refs)].flatMap((ref) => {
        const data = media[ref];
        const type = imageType(ref);

        return data && type ? [{ data: new Uint8Array(data), type }] : [];
      }),
    })),
  };
}
