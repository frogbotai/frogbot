# FrogBot Asana Template

<!-- ai -->

A task tracker that works like Asana: projects, tasks with keys such as `WEB-12` on a list, on a
board grouped by status and on a timeline from start to due date, an `assistant` agent that knows
the layout, and a **Seed your database** button that loads sample data. It runs on SQLite,
PostgreSQL or MongoDB. No Docker is required.

<!-- /ai -->
<!-- no-ai -->

A task tracker that works like Asana: projects, tasks with keys such as `WEB-12` on a list, on a
board grouped by status and on a timeline from start to due date, and a **Seed your database**
button that loads sample data. It runs on SQLite, PostgreSQL or MongoDB. No Docker is required.

<!-- /no-ai -->

## The task panel

Click a task to open it in the side panel, laid out like Asana's:

- **Mark complete** at the top. As in Asana, completing a task leaves its status alone; add a
  `beforeChange` hook if you want completing to move it to Done.
- The assignee, due date, project and status as label and value rows, set by
  `admin.panel.properties`.
- **Subtasks**, a join on each task's `parent`. Click one to open it in the same panel, with a back
  link to its parent, or press **+** to add one. A subtask takes its parent's project.
- **Attachments**, files uploaded to the task.
- **Comments** and **Activity** tabs, with the comment box pinned to the bottom of the panel by
  `CommentBoxFooter` from `@frogbotai/plugin-comments`.

All of it is collection config in `src/collections/Tasks.ts`; the template adds no panel code.

Deleting a task from the panel's **⋯** menu moves it to the **Trash** tab at once, with **Undo** in
the toast. Admins and managers restore it or delete it for good from the Trash tab. Tasks set
`trash: true`; projects have no trash, so deleting one asks first and can't be undone.

Trash keeps a `deletedAt` column in the `tasks` table. If your app was created before the template had
trash, `frogbot dev` adds the column by itself; a production PostgreSQL or SQLite database needs
`npx frogbot migrate:create`, then `npx frogbot migrate`. MongoDB needs nothing.

## Quick Start

`create-frogbot-app` already wrote a `.env` with a generated `FROGBOT_SECRET`.

<!-- ai -->

If you picked an AI provider and entered an API key, it is in `.env` too; otherwise set it there
(for example `OPENAI_API_KEY=...`) before you start the app.

<!-- /ai -->

FrogBot commands load `.env`, `.env.local`, and mode-specific `.env*` files with Next.js
precedence. Existing shell variables take priority.

Start the dev server. Any package manager works — npm, pnpm, yarn, or bun.

```bash
npm run dev
```

If you created the project with `--no-install`, run `npm install` first. On pnpm 10.26 or newer,
the generated `pnpm-workspace.yaml` pre-approves the dependency build scripts this project needs.

Then open [http://localhost:3000](http://localhost:3000) and create your admin account.

## Sample data

While the app has no projects, the dashboard shows a **Seed your database** panel. Its button
calls `POST /api/seed`, which adds three projects with tasks, every task assigned to you, and
subtasks, an attachment and two comments on "Design the pricing page". It
creates no user and deletes nothing: once a project exists, the panel hides and the endpoint
answers `409`. To start over locally, delete the database.

The seed is plain code in `src/seed/index.ts`; edit it to change the sample data.

## Roles

Every user has a role, set in the **Roles** field of their user record. The first account, the one
you create on an empty app, is an admin. Users an admin adds are members unless the admin picks
another role.

| Role    | Can                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin   | Everything, and the only role that adds, removes or changes the role of users                                                                                             |
| Manager | Create, edit and delete projects and tasks, and read the audit log                                                                                                        |
| Member  | Read projects and tasks, create tasks, which are assigned to them, and edit only tasks assigned to them. Only admins and managers reassign a task. Members delete nothing |

Everyone can edit their own name, email and password.

Files follow [Drive](https://docs.frogbot.ai/plugins/drive): each person owns what they upload.
Everyone signed in can view a new upload, so teammates can open task attachments, unless it goes
into a folder: then it's shared with whoever the folder is. The owner changes that from the Drive
page, sharing with a person or everyone. Admins get no bypass.

<!-- ai -->

Only admins set a user's AI budget and models.

<!-- /ai -->

The rules are in `src/roles.ts`; change them there.

## Import a CSV

Open projects or tasks, then choose **Import Projects** or **Import Tasks** from the **⋮** menu
beside **Create New**. Pick a CSV, such as an export from Asana, Airtable or
a spreadsheet, and match each column to a field. A task's project column links to a project by
name. **Create missing** adds the projects that don't exist yet, but only for admins and managers,
because members can't create projects. The preview shows each row before you start, and the import
runs as you, so your role's rules apply. **Export** in the same place downloads a CSV or JSON file.

See [Import and export](https://docs.frogbot.ai/plugins/import-export) for the details.

## Audit log

Every create, update and delete in the app is saved to **Audit Logs**, with who made it, when, and
which fields changed. Admins and managers can read it; nobody can edit it.

## Project layout

| Path                            | Description                                                      |
| ------------------------------- | ---------------------------------------------------------------- |
| `src/frogbot.config.ts`         | Your FrogBot config — collections, plugins and settings          |
| `src/collections/Projects.ts`   | Projects, each with a key such as `WEB`                          |
| `src/collections/Tasks.ts`      | Tasks with numbered keys, a list, a board and a timeline         |
| `src/hooks/tasks.ts`            | Gives subtasks their parent's project; moves subtasks with it    |
| `src/roles.ts`                  | The roles and who can do what                                    |
| `src/importExport.ts`           | Which collections import and export, and who deletes a run       |
| `src/seed/`                     | The sample data and the `POST /api/seed` endpoint                |
| `src/components/SeedPanel.tsx`  | The dashboard panel, shown while the app has no projects         |
| `src/components/SeedButton.tsx` | The panel's seed button                                          |
| `src/app/(frogbot)/`            | Admin panel + API routes (owned by FrogBot, safe to leave alone) |
| `src/app/(frogbot)/api/health/` | Health check, `GET /api/health`, for hosting                     |
| `src/frogbot-types.ts`          | Generated types (the `generate:types` script)                    |

<!-- ai -->

`src/agents/` holds the `assistant` agent.

<!-- /ai -->

## Next steps

- Add fields to tasks, such as a priority select, and show them on the board with
  `defaultFields`.
- Add a role, such as a read-only `viewer`, in `src/roles.ts`.
- Put it online with `npx frogbot deploy`, or run the included `Dockerfile` anywhere; see [Deployment](https://docs.frogbot.ai/deployment/overview).

<!-- no-ai -->

## Add an AI provider

This app was created with `--ai none`, so it has no agents or AI configuration. Follow the
[AI overview](https://docs.frogbot.ai/ai/overview) when you are ready to add one.

<!-- /no-ai -->

## Scripts

| Script               | Description                                        |
| -------------------- | -------------------------------------------------- |
| `dev`                | Start the Next.js dev server (`frogbot dev`)       |
| `build`              | Production build (`next build`)                    |
| `start`              | Serve the production build (`frogbot start`)       |
| `generate:types`     | Regenerate `src/frogbot-types.ts` from this config |
| `generate:importmap` | Regenerate `src/app/(frogbot)/importMap.js`        |
| `typecheck`          | Type-check the project                             |
