/** The direction a control slides on hover, from the `fb-slide-*-1` utilities. `none` stays still. */
export type Slide = 'up' | 'right' | 'left' | 'down' | 'none';

export function slideClass(slide: Slide) {
  return slide === 'none' ? '' : ` fb-slide-${slide}-1`;
}

/** Whether a `className` already names an `fb-slide-*` class, so a default direction should step aside. */
export function namesSlide(className: string | undefined) {
  return /\bfb-slide-(?:(?:up|right|left|down)-[123]|none)(?![\w-])/.test(className ?? '');
}
