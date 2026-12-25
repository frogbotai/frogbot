import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { ScaffoldPlan } from '../types.js';
import { AI_PROVIDERS } from './ai.js';
import { databaseUrl } from './db.js';

function setLine(source: string, key: string, value: string): string {
  const prefix = `${key}=`;
  const lines = source.trimEnd().split('\n');
  const index = lines.findIndex((line) => line.startsWith(prefix));

  if (index === -1) lines.push(`${prefix}${value}`);
  else lines[index] = `${prefix}${value}`;

  return `${lines.join('\n')}\n`;
}

export function writeEnv(
  dest: string,
  plan: Pick<ScaffoldPlan, 'ai' | 'apiKey' | 'database' | 'projectName'>,
): void {
  const provider = plan.ai === 'none' ? undefined : AI_PROVIDERS[plan.ai];
  const examplePath = path.join(dest, '.env.example');
  let example = fs.readFileSync(examplePath, 'utf8');

  example = setLine(example, 'DATABASE_URL', databaseUrl(plan.database, plan.projectName));

  if (provider) {
    for (const [key, value] of Object.entries({ [provider.keyEnv]: '', ...provider.env })) {
      example = setLine(example, key, value);
    }
  }

  fs.writeFileSync(examplePath, example);

  let env = setLine(example, 'FROGBOT_SECRET', randomBytes(24).toString('hex'));

  if (provider && plan.apiKey) env = setLine(env, provider.keyEnv, plan.apiKey);

  fs.writeFileSync(path.join(dest, '.env'), env);
}
