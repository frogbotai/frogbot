# FrogBot Agency Template

<!-- ai -->

An app for a small studio that does client work: projects, tasks, meetings, clients and contacts,
deals, time, invoices and playbooks, each on the view that suits it, with roles, a Drive, comments,
notifications and an assistant that knows the studio's work. A **Load sample records** button fills it with the work of Pondside
Studio. It runs on SQLite, PostgreSQL or MongoDB. No Docker is required.

<!-- /ai -->
<!-- no-ai -->

An app for a small studio that does client work: projects, tasks, meetings, clients and contacts,
deals, time, invoices and playbooks, each on the view that suits it, with roles, a Drive, comments
and notifications. A **Load sample records** button fills it with the work of Pondside Studio. It
runs on SQLite, PostgreSQL or MongoDB. No Docker is required.

<!-- /no-ai -->

## Quick Start

`create-frogbot-app` already wrote a `.env` with a generated `FROGBOT_SECRET`.

<!-- ai -->

If you picked an AI provider and entered an API key, it is in `.env` too; otherwise set it there
(for example `OPENAI_API_KEY=...`) before you start the chat. Everything else works without a key.

<!-- /ai -->

FrogBot commands load `.env`, `.env.local`, and mode-specific `.env*` files with Next.js
precedence. Existing shell variables take priority.

Start the dev server. Any package manager works: npm, pnpm, yarn or bun.

```bash
npm run dev
```

If you created the project with `--no-install`, run `npm install` first. On pnpm 10.26 or newer,
the generated `pnpm-workspace.yaml` pre-approves the dependency build scripts this project needs.

Open [http://localhost:3000](http://localhost:3000), create your admin account, and press **Load
sample records** on Home.

## What's in it

| Group   | Collection | Opens on                                                                                     |
| ------- | ---------- | -------------------------------------------------------------------------------------------- |
| Work    | Projects   | A gallery of covers; also a list with budget totals, a board by status, a timeline by client |
| Work    | Tasks      | A list grouped by status; also a board, a board by person, a timeline and a calendar         |
| Work    | Meetings   | A week calendar with work hours; also a list                                                 |
| Clients | Clients    | A list; also a logo gallery and a board by lifecycle                                         |
| Clients | Contacts   | A list                                                                                       |
| Clients | Deals      | A board by stage with each column's total and its own card; also a list                      |
| Billing | Time       | A list grouped by project with hours totals, edited in place                                 |
| Billing | Invoices   | A list grouped by status; also a board with totals and a Revenue tab                         |
| Team    | Updates    | Project status posts, newest first, with drafts                                              |
| Team    | Playbooks  | How-to pages with drafts and search over their text                                          |

A few fields fill in themselves:

- An invoice's reference, such as `INV-0007`, and its total, from its lines' hours and rates.
- A time entry's person: whoever logs it.
- A subtask's project: its parent's. Moving a task moves its subtasks.

Home (`src/components/home/`) shows each person their open tasks and hours this week, their tasks,
the projects and today's meetings. Admins and managers also see unpaid invoices, the open pipeline
and the invoices to chase. The Revenue tab on Invoices (`src/components/revenue/`) charts what was
billed and paid, and splits it by client.

Three rules run by themselves. Change them in `src/hooks/rules.ts` and `src/jobs/markOverdue.ts`:

- Assigning a task notifies the new assignee, unless you assigned it to yourself.
- Publishing an update for the first time sets the project's health to the update's, and notifies
  the project's lead and members. Publishing it again after an edit does neither.
- Every day at 6 AM, sent invoices past their due date become Overdue, and each client's owner is
  notified if they are an admin or a manager.

Click a task to open it in the side panel, with **Mark complete**, subtasks, attachments, and
**Comments** and **Activity** tabs.

<!-- ai -->

## The assistant

The chat opens on the **Assistant**. It answers from the studio's records and does the everyday jobs
with the signed-in person's own access, so a member never sees deal or invoice money through it.

| Ask                                            | Tool              | Who              |
| ---------------------------------------------- | ----------------- | ---------------- |
| "What's on my plate this week?"                | `my_week`         | Everyone         |
| "How is the Freight portal going?"             | `project_summary` | Everyone         |
| "Add a task to the website project for Friday" | `create_task`     | Everyone         |
| "Log 2 hours on the website project"           | `log_time`        | Everyone         |
| "Draft an invoice for Kestrel Freight"         | `draft_invoice`   | Admins, managers |

- `draft_invoice` bills unbilled, billable time at the client's **Hourly rate**, and asks you to
  approve the client, hours and total first.
- It searches playbooks, tasks and clients, and a cited record opens beside the chat.
- It remembers. Everyone reads the studio's shared memories; only admins and managers change them.
  The sample records add three.
- Set `BRAVE_API_KEY` in `.env` to add deep research on the web.
- **API keys** and MCP are on, so Claude Code or another MCP client can work with the app's records.

The agent is in `src/agents/assistant.ts` and its tools in `src/agents/tools/`.

<!-- /ai -->

## Sample records

While none of the template's collections has a record, Home shows a **Load sample records** panel.
Its button calls `POST /api/seed`, which fills the workspace of Pondside Studio around today: you
and five teammates, eight clients with logos and contacts, ten projects with covers, about ninety
tasks, a month of meetings, deals, invoices, time entries, updates, playbooks, a Drive with sample
files and three unread notifications.

- It only adds. Once any of its collections has a record, even in the trash, the panel hides and
  the endpoint answers `409`.
- The teammates use `@example.com` emails and random passwords, so nobody can sign in as them.
  Delete them when you invite your own team.
- If loading fails partway, it deletes what it added, so you can press the button again.
- It works on a deployed app too. To start over locally, delete the database.

The seed is plain code in `src/seed/`; edit it to change the sample records.

## Roles

Every user has a role, set in the **Roles** field of their user record. The first account, the one
you create on an empty app, is an admin. Users an admin adds are members unless the admin picks
another role.

| Role    | Can                                                                                                                                                                           |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin   | Everything, and the only role that adds, removes or changes the role of users                                                                                                 |
| Manager | Everything in the app, including deals and invoices; sets who logged a time entry and its invoice; reads the audit log                                                        |
| Member  | Reads and edits projects, tasks, meetings, clients, updates and playbooks. Can't see deals or invoices. Logs, edits and deletes only their own time, and deletes nothing else |

Everyone can edit their own name, photo, email and password.

Files follow [Drive](https://docs.frogbot.ai/plugins/drive): each person owns what they upload.
Everyone signed in can view a new upload, so teammates can open task attachments, unless it goes
into a folder: then it's shared with whoever the folder is. The owner changes that from the Drive
page.

<!-- ai -->

Only admins set a user's AI budget and models.

<!-- /ai -->

The rules are in `src/roles.ts`; change them there.

## Import a CSV

Open a collection, then choose **Import** from the **⋮** menu beside **Create New**. Pick a CSV,
such as an export from another tool or a spreadsheet, and match each column to a field. The import
runs as you, so your role's rules apply. **Export** in the same place downloads a CSV or JSON file.
See [Import and export](https://docs.frogbot.ai/plugins/import-export).

## Sign-in, email and payments

Three pieces turn on when you set their keys in `.env`, and restart. With none set, the app runs as
it is: no Google button, no email, no pay links. The code is in `src/launch/`.

| Keys                                       | What turns on                                                                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | **Continue with Google** on the sign-in page. It signs in people already in the app, matched by email; it doesn't let strangers sign up.                                  |
| `RESEND_API_KEY`                           | Email through [Resend](https://resend.com): every notification goes to its person too, and an invoice marked **Sent** goes to the client's billing email.                 |
| `STRIPE_SECRET_KEY`                        | A **Pay link** on each sent invoice: a Stripe page where the client pays the total by card, once. A changed total gets a new link; a paid or void invoice loses its link. |
| `STRIPE_WEBHOOK_SECRET`                    | Paying through the link marks the invoice **Paid**, dated that day.                                                                                                       |

- **Google**: create an OAuth client (type _Web application_) in Google Cloud and add the redirect
  URI `http://localhost:3000/api/users/sign-in/google/callback`, or your app's address in place of
  `http://localhost:3000`.
- **Email**: set `SERVER_URL` to the app's public address, such as `https://studio.example.com`,
  so emails link into the app; without it they carry no app link. Mail comes from `EMAIL_FROM`, as `EMAIL_FROM_NAME` (default "Pondside Studio"). The
  default sender, `onboarding@resend.dev`, only delivers to your own Resend account's address;
  [verify a domain](https://resend.com/docs/dashboard/domains/introduction) to email clients.
- **Stripe**: use a test key (`sk_test_...`) to try it. To mark invoices paid locally, run
  `stripe listen --forward-to localhost:3000/api/stripe/webhooks` with the
  [Stripe CLI](https://docs.stripe.com/stripe-cli) and set the `whsec_...` secret it prints. When
  deployed, add a webhook endpoint at `https://<your app>/api/stripe/webhooks` for
  `checkout.session.completed` and `checkout.session.async_payment_succeeded`.

Sample records never send mail or make pay links.

## Project layout

| Path                            | Description                                                        |
| ------------------------------- | ------------------------------------------------------------------ |
| `src/frogbot.config.ts`         | Your FrogBot config: collections, plugins and settings             |
| `src/collections/`              | One file per collection, with its fields and views                 |
| `src/hooks/`                    | Invoice references and totals, playbook search text, subtask moves |
| `src/components/`               | Board column totals and the sample records panel                   |
| `src/launch/`                   | Google sign-in, email and Stripe pay links, each on with its keys  |
| `src/roles.ts`                  | The roles and who can do what                                      |
| `src/importExport.ts`           | Which collections import and export                                |
| `src/seed/`                     | The sample records, their images and files, and `POST /api/seed`   |
| `src/app/(frogbot)/`            | Admin panel and API routes (owned by FrogBot, safe to leave alone) |
| `src/app/(frogbot)/api/health/` | Health check, `GET /api/health`, for hosting                       |
| `src/frogbot-types.ts`          | Generated types (the `generate:types` script)                      |

## Next steps

- Add a field, such as a project's contract type, and show it on a card with `defaultFields`.
- Add a role, such as a read-only `client`, in `src/roles.ts`.
- Put it online with `npx frogbot deploy`, or run the included `Dockerfile` anywhere; see
  [Deployment](https://docs.frogbot.ai/deployment/overview).

<!-- no-ai -->

## Add an AI provider

This app was created with `--ai none`, so it has no chat or AI configuration. Follow the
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
