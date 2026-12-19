import { CliError } from './lib/errors.js';
import type { AIProvider, Database } from './types.js';

export interface TemplateRegistryEntry {
  /** Files and folders only used with an AI provider, relative to the app root; `--ai none` deletes them. */
  aiPaths: string[];
  /**
   * Set when the template can't run without AI and lists its own providers in its `ai` block. The CLI
   * offers only the providers in `defaultModels`, `--yes` picks `default`, and `--ai none` is refused.
   * The chosen provider only sets `ai.defaultModel`, so the providers and model lists stay as written.
   */
  ai?: {
    default: Exclude<AIProvider, 'none'>;
    defaultModels: Partial<Record<Exclude<AIProvider, 'none'>, string>>;
  };
  defaultDatabase: Database;
  description: string;
  dir: string;
  name: string;
  supportedDatabases: Database[];
}

export const TEMPLATES: TemplateRegistryEntry[] = [
  {
    aiPaths: ['src/agents'],
    defaultDatabase: 'sqlite',
    description: 'A minimal FrogBot app with authentication, agents, and the admin panel.',
    dir: 'blank',
    name: 'blank',
    supportedDatabases: ['sqlite', 'postgres', 'mongodb'],
  },
  {
    aiPaths: ['src/agents'],
    defaultDatabase: 'sqlite',
    description:
      "A client-services studio's app: projects, tasks, meetings, clients, deals, time, invoices and playbooks, on every kind of view, with sample records.",
    dir: 'agency',
    name: 'agency',
    supportedDatabases: ['sqlite', 'postgres', 'mongodb'],
  },
  {
    aiPaths: ['src/agents'],
    defaultDatabase: 'sqlite',
    description:
      'The Asana template: projects and tasks with subtasks, comments and activity, on a list, board and timeline, with sample data.',
    dir: 'asana',
    name: 'asana',
    supportedDatabases: ['sqlite', 'postgres', 'mongodb'],
  },
  {
    aiPaths: ['src/agents'],
    defaultDatabase: 'sqlite',
    description:
      'A CRM: companies, contacts, a deals pipeline, a calendar of activities and tasks, with sample data.',
    dir: 'crm',
    name: 'crm',
    supportedDatabases: ['sqlite', 'postgres', 'mongodb'],
  },
  {
    ai: {
      default: 'bedrock',
      defaultModels: {
        bedrock: 'bedrock/us.zai.glm-5.4',
        openai: 'openai/gpt-5.4-mini',
        anthropic: 'anthropic/claude-haiku-5-5',
      },
    },
    aiPaths: [],
    defaultDatabase: 'postgres',
    description:
      'An AI gateway for your team: one OpenAI- and Anthropic-compatible API, per-person API keys, budgets and usage. Admins add people.',
    dir: 'gateway',
    name: 'gateway',
    supportedDatabases: ['postgres'],
  },
];

export function getTemplate(name: string): TemplateRegistryEntry {
  const template = TEMPLATES.find((entry) => entry.name === name);

  if (!template) {
    throw new CliError(
      `Unknown template "${name}". Valid templates: ${TEMPLATES.map(({ name }) => name).join(', ')}.`,
    );
  }

  return template;
}
