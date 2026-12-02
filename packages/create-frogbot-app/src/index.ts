import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as p from '@clack/prompts';

import { applyAI, missingKeyWarning, removeAIFiles } from './lib/ai.js';
import { HELP, parseArgs } from './lib/args.js';
import { openConfig, saveConfig } from './lib/config.js';
import { applyDatabase } from './lib/db.js';
import { writeEnv } from './lib/env.js';
import { CliError } from './lib/errors.js';
import { generateFiles } from './lib/generate.js';
import { initializeGit } from './lib/git.js';
import { applyMeta } from './lib/meta.js';
import { applyPackageJson, type DatabaseDependencies } from './lib/package-json.js';
import {
  detectPackageManager,
  installDependencies,
  RUN_COMMANDS,
  writePnpmWorkspace,
} from './lib/package-manager.js';
import { applyReadme } from './lib/readme.js';
import { installSkill } from './lib/skill.js';
import { PromptCancelledError, resolvePlan } from './prompts.js';
import type { TemplateRegistryEntry } from './templates.js';
import type { AgentTarget, AIProvider, Database, PackageManager, ScaffoldPlan } from './types.js';

export { CliError } from './lib/errors.js';
export { detectPackageManager } from './lib/package-manager.js';
export type { PackageManager } from './types.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

interface ScaffoldOptions {
  agents?: AgentTarget[];
  ai?: AIProvider;
  apiKey?: string;
  database?: Database;
  dest: string;
  packageManager?: PackageManager;
  projectName: string;
  template: TemplateRegistryEntry;
  templateDir?: string;
}

function readVersion(): string {
  const pkg = JSON.parse(fs.readFileSync(path.join(dirname, '..', 'package.json'), 'utf8')) as {
    version: string;
  };

  return pkg.version;
}

function readDatabaseDependencies(): DatabaseDependencies {
  const file = path.join(dirname, 'database-dependencies.json');

  return fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, 'utf8')) as DatabaseDependencies)
    : {};
}

interface TemplateOptions {
  ai: AIProvider;
  apiKey?: string;
  database: Database;
  databaseDependencies: DatabaseDependencies;
  projectName: string;
  template: TemplateRegistryEntry;
  version: string;
}

/** Turns a copied template into the chosen app: config, package.json and env files. */
export function applyTemplate(dest: string, options: TemplateOptions): void {
  const config = openConfig(dest);

  applyDatabase(config, options.database);
  applyAI(config, options.ai, options.template);
  applyMeta(config, options.projectName);
  saveConfig(config);

  if (options.ai === 'none') removeAIFiles(dest, options.template.aiPaths);

  applyPackageJson(
    dest,
    options.projectName,
    options.database,
    options.version,
    options.databaseDependencies,
  );

  writeEnv(dest, options);
}

export function scaffold(options: ScaffoldOptions): void {
  const packageManager = options.packageManager ?? detectPackageManager();
  const database = options.database ?? options.template.defaultDatabase;
  const ai = options.ai ?? options.template.ai?.default ?? 'none';

  if (options.template.ai && !(ai !== 'none' && ai in options.template.ai.defaultModels)) {
    throw new CliError(
      ai === 'none'
        ? `The ${options.template.name} template needs an AI provider.`
        : `The ${options.template.name} template doesn't support the ${ai} provider.`,
    );
  }

  if (fs.existsSync(options.dest)) {
    throw new CliError(`Directory "${options.projectName}" already exists.`);
  }

  fs.cpSync(
    options.templateDir ?? path.join(dirname, 'templates', options.template.dir),
    options.dest,
    {
      recursive: true,
    },
  );

  const gitignore = path.join(options.dest, 'gitignore');

  if (fs.existsSync(gitignore)) fs.renameSync(gitignore, path.join(options.dest, '.gitignore'));

  applyTemplate(options.dest, {
    ai,
    apiKey: options.apiKey,
    database,
    databaseDependencies: readDatabaseDependencies(),
    projectName: options.projectName,
    template: options.template,
    version: readVersion(),
  });

  applyReadme(options.dest, { ai, packageManager });
  writePnpmWorkspace(options.dest, packageManager);
}

function scaffoldPlan(plan: ScaffoldPlan): boolean {
  scaffold({
    agents: plan.agents,
    ai: plan.ai,
    apiKey: plan.apiKey,
    database: plan.database,
    dest: plan.dest,
    packageManager: plan.packageManager,
    projectName: plan.projectName,
    template: plan.template,
  });

  return installSkill(plan.dest, path.join(dirname, 'skills', 'frogbot'), plan.agents);
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const args = parseArgs(argv);

  if (args.help) {
    process.stdout.write(HELP);

    return;
  }

  p.intro('Create a FrogBot app');

  let plan: ScaffoldPlan;

  try {
    plan = await resolvePlan({
      args,
      cwd: process.cwd(),
      detectedPackageManager: detectPackageManager(),
      tty: Boolean(process.stdin.isTTY),
    });
  } catch (error) {
    if (error instanceof PromptCancelledError) return;

    throw error;
  }

  const skillInstalled = scaffoldPlan(plan);

  if (!skillInstalled) {
    p.log.warn('FrogBot skill is not bundled in this build; run npx skills add frogbotai/frogbot.');
  }

  if (plan.install) {
    p.log.step(`Installing dependencies with ${plan.packageManager}...`);

    if (!installDependencies(plan.dest, plan.packageManager)) {
      const git = plan.git ? ' Git was not initialized.' : '';

      throw new CliError(
        `${plan.packageManager} install failed.${git} Fix the error above, then run ${plan.packageManager} install in ${plan.projectName}.`,
      );
    }
  }

  if (plan.install && !generateFiles(plan.dest)) {
    p.log.warn(
      'Could not generate types and the import map. Run frogbot generate:types and frogbot generate:importmap in the project.',
    );
  }

  if (plan.git && !initializeGit(plan.dest)) {
    p.log.warn('Could not initialize git. The project is still ready.');
  }

  const keyWarning = missingKeyWarning(plan, process.env);

  if (keyWarning) p.log.warn(keyWarning);

  const providerDocs =
    plan.ai === 'none'
      ? 'https://docs.frogbot.ai/ai/overview'
      : 'https://docs.frogbot.ai/ai/providers';

  p.outro(
    `Created ${plan.projectName}.\n\n  cd ${plan.projectName}\n  ${RUN_COMMANDS[plan.packageManager]} dev\n\n  http://localhost:3000\n  https://docs.frogbot.ai/database/${plan.database}\n  ${providerDocs}`,
  );
}
