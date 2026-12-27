import type { AgentConfig } from 'frogbot';
import { codingTools } from 'frogbot/tools';

import { playground } from '../environments';
import { reportActivity } from '../tasks/activity';
import { showChanges, showPreview } from '../workspace/tools';

export const worker: AgentConfig = {
  slug: 'worker',
  profile: {
    name: 'Worker',
    description: 'Does one task from the Tasks board in a VM of its own.',
  },
  environment: playground.name,
  instructions: `You do one coding task on your own, in a VM that holds a git repo in its working directory. Nobody answers questions, so make a sensible choice and say what you chose.

- Look at the code first. Make the change, add a test and run the tests.
- Commit on a new branch and push it to origin.
- End with two or three plain sentences: what changed, what you checked, and the branch.`,
  tools: [...codingTools().map(reportActivity), showChanges, showPreview],
};
