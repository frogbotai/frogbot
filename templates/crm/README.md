# FrogBot CRM Template

A basic CRM for a small sales team: companies with logos, contacts, a deals pipeline from lead to
won or lost, a calendar of calls, meetings and demos, and tasks. Every collection opens in the views
that suit it, such as a board, a list or a calendar.

<!-- ai -->

An `assistant` agent knows the layout, and a **Load sample data** panel fills an empty CRM so you
can see each view. It runs on SQLite, PostgreSQL or MongoDB. No Docker is required.

<!-- /ai -->
<!-- no-ai -->

A **Load sample data** panel fills an empty CRM so you can see each view. It runs on SQLite,
PostgreSQL or MongoDB. No Docker is required.

<!-- /no-ai -->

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

## Views

| Collection | Views                                                                           |
| ---------- | ------------------------------------------------------------------------------- |
| Companies  | A list, and a board by lifecycle with each company's logo on its card           |
| Contacts   | A list                                                                          |
| Deals      | A board by stage, from lead to won or lost, with each stage's total, and a list |
| Activities | A calendar of calls, meetings, demos and events, and a list                     |
| Tasks      | A list, a board by status, and a calendar by due date                           |

Each collection's views are in its file in `src/collections/`, under `admin.views`.

Each deals board column header shows the stage's count and the sum of its deals' amounts, such as
"Proposal 3 · $48,000.00". The board's `ColumnHeader` is
`src/components/PipelineHeader.tsx`, which adds a `ColumnTotal` summing `amount`. See
[Column headers](https://docs.frogbot.ai/admin/collection-board#column-headers) to total another
field.

Deals and tasks set `trash: true`: deleting one moves it to its collection's **Trash** tab at
once, with **Undo** in the toast, and admins and managers restore it or delete it for good from
there. Companies, contacts and activities have no trash, so deleting one asks first and can't be
undone.

Trash keeps a `deletedAt` column in the `deals` and `tasks` tables. If your app was created before the template had
trash, `frogbot dev` adds the column by itself; a production PostgreSQL or SQLite database needs
`npx frogbot migrate:create`, then `npx frogbot migrate`. MongoDB needs nothing.

## Sample data

While the CRM is empty, the dashboard shows a **Load sample data** panel. Its button calls
`POST /api/seed`, which adds eight fictional companies with logos, their contacts and deals, a
week of activities around today, and a few tasks. Everything is assigned to you.

- It only adds. Once companies, contacts, deals, activities or tasks has a record, even in the
  trash, the panel hides and the endpoint answers `409`.
- It creates no login and never deletes anything.
- It works on a deployed app too.

To remove the sample data, delete its records in the admin panel. To remove the feature, delete
`src/seed/`, `src/components/SeedPanel.tsx` and `src/components/SeedButton.tsx`, then remove
`seedEndpoint()` and the `SeedPanel` entry from `src/frogbot.config.ts` and run
`npm run generate:importmap`.

## Roles

Every user has a role, set in the **Roles** field of their user record. The first account, the one
you create on an empty app, is an admin. Users an admin adds are members unless the admin picks
another role.

| Role    | Can                                                                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin   | Everything, and the only role that adds, removes or changes the role of users                                                                                                                                             |
| Manager | Create, edit and delete any company, contact, deal, activity, task or media, and read the audit log                                                                                                                       |
| Member  | Read everything and create records. A member's new record is theirs (its owner, or a task's assignee), and they edit only their own. Only admins and managers change a record's owner or assignee. Members delete nothing |

Everyone can edit their own name, email and password.

<!-- ai -->

Only admins set a user's AI budget and models.

<!-- /ai -->

The rules are in `src/roles.ts`; change them there.

## Import a CSV

Open companies, contacts, deals, activities or tasks, then choose **Import** (for example
**Import Companies**) from the **⋮** menu beside **Create New**. Pick a CSV, such as an
export from Airtable, Salesforce or a spreadsheet, and match each column to a field. A column that
names a related record, such as a contact's company, links to it by name, and **Create missing**
adds the ones that don't exist yet. Import companies first, then contacts and deals. The preview
shows each row before you start, and the import runs as you, so your role's rules apply: a member's
imported rows are theirs. **Export** in the same place downloads a CSV or JSON file.

See [Import and export](https://docs.frogbot.ai/plugins/import-export) for the details.

## Audit log

Every create, update and delete in the app is saved to **Audit Logs**, with who made it, when, and
which fields changed. Admins and managers can read it; nobody can edit it.

## Project layout

| Path                                | Description                                                      |
| ----------------------------------- | ---------------------------------------------------------------- |
| `src/frogbot.config.ts`             | Your FrogBot config — collections, plugins and settings          |
| `src/collections/`                  | Companies, contacts, deals, activities, tasks, users and media   |
| `src/roles.ts`                      | The roles and who can do what                                    |
| `src/importExport.ts`               | Which collections import and export, and who deletes a run       |
| `src/seed/`                         | The sample data, its logos and the `POST /api/seed` endpoint     |
| `src/components/SeedPanel.tsx`      | The dashboard panel, shown while the CRM is empty                |
| `src/components/SeedButton.tsx`     | The panel's sample data button                                   |
| `src/components/PipelineHeader.tsx` | The deals board's column header, with the stage's total amount   |
| `src/app/(frogbot)/`                | Admin panel + API routes (owned by FrogBot, safe to leave alone) |
| `src/app/(frogbot)/api/health/`     | Health check, `GET /api/health`, for hosting                     |
| `src/frogbot-types.ts`              | Generated types (the `generate:types` script)                    |

<!-- ai -->

`src/agents/` holds the `assistant` agent.

<!-- /ai -->

## Next steps

- Add the stages your team uses to the deal `stage` select; the board gets a column for each.
- Add a role, such as a read-only `viewer`, in `src/roles.ts`.
- Put it online with `npx frogbot deploy`; see [Deploy to Dojo](https://docs.frogbot.ai/getting-started/cli#deploy-to-dojo).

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
