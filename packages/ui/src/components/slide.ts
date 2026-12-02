/** The direction a control slides on hover, from the `fb-slide-*-1` utilities. `none` stays still. */
export type Slide = 'up' | 'right' | 'left' | 'down' | 'none';

export function slideClass(slide: Slide) {
  return slide === 'none' ? '' : ` fb-slide-${slide}-1`;
}
