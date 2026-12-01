import { relative } from 'node:path';
import { parseArgs } from 'node:util';

import { collectionsWithoutIcon } from '../admin/icons.js';
import { describeDeprecatedModel, findDeprecatedModels } from '../ai/deprecations.js';
import { ConfigIssueError } from '../config/issue.js';
import { loadConfig, resolveConfigDir } from '../config/load.js';
import { writeGeneratedTypes } from '../typegen/index.js';
import { formatCliError } from './formatCliError.js';
import { generateImportMap } from './generateImportMap/index.js';
import { logToStderr } from './json.js';
import {
  checkNextAdvisories,
  describeNextAdvisories,
  installedNextVersion,
} from './nextAdvisories.js';

type CheckIssue = { code: string; path?: string; message: string };

type CheckResult = { issues: CheckIssue[]; warnings: CheckIssue[] };

const prefix = '[frogbot] ';

const iconDocs = 'https://docs.frogbot.ai/admin/admin-navigation#collection-icons-and-placement';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function stripPrefix(message: string): string {
  return message.startsWith(prefix) ? message.slice(prefix.length) : message;
}

function findIssueError(error: unknown): ConfigIssueError | undefined {
  const seen = new Set<unknown>();

  for (let cause = error; cause instanceof Error && !seen.has(cause); cause = cause.cause) {
    if (cause instanceof ConfigIssueError) return cause;

    seen.add(cause);
  }

  return undefined;
}

async function collectIssues(cwd: string): Promise<CheckResult> {
  try {
    return await findIssues(cwd);
  } catch (error) {
    const issue = findIssueError(error);

    return {
      issues: [
        issue
          ? { code: issue.code, path: issue.path, message: stripPrefix(issue.message) }
          : { code: 'CONFIG_INVALID', message: stripPrefix(formatCliError(error)) },
      ],
      warnings: [],
    };
  }
}

async function findIssues(cwd: string): Promise<CheckResult> {
  const config = await loadConfig({ cwd, mode: 'runtime' });
  const payloadConfig = await config._internal.payloadConfig;
  const issues: CheckIssue[] = [];
  const types = await writeGeneratedTypes(config, resolveConfigDir(cwd) ?? cwd, { dryRun: true });

  if (types.changed) {
    issues.push({
      code: 'TYPES_STALE',
      path: relative(cwd, types.outputPath),
      message: 'out of date; run `frogbot generate:types`',
    });
  }

  if (config.admin?.importMap?.autoGenerate !== false) {
    const importMap = await generateImportMap(payloadConfig, {
      dryRun: true,
      ignoreResolveError: true,
    });

    if (importMap?.changed) {
      issues.push({
        code: 'IMPORT_MAP_STALE',
        path: relative(cwd, importMap.outputPath),
        message: 'out of date; run `frogbot generate:importmap`',
      });
    }
  }

  const warnings = [
    ...collectionsWithoutIcon(payloadConfig.collections).map((slug) => ({
      code: 'MISSING_ICON',
      path: `collections.${slug}`,
      message: `no admin.icon, so the sidebar shows a folder; pick one: ${iconDocs}`,
    })),
    ...findDeprecatedModels(config).map((use) => ({
      code: 'MODEL_DEPRECATED',
      path: use.path,
      message: describeDeprecatedModel(use),
    })),
  ];

  return { issues, warnings };
}

async function nextAdvisoryWarnings(
  cwd: string,
  fetch: typeof globalThis.fetch | undefined,
): Promise<CheckIssue[]> {
  const version = installedNextVersion(cwd);

  if (!version) return [];

  try {
    const report = await checkNextAdvisories({ fetch, version });
    const message = report && describeNextAdvisories(report, cwd);

    return message ? [{ code: 'NEXT_ADVISORY', path: 'package.json', message }] : [];
  } catch {
    return [];
  }
}

/** Options for {@link check}; tests pass their own `fetch` for npm. */
export type CheckDeps = { fetch?: typeof globalThis.fetch };

/**
 * Loads the config as the running app does, with no server or database, and reports what's wrong.
 * It also asks npm about the installed `next` and warns when it has a security advisory.
 */
export async function check(args: string[] = [], { fetch }: CheckDeps = {}): Promise<void> {
  const { values } = parseArgs({ args, options: { json: { type: 'boolean' } } });
  const restore = values.json ? logToStderr() : () => undefined;
  const cwd = process.cwd();
  const advisories = nextAdvisoryWarnings(cwd, fetch);
  let result: CheckResult;

  try {
    result = await collectIssues(cwd);
  } finally {
    restore();
  }

  const { issues } = result;
  const warnings = [...result.warnings, ...(await advisories)];
  const withWarnings = warnings.length ? { warnings } : {};

  if (issues.length) process.exitCode = 1;

  if (values.json) {
    const output = issues.length
      ? {
          command: 'check',
          success: false,
          error: {
            code: 'CHECK_FAILED',
            message: `${plural(issues.length, 'issue')} found`,
            issues,
          },
          ...withWarnings,
        }
      : { command: 'check', success: true, ...withWarnings };

    process.stdout.write(`${JSON.stringify(output)}\n`);

    return;
  }

  for (const { code, path, message } of warnings) {
    console.error(`${prefix}warning ${code} ${path}: ${message}`);
  }

  if (!issues.length) {
    console.log(
      `[frogbot] check passed${warnings.length ? ` with ${plural(warnings.length, 'warning')}` : ''}. Not checked: TypeScript (run your typecheck script) and migrations (run \`frogbot migrate:status\`).`,
    );

    return;
  }

  for (const { code, path, message } of issues) {
    console.error(`${prefix}${code} ${path ? `${path}: ` : ''}${message}`);
  }

  console.error(`${prefix}${plural(issues.length, 'issue')} found`);
}
