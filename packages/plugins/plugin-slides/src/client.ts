'use client';

export { ExportDialog, type ExportDialogProps, type ExportFormat } from './client/ExportDialog.js';
export {
  type FindMatch,
  FindReplaceBar,
  type FindReplaceBarProps,
} from './client/FindReplaceBar.js';
export { Inspector, type InspectorProps, type InspectorTab } from './client/Inspector.js';
export { PresentMode, type PresentModeProps } from './client/PresentMode.js';
export {
  type SelectedElementInfo,
  SlideCanvas,
  type SlideCanvasProps,
  useDeckFonts,
} from './client/SlideCanvas.js';
export { SlidesArtifact } from './client/SlidesArtifact.js';
export {
  buildStandaloneHtml,
  exportDeckToHtml,
  exportDeckToPdf,
  exportDeckToPptx,
  type ExportFontMode,
  type ExportOptions,
  type ExportResult,
  exportSlideToPng,
  parseSlideRange,
  safeFileName,
  selectExportSlides,
} from './export.js';
