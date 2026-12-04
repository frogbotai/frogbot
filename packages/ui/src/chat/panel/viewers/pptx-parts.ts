const IMAGE_TYPES: Record<string, string> = {
  bmp: 'image/bmp',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** The presentation and slide parts the PowerPoint viewer reads, with their relationships. */
export const PRESENTATION_PART =
  /^ppt\/(?:_rels\/)?presentation\.xml(?:\.rels)?$|^ppt\/slides\/(?:_rels\/)?slide\d+\.xml(?:\.rels)?$/;

/** The image type of a part the viewer can show, by its extension. */
export function imageType(path: string): string | undefined {
  return IMAGE_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
}
