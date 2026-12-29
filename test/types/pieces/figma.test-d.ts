import { createFigma, type InspectedNode } from '@frogbotai/piece-figma';
import { expectTypeOf } from 'vitest';

const figma = createFigma({ auth: { accessToken: 'token' } });

const _frame = figma.findFrame({ input: { link: 'https://www.figma.com/design/k/n?node-id=1-2' } });

expectTypeOf<Awaited<typeof _frame>['kind']>().toEqualTypeOf<'frame' | 'file'>();

const _nodes = figma.inspectNode({ input: { link: 'k', nodeIds: ['1:2'] } });

expectTypeOf<Awaited<typeof _nodes>['nodes']>().toEqualTypeOf<InspectedNode[]>();
expectTypeOf<NonNullable<InspectedNode['children']>[number]>().toEqualTypeOf<InspectedNode>();

const _preview = figma.renderPreview({ input: { link: 'k', nodeId: '1:2' } });

expectTypeOf<Awaited<typeof _preview>['id']>().toEqualTypeOf<string | number>();

void figma.exportNodes({
  input: { link: 'k', nodeIds: ['1:2'], format: 'svg', svgOutlineText: false },
});

// @ts-expect-error gif is not a Figma export format
void figma.exportNodes({ input: { link: 'k', format: 'gif' } });

const app = { clientId: 'client', clientSecret: 'secret' };

createFigma({
  oauth: app,
  scopes: ({ defaultScopes }) => [...defaultScopes, 'file_metadata:read'],
});

// @ts-expect-error repo is not a Figma scope name
createFigma({ oauth: app, scopes: ['repo'] });
