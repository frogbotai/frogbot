import PptxGenJS from 'pptxgenjs';

import {
  type ExportOptions,
  type ExportResult,
  safeFileName,
  selectExportSlides,
} from './export.js';
import { addElement, isTransparent, pptxColor } from './pptx-elements.js';
import {
  extractSpeakerNotes,
  resolveSlideTransition,
  slideDimensions,
  type SlidesDeck,
} from './schema.js';
import { openSlideHost } from './slide-host.js';

const SLIDE_WIDTH = 10;

function backgroundColor(style: CSSStyleDeclaration): string {
  const image = style.backgroundImage;
  const stop = /gradient\(/i.test(image)
    ? image.match(/rgba?\([^)]+\)/gi)?.find((value) => !isTransparent(value))
    : undefined;

  const solid = isTransparent(style.backgroundColor) ? '' : style.backgroundColor;

  return pptxColor(stop ?? solid, 'F8F7F4');
}

async function fontsLoaded(): Promise<void> {
  await Promise.race([
    document.fonts?.ready,
    new Promise((resolve) => {
      setTimeout(resolve, 1500);
    }),
  ]);
}

/**
 * Downloads the deck as a PowerPoint file. Each slide is drawn off screen, measured, and rebuilt
 * from native text boxes, shapes, tables and images.
 */
export async function exportDeckToPptx(
  deck: SlidesDeck,
  options: ExportOptions = {},
): Promise<ExportResult> {
  const slides = selectExportSlides(deck, options.slideRange);
  const { width, height } = slideDimensions(deck.size);
  const pxPerInch = width / SLIDE_WIDTH;
  const warnings = new Set<string>();
  const pptx = new PptxGenJS();

  pptx.title = options.title ?? deck.title ?? 'Presentation';
  pptx.defineLayout({ name: 'SLIDES_CANVAS', width: SLIDE_WIDTH, height: height / pxPerInch });
  pptx.layout = 'SLIDES_CANVAS';

  const host = openSlideHost(deck);

  try {
    await fontsLoaded();

    for (const [idx, record] of slides.entries()) {
      const section = host.show(record, `pptx-${idx}`).querySelector('section');

      if (!section) continue;

      const slide = pptx.addSlide();
      const style = window.getComputedStyle(section);

      slide.background = { color: backgroundColor(style) };

      if (style.backgroundImage && style.backgroundImage !== 'none') {
        warnings.add('Slide background gradient/image simplified to solid background color.');
      }

      if (resolveSlideTransition(record) === 'magic') {
        warnings.add('Magic Move transition is not supported natively in PPTX export.');
      }

      for (const child of section.children) {
        addElement(child as HTMLElement, {
          slide,
          origin: section.getBoundingClientRect(),
          pxPerInch,
          slideWidth: SLIDE_WIDTH,
          fontMode: options.fontMode ?? 'current',
          warnings,
        });
      }

      const notes = options.includeNotes === false ? '' : extractSpeakerNotes(record);

      if (notes) slide.addNotes(notes);
    }

    const filename = safeFileName(options.title ?? deck.title, 'pptx');

    await pptx.writeFile({ fileName: filename });

    return { filename, slideCount: slides.length, warnings: [...warnings] };
  } finally {
    host.close();
  }
}
