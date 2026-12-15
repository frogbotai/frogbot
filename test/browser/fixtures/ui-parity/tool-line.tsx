import { createRoot } from 'react-dom/client';

import { ToolCard, ToolCardLineContext } from '../../../../packages/ui/src/chat/tool-card';

const prompt = `page: 5 · prompt: ${'A watercolor tree frog resting on a broad green leaf after rain, soft morning light, droplets on its skin, '.repeat(4)}· aspectRatio: 16:9`;

const hebrewPrompt = 'צבע מים של צפרדע עצים על עלה ירוק רחב אחרי הגשם, אור בוקר רך, '.repeat(3);

const longName = 'Generate a very detailed image with every option this provider offers today';

const rows = [320, 518, 760].flatMap((width) =>
  (['running', 'done'] as const).flatMap((status) =>
    [
      { title: 'Generate image', subtitle: prompt },
      { title: longName, subtitle: prompt },
      { title: longName, subtitle: undefined },
    ].map((row, index) => (
      <div
        data-row={`${width}-${status}-${index}`}
        key={`${width}-${status}-${index}`}
        style={{ width }}
      >
        <ToolCard icon="image" status={status} subtitle={row.subtitle} title={row.title}>
          <pre>{prompt}</pre>
        </ToolCard>
      </div>
    )),
  ),
);

createRoot(document.getElementById('root')!).render(
  <div
    className="fb-theme"
    data-fb-ui=""
    data-theme={document.documentElement.dataset.galleryTheme}
    id="g"
    style={{ display: 'grid', gap: 16, padding: 16, background: 'var(--color-bg)' }}
  >
    <ToolCardLineContext value>
      {rows}
      <div data-rtl-input="" style={{ width: 518 }}>
        <ToolCard icon="image" status="done" subtitle={hebrewPrompt} title="Generate image">
          <pre>{hebrewPrompt}</pre>
        </ToolCard>
      </div>
    </ToolCardLineContext>
  </div>,
);
