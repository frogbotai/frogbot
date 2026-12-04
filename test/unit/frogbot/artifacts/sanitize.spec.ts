import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { slidesArtifact } from '../../../../examples/slides/src/slides/kind.js';
import { documentArtifact } from '../../../../packages/frogbot/src/artifacts/document.js';
import { artifactInstructions } from '../../../../packages/frogbot/src/artifacts/instructions.js';
import { pageArtifact } from '../../../../packages/frogbot/src/artifacts/page.js';
import {
  collectArtifactKinds,
  withArtifactTools,
} from '../../../../packages/frogbot/src/artifacts/sanitize.js';
import type { AnyArtifactKind } from '../../../../packages/frogbot/src/artifacts/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const chart: AnyArtifactKind = {
  slug: 'chart',
  label: 'Chart',
  component: './Chart#Chart',
  content: z.object({ points: z.array(z.number()) }),
  instructions: 'A chart.',
};

const slugs = (tools: { slug: string }[] | undefined) => tools?.map(({ slug }) => slug);

describe('artifact kinds on an agent', () => {
  it('adds create, list, read and write, and edit only when a kind is text', () => {
    expect(slugs(withArtifactTools({ artifacts: [chart], slug: 'a', tools: undefined }))).toEqual([
      'artifact_create',
      'artifact_list',
      'artifact_read',
      'artifact_write',
    ]);

    expect(
      slugs(withArtifactTools({ artifacts: [documentArtifact], slug: 'a', tools: undefined })),
    ).toEqual([
      'artifact_create',
      'artifact_list',
      'artifact_read',
      'artifact_write',
      'artifact_edit',
    ]);
  });

  it('takes the page kind and the slides example like the document kind', () => {
    expect(
      slugs(
        withArtifactTools({
          artifacts: [documentArtifact, pageArtifact, slidesArtifact],
          slug: 'a',
          tools: undefined,
        }),
      ),
    ).toEqual([
      'artifact_create',
      'artifact_list',
      'artifact_read',
      'artifact_write',
      'artifact_edit',
    ]);

    expect(pageArtifact.content.safeParse('<p>Hi</p>').success).toBe(true);
    expect(pageArtifact.content.safeParse('x'.repeat(200_001)).success).toBe(false);
    expect(
      slidesArtifact.content.safeParse({ slides: [{ title: 'A', body: '- one' }] }).success,
    ).toBe(true);
    expect(slidesArtifact.content.safeParse({ slides: [] }).success).toBe(false);
    expect(slidesArtifact.toModel?.({ slides: [{ title: 'A', body: '- one' }] }, 'A')).toBe(
      'The person is on: A\n\n## 1. A\n- one',
    );
  });

  it.each([
    ['a duplicate kind', [chart, chart], "Duplicate artifact kind 'chart'"],
    [
      'a kind without a schema',
      [{ ...chart, content: 'markdown' }],
      'needs `content` as a zod schema',
    ],
    [
      'a kind without a component',
      [{ ...chart, component: undefined }],
      'needs a `component` path',
    ],
    ['a slug that is not URL-safe', [{ ...chart, slug: 'a chart' }], "isn't URL-safe"],
  ])('refuses %s', (_name, artifacts, message) => {
    expect(() => withArtifactTools({ artifacts, slug: 'a', tools: undefined })).toThrow(message);
  });

  it('refuses a tool that takes an artifact tool slug', () => {
    expect(() =>
      withArtifactTools({
        artifacts: [chart],
        slug: 'a',
        tools: [
          {
            slug: 'artifact_read',
            description: 'x',
            inputSchema: z.object({}),
            execute: () => 'x',
          },
        ],
      }),
    ).toThrow("Tool slug 'artifact_read' is reserved for artifacts.");
  });

  it('merges kinds across agents and refuses two kinds with one slug', () => {
    expect(
      collectArtifactKinds([
        { slug: 'a', artifacts: [documentArtifact, chart] },
        { slug: 'b', artifacts: [documentArtifact] },
      ]).map(({ slug }) => slug),
    ).toEqual(['document', 'chart']);

    expect(() =>
      collectArtifactKinds([
        { slug: 'a', artifacts: [chart] },
        { slug: 'b', artifacts: [{ ...chart, component: './Other#Other' }] },
      ]),
    ).toThrow("Two artifact kinds use the slug 'chart'.");
  });

  it('adds each kind to the instructions, calling function instructions with the run’s req', async () => {
    const req = { user: { name: 'Ada' } } as unknown as FrogBotRequest;

    const text = await artifactInstructions({
      kinds: [
        chart,
        {
          ...chart,
          slug: 'note',
          label: 'Note',
          instructions: ({ req: run }) =>
            `For ${String((run.user as Record<string, unknown> | null)?.name)}.`,
        },
      ],
      req,
    });

    expect(text).toContain('## Artifacts');
    expect(text).toContain('- **chart** (Chart): A chart.');
    expect(text).toContain('- **note** (Note): For Ada.');
  });
});
