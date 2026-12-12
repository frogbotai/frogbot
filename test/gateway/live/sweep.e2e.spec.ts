import { describe, it } from 'vitest';

import { describeLive } from '../../live/live.js';
import { sweepModels } from './matrix.js';
import { describeReasoning } from './reasoning.js';
import { type LiveApp, makeLiveApp } from './routes.js';

const SWEEP = process.env.E2E_SWEEP === '1';

describe.runIf(SWEEP).concurrent('live reasoning sweep', () => {
  const groups = SWEEP ? sweepModels() : [];

  if (groups.length === 0) it.todo('no selected provider has a reasoning model');

  for (const { entry, models } of groups) {
    describeLive(`live reasoning sweep: ${entry.label}`, entry, () => {
      let app: LiveApp | undefined;

      const getApp = () => (app ??= makeLiveApp(entry));

      for (const { model, catalogModel, features } of models) {
        describe(`${model}`, () => {
          describeReasoning({ getApp, model, catalogModel, features });
        });
      }
    });
  }
});
