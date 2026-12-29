'use client';

import { useMemo, useState } from 'react';

import { resolveSlideTransition, type SlideRecord } from '../schema.js';

function countSteps(html: string): number {
  return new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.fragment').length;
}

export function useSlidePlayer(
  slides: SlideRecord[],
  initialSlideId: string | undefined,
  onExit: () => void,
) {
  const [position, setPosition] = useState(() =>
    Math.max(
      0,
      slides.findIndex((slide) => slide.id === initialSlideId),
    ),
  );

  const [step, setStep] = useState(0);
  const [ended, setEnded] = useState(false);
  const [blank, setBlank] = useState<'none' | 'black' | 'white'>('none');
  const [transitionClass, setTransitionClass] = useState('');
  const index = Math.max(0, Math.min(position, slides.length - 1));
  const currentSlide = slides.at(index);
  const totalSteps = useMemo(
    () => (currentSlide ? countSteps(currentSlide.html) : 0),
    [currentSlide],
  );

  const next = () => {
    if (blank !== 'none') {
      setBlank('none');
    } else if (ended || !currentSlide) {
      onExit();
    } else if (step < totalSteps) {
      setStep((current) => current + 1);
    } else if (index < slides.length - 1) {
      const transition = resolveSlideTransition(currentSlide);

      setTransitionClass(transition === 'none' ? '' : `is-transition-${transition}`);
      setPosition(index + 1);
      setStep(0);
    } else {
      setEnded(true);
    }
  };

  const previous = () => {
    if (blank !== 'none') {
      setBlank('none');
    } else if (ended) {
      setEnded(false);
    } else if (step > 0) {
      setStep((current) => current - 1);
    } else if (index > 0) {
      setPosition(index - 1);
      setStep(countSteps(slides[index - 1].html));
    }
  };

  const jumpTo = (target: number) => {
    setEnded(false);
    setBlank('none');
    setPosition(target);
    setStep(0);
  };

  return {
    index,
    currentSlide,
    step,
    totalSteps,
    ended,
    blank,
    setBlank,
    transitionClass,
    clearTransition: () => setTransitionClass(''),
    next,
    previous,
    jumpTo,
  };
}
