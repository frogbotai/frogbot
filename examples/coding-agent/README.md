# FrogBot Example: Coding Agent

A coding agent that works in its own small VM. You watch its changes and the running app beside the chat, and hand it tasks that other agents do side by side, each in a VM of its own.

It runs on your computer with [smolvm](https://github.com/smol-machines/smolvm) and an OpenAI key. A tiny todo app is built in, so you don't need a repo or a GitHub token.

## Quick Start

```bash
brew install smol-machines/tap/smolvm
git clone https://github.com/frogbotai/frogbot && cd frogbot/examples/coding-agent
node demo.mjs
```

The first run stops and asks for your `OPENAI_API_KEY` in `.env`. Run it again and it installs, builds, starts smolvm if it isn't running, and starts the app on [http://localhost:3000](http://localhost:3000). Stop it with Ctrl+C.

## Click Through It

| Do this                                                                    | Look for                                                                                                                         |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Open **Coder** and pick **Run the app and show me a preview**              | The first message takes longer, because the VM is made and set up. The todo app opens beside the chat, and it works: add a todo. |
| Ask **Fix the TODO in this repo, with a test**                             | Each step shows as it runs. **Open changes** shows the diff.                                                                     |
| Click **VM running** at the top right, then **Stop VM**                    | The VM stops. Send another message and it starts again with the files still there.                                               |
| Open **Tasks** in a second window, then ask Coder to **Start three tasks** | Three cards move from **Queued** to **Working** to **Done**, each saying what its agent is doing.                                |
| Open a finished task, then **Open the worker's chat**                      | The whole run, in a normal chat. Ask it to show its changes or a preview.                                                        |
| Press **New task** on the board                                            | The same thing without a chat.                                                                                                   |
| Move a chat to the trash                                                   | Its VM stops. Deleting the chat for good warns about work that was never pushed.                                                 |

A task's chat shows its steps when the task is finished, not while it runs.

## Try Your Own Repo

Set `GITHUB_REPO` (its `https://` address) and `GITHUB_TOKEN` (a fine-grained token with **Contents: read and write** on that repo only) in `.env`, then restart. A **GitHub coder** agent appears that works on the repo and pushes a branch. The token never enters the VM.

## Make It Yours

Everything on screen is app code on FrogBot's public API, so change what you like. The page updates when you save.

| To change                                       | Edit                                                             |
| ----------------------------------------------- | ---------------------------------------------------------------- |
| VM image, size, setup, network                  | [`src/environments.ts`](./src/environments.ts)                   |
| The agents, their tools and the starter prompts | [`src/agents/`](./src/agents)                                    |
| The board and what a task holds                 | [`src/collections/Tasks.ts`](./src/collections/Tasks.ts)         |
| How a task runs                                 | [`src/tasks/job.ts`](./src/tasks/job.ts)                         |
| The changes, preview, task and VM views         | [`src/components/`](./src/components)                            |
| Their look                                      | [`src/components/workspace.css`](./src/components/workspace.css) |

The pieces it uses:

- `environmentsPlugin` says what a VM starts from, and an agent's `environment` picks one.
- `codingTools()` lets the agent run commands and read, write and search files in its chat's VM.
- A tool with a `component` and `panel: 'auto'` draws its result beside the chat. That is all **Changes** and **Preview** are.
- `admin.components.actions` puts the VM button in the top bar.
- A collection hook queues a job, and the job calls `frogbot.agents.worker.generate`. That is all a background task is.

Run `pnpm generate:importmap` after you add or move a component. Docs: [VMs](https://docs.frogbot.ai/vm/overview), [Environments](https://docs.frogbot.ai/vm/environments), [Coding tools](https://docs.frogbot.ai/agents/coding-tools).
