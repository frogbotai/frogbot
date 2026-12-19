'use client';

export type SpeakerNotesPopupState = {
  ended: boolean;
  index: number;
  totalSlides: number;
  step: number;
  totalSteps: number;
  elapsedText: string;
  notes: string;
  nextTitle: string | null;
};

/** Opens a synced Speaker Notes popup window with elapsed timer, A−/A+ text size, and Prev/Next controls. */
export function openSpeakerNotesPopup(
  onNavigate: (direction: 'prev' | 'next') => void,
): Window | null {
  const win = window.open('', 'frogbot-slides-speaker-notes', 'width=560,height=480');

  if (!win) return null;

  win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Speaker notes</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 20px 24px; background: #11131a; color: #f4f5f8; font: 16px/1.6 system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; height: 100vh; gap: 14px; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 1px solid rgba(255,255,255,.12); padding-bottom: 12px; }
    #fb-sn-head { font-size: 13px; color: #9ca3b8; font-weight: 600; }
    .timer { display: flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
    #fb-sn-timer { font-size: 15px; font-weight: 600; }
    button { background: rgba(255,255,255,.08); color: #f4f5f8; border: 1px solid rgba(255,255,255,.14); border-radius: 6px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
    button:hover { background: rgba(255,255,255,.16); }
    #fb-sn-body { flex: 1; overflow: auto; white-space: pre-wrap; font-size: 20px; line-height: 1.65; }
    .bottom { border-top: 1px solid rgba(255,255,255,.12); padding-top: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    #fb-sn-next { font-size: 13px; color: #9ca3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nav { display: flex; gap: 8px; flex-shrink: 0; }
  </style>
</head>
<body>
  <div class="top">
    <div id="fb-sn-head"></div>
    <div class="timer">
      <span id="fb-sn-timer">0:00</span>
      <button type="button" id="fb-sn-size-down">A−</button>
      <button type="button" id="fb-sn-size-up">A+</button>
    </div>
  </div>
  <div id="fb-sn-body"></div>
  <div class="bottom">
    <div id="fb-sn-next"></div>
    <div class="nav">
      <button type="button" id="fb-sn-prev">Previous</button>
      <button type="button" id="fb-sn-next-btn">Next</button>
    </div>
  </div>
</body>
</html>`);

  win.document.close();

  let fontSize = 20;
  const bodyEl = win.document.getElementById('fb-sn-body');

  win.document.getElementById('fb-sn-size-down')?.addEventListener('click', () => {
    fontSize = Math.max(13, fontSize - 2);

    if (bodyEl) bodyEl.style.fontSize = `${fontSize}px`;
  });

  win.document.getElementById('fb-sn-size-up')?.addEventListener('click', () => {
    fontSize = Math.min(36, fontSize + 2);

    if (bodyEl) bodyEl.style.fontSize = `${fontSize}px`;
  });

  win.document.getElementById('fb-sn-prev')?.addEventListener('click', () => onNavigate('prev'));

  win.document
    .getElementById('fb-sn-next-btn')
    ?.addEventListener('click', () => onNavigate('next'));

  return win;
}

/** Updates an open Speaker Notes popup window with the active slide, timer, notes, and next-slide title. */
export function updateSpeakerNotesPopup(win: Window | null, state: SpeakerNotesPopupState): void {
  if (!win || win.closed) return;

  const doc = win.document;
  const headEl = doc.getElementById('fb-sn-head');
  const timerEl = doc.getElementById('fb-sn-timer');
  const bodyEl = doc.getElementById('fb-sn-body');
  const nextEl = doc.getElementById('fb-sn-next');

  if (headEl) {
    headEl.textContent = state.ended
      ? 'End of presentation'
      : `Speaker notes · ${state.index + 1} / ${state.totalSlides}${
          state.totalSteps > 0 ? ` · step ${state.step} of ${state.totalSteps}` : ''
        }`;
  }

  if (timerEl) timerEl.textContent = state.elapsedText;

  if (bodyEl) bodyEl.textContent = state.notes || 'No speaker notes on this slide.';

  if (nextEl) {
    nextEl.textContent = state.nextTitle ? `Up next: ${state.nextTitle}` : 'End of presentation';
  }
}
