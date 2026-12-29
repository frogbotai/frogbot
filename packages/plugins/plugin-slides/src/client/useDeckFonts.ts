'use client';

import { useEffect } from 'react';

import { GOOGLE_FONTS_PREFIX, type SlidesDeck } from '../schema.js';

export function useDeckFonts(faces: SlidesDeck['faces']): void {
  useEffect(() => {
    for (const { href } of Object.values(faces ?? {})) {
      if (!href?.startsWith(GOOGLE_FONTS_PREFIX)) continue;

      const loaded = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some(
        (link) => link.getAttribute('href') === href,
      );

      if (loaded) continue;

      const link = document.createElement('link');

      link.rel = 'stylesheet';
      link.href = href;
      document.head.append(link);
    }
  }, [faces]);
}
