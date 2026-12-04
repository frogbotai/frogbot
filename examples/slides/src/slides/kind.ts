import type { ArtifactKind } from 'frogbot';
import { z } from 'zod';

const slide = z.object({
  title: z.string().max(200),
  body: z
    .string()
    .max(4000)
    .describe('Short markdown-style lines, one point per line'),
  notes: z.string().max(4000).optional().describe('Speaker notes'),
});

export const slidesContent = z.object({
  slides: z.array(slide).min(1).max(60),
});

export type SlidesContent = z.infer<typeof slidesContent>;

export const slidesArtifact: ArtifactKind<typeof slidesContent> = {
  slug: 'slides',
  label: 'Slides',
  icon: 'note',
  component: '/slides/SlidesPanel#SlidesPanel',
  content: slidesContent,
  instructions:
    'A slide deck the person can edit. Keep each slide to a title and up to five short lines. Put detail in `notes`. Rewrite the whole deck with `artifact_write`.',
  toModel: (content, selection) =>
    [
      typeof selection === 'string' ? `The person is on: ${selection}` : '',
      ...content.slides.map(
        (item, index) =>
          `## ${index + 1}. ${item.title}\n${item.body}${item.notes ? `\nNotes: ${item.notes}` : ''}`,
      ),
    ]
      .filter(Boolean)
      .join('\n\n'),
};
