import type { AgentConfig } from 'frogbot';
import { codingTools, todoTools } from 'frogbot/tools';

import { github, playground } from '../environments';
import { startTasks } from '../tasks/tool';
import { showChanges, showPreview } from '../workspace/tools';

const instructions = `You are a coding agent. You work in your own VM, which holds a git repo in its working directory.

- Look at the code before you change it, and run the tests before you say it works.
- To show a web app, start its dev server in the background with bash, then call show_preview with its port.
- After you change files, call show_changes once, at the end.
- Keep replies short: what changed and what you checked.`;

export const coder: AgentConfig = {
  slug: 'coder',
  profile: {
    name: 'Coder',
    description: 'Builds things in a small VM of its own.',
    starters: [
      'Run the app and show me a preview',
      'Fix the TODO in this repo, with a test',
      'Add a dark mode toggle to the todo page and show me',
      'Start three tasks: due dates, a delete button, and a search box',
    ],
  },
  environment: playground.name,
  instructions: `${instructions}
- When the person asks for several separate things, or asks you to start tasks, call start_tasks. Each task goes to a worker with a fresh VM and its own copy of the repo.`,
  tools: [...codingTools(), ...todoTools, showChanges, showPreview, startTasks],
};

export const githubCoder: AgentConfig | undefined = github && {
  slug: 'github',
  profile: {
    name: 'GitHub coder',
    description: 'Works on your repo and pushes a branch.',
  },
  environment: github.name,
  instructions: `${instructions}
- Commit on a new branch and push it. Never push to the default branch.`,
  tools: [...codingTools(), ...todoTools, showChanges, showPreview],
};
