const IMAGE_TYPES: Record<string, string> = {
  bmp: 'image/bmp',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};

/**
 * The parts the PowerPoint viewer reads up front: the presentation, slides, layouts, masters,
 * themes, notes and table styles, with their relationships.
 */
export const PRESENTATION_PART =
  /^ppt\/(?:_rels\/)?presentation\.xml(?:\.rels)?$|^ppt\/(?:slides|slideLayouts|slideMasters|notesSlides|theme)\/(?:_rels\/)?[a-zA-Z]+\d+\.xml(?:\.rels)?$|^ppt\/tableStyles\.xml$/;

/** The media parts the viewer inflates only when a slide on screen shows them. */
export const MEDIA_PART = /^ppt\/media\//;

/** The image type of a part the viewer can show, by its extension. */
export function imageType(path: string): string | undefined {
  return IMAGE_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
}
