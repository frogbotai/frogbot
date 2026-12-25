'use client';

import { useState } from 'react';

import { MAX_LOAD_RETRIES, type Named, useFileURL } from './lookup.js';

/**
 * A saved image or video, read as the viewer, by its record. It shows a video player for a
 * `video/*` file and an image otherwise, and tries a failed load twice more before it says so.
 */
export function FileMedia({
  className,
  file,
  alt,
}: {
  className: string;
  file: Named;
  alt: string;
}) {
  const loaded = useFileURL(file);
  const [attempt, setAttempt] = useState(0);

  if (loaded.failed || attempt > MAX_LOAD_RETRIES) {
    return <span className="fb-media-card__missing">Unavailable</span>;
  }

  if (!loaded.url) return <span aria-hidden className={`${className} fb-media-gallery__loading`} />;

  const src =
    attempt === 0
      ? loaded.url
      : `${loaded.url}${loaded.url.includes('?') ? '&' : '?'}retry=${attempt}`;

  const failed = () => setAttempt((count) => count + 1);

  return loaded.type?.startsWith('video/') ? (
    <video
      key={src}
      aria-label={alt}
      className={className}
      controls
      muted
      playsInline
      preload="metadata"
      src={src}
      onError={failed}
    />
  ) : (
    <img key={src} alt={alt} className={className} src={src} onError={failed} />
  );
}
