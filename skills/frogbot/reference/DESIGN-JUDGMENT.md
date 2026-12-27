# Design judgment

Read this with [ADMIN-DESIGN.md](ADMIN-DESIGN.md). That file says how to build a screen: which field, which component, which token. This file says which screens this app needs, how to tune them with config before you write components, and what to leave alone when the app already has people using it.

Two apps should not come out the same. A lawn crew's job list, a photo library and a lab's sample register need different first screens, different views and different density. If you could swap this app's `admin.views` with another app's and nobody would notice, you haven't decided yet.

## 1. Name the shape of each collection's work

Decide per collection, not per app. One app often has two or three shapes: a clinic has a schedule (appointments), a queue (referrals to approve) and a register (patients).

| Shape                                                                                      | People mostly…                             | First view                                                    | Tune it with                                                                                                                                    | Usually leave out                              |
| ------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **Queue**: things move through stages (deals, hiring, approvals, support)                  | move one item to the next stage            | `board`, `groupBy` the stage                                  | `collapsed` for finished stages, `color` by priority, `components.ColumnHeader` with the column's total, `useAsDone`                            | calendar, unless dates drive the work          |
| **Schedule**: things happen at a time (appointments, bookings, shifts, classes)            | see what is on today or this week          | `calendar`, `start` and `end`                                 | `modes` cut to the ones used (`['week', 'day']`), `defaultMode`, `workHours`, `snap`, `defaultDuration`, `color` by type                        | board                                          |
| **Plan**: work spans weeks (projects, campaigns, productions, launches)                    | see what overlaps and what slips           | `timeline`, `groupBy` the owner or project                    | `modes`, `defaultMode: 'auto'`, `collapsed` for finished bands, `color` by status                                                               | gallery                                        |
| **Library**: the picture is the point (photos, videos, products, listings, recipes)        | look, then open one                        | `gallery`                                                     | `thumbnailFit`, `defaultFields` of one or two lines, `pagination.defaultLimit`; `upload` with `preview: 'large'` first in the form              | board, timeline                                |
| **Register**: rows people scan, compare, total or fix (inventory, samples, expenses, time) | find one row, compare columns, fix a value | `list`                                                        | `rowHeight: 'compact'`, `editable` for the columns people correct, `summary` for totals, `groupBy` when there is a natural split, `defaultSort` | gallery; a board of a field that isn't a stage |
| **Reading**: records are mostly text someone reads (briefs, AI reports, notes)             | read the newest, open one                  | `list`                                                        | `rowHeight: 'tall'` (two lines of text), `defaultSort: '-createdAt'`, `ReportView` in the record, `panel.width` wider                           | board, unless the text has a review stage      |
| **Reference**: a few records looked up now and then (clients, rooms, products sold)        | look one up                                | `list`, or `gallery` when each has a logo or photo people use | `panel.properties` for the facts people look up; one view is often enough                                                                       | every view that isn't used                     |

A picture in the record does not make it a library. Logos on companies help people recognise a row, so the list comes first and a gallery of logos comes second with `thumbnailFit: 'contain'` (the CRM template's Companies does this).

Write one line per collection before you build: "Referrals: a queue. The coordinator moves each one from New to Approved." Use that line for the view order, the one primary action (see [ADMIN-DESIGN.md](ADMIN-DESIGN.md#start-from-the-person)) and the `admin.description`.

## 2. Tune with view keys before you write a component

Most of what makes an app feel built for its work is already a key on the view. Reach for these before a custom `components.Card`, `components.Event` or `type: 'custom'` view.

| Key                                                                 | On                              | Use it when                                                                                                                                                                                                                 |
| ------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `color: '<select or radio field>'`                                  | list, board, calendar, timeline | One field tells people where to look first: priority on tasks, type on appointments. Give that field's options a `color` (`gray`, `blue`, `green`, `yellow`, `red`, `pink`, `purple`), with red only for what needs action. |
| `collapsed: ['done']`                                               | board, timeline                 | Finished or parked stages that should stay visible as a count, not take a column.                                                                                                                                           |
| `rowHeight: 'compact' \| 'default' \| 'tall'`                       | list                            | `compact` for long registers people scan; `tall` when the second line of a summary helps people choose.                                                                                                                     |
| `summary: { amount: 'sum' }`                                        | list                            | People ask "how much" or "how many" of what they see.                                                                                                                                                                       |
| `editable: ['status', 'qty']`                                       | list                            | People correct a few values in many rows. Name those fields; `true` makes every supported column editable, including ones people only read.                                                                                 |
| `inlineAdd: false`                                                  | list, board                     | A record can't be made from its title alone, or new records come from a form, an import or an agent.                                                                                                                        |
| `defaultSort`, `filter`                                             | every view                      | The view's job has a natural order or excludes records, such as archived ones. `filter` is fixed data: it can't say "today" or "me".                                                                                        |
| `modes`, `defaultMode`, `workHours`, `snap`, `defaultDuration`      | calendar                        | The schedule has a working day, a slot length or views nobody uses.                                                                                                                                                         |
| `modes`, `defaultMode`                                              | timeline                        | The plan is measured in days, or in quarters.                                                                                                                                                                               |
| `useAsThumbnail`, `thumbnailFit`                                    | board, gallery                  | Card images: `false` on a board where the picture doesn't help move the card; `contain` for logos.                                                                                                                          |
| `access`                                                            | every view                      | One role needs a view nobody else does, such as the owner's revenue view. A view nobody can see leaves the tabs.                                                                                                            |
| `components.ColumnHeader`                                           | board                           | Each stage needs its total, such as the money waiting in each invoice column.                                                                                                                                               |
| `admin.panel.properties`, `admin.panel.hidden`, `admin.panel.width` | collection                      | The facts people open a record to check go first; internal fields stay out of the panel (never required ones, or the panel can't create records); text-heavy records get a wider panel.                                     |
| `admin.useAsDone`                                                   | collection                      | People tick things off. Cards and dashboard rows get a check circle.                                                                                                                                                        |

"Today" and "mine" are not view filters. For today, open a calendar on `day` (or a list sorted by date). For mine, add a board grouped by the assignee, so each person finds their column, or scope records with collection access.

## 3. Few views, each with a job

- A view earns its tab when someone opens it for a different job. Seeing the same records grouped another way is not a new job: on a list and a board, people pick their own grouping, and it is saved for them.
- Start with one or two views per project. Use a gallery for a shortlist when people compare the work inside each record. Use one collection through a handoff so references and history travel with it.
- To scan titles by stage, try `defaultFields: ['title']` and `useAsThumbnail: false` on a board. Put evidence and optional machine advice in the panel. Make human decisions explicit. Ask what lets someone move each card forward.
- Try a real record in the narrow panel. Let long titles wrap beside a small reference image. Prefer compact rows for repeated short entries and a visible toolbar for longer writing. Customize only the field that needs it.
- Don't give every collection the same list, board and calendar. The same set everywhere means you didn't decide.
- Two views of the same type each need their own `slug` and `label`, such as a status board and a `people` board grouped by assignee.
- A custom view is for what no built-in view draws: a chart, a map, a floor plan. Keep `shell` on so it keeps the tabs, toolbar and record panel.
- The dashboard shows the one or two things people come for (see [ADVANCED.md](ADVANCED.md#first-screen-and-navigation)). `defaultLayout` can be a function of `req`, so an owner and a crew member can start on different widgets.

Density follows the work too. A register with hundreds of rows should look like a good spreadsheet: compact rows, totals, cells people can edit. A library should look like a contact sheet. "Calm" means nothing extra on screen, not big cards everywhere.

## 4. Changing an app people already use

When the app exists, the people using it have already set it up their way. Change what the request needs and nothing else.

### What a config change does to each person's setup

| You change                                                                                                                                                      | What people see                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A list view's `defaultFields`, `defaultSort`, `filter`, `groupBy`, `rowHeight` or `summary`, the collection's `defaultSort`, or `admin.pagination.defaultLimit` | People who saved their own value for that key get the new default the next time they open the list. Their other choices stay. A value saved before the app recorded which default it replaced is kept. Column widths and collapsed groups never reset. |
| The same keys on a board, gallery, calendar or timeline                                                                                                         | Only people who never changed that key see the new default. Anyone who did keeps their own until they choose **Reset to default**.                                                                                                                     |
| A board or timeline's `collapsed`, a calendar or timeline's `defaultMode`                                                                                       | Only people who never chose see it.                                                                                                                                                                                                                    |
| A view's `slug`, or its `type` when the slug is the default                                                                                                     | Everyone opens the view on its defaults. Their setup is stored under the collection and view slug, so it stays stored but unused until the old slug comes back.                                                                                        |
| The order of `admin.views`                                                                                                                                      | New visitors open on the new first view. People who last picked another tab still open on that tab.                                                                                                                                                    |
| `admin.dashboard.defaultLayout`                                                                                                                                 | Only people who never saved their own layout, or who reset it.                                                                                                                                                                                         |
| A collection's `slug`                                                                                                                                           | Its records stay under the old slug, and every saved setup is keyed to it. Don't, unless asked, with a migration.                                                                                                                                      |

So:

- **Touch only the keys the request names.** Asked for a Client column: add `client` to that view's `defaultFields`. Don't also reorder the views, relabel tabs, swap icons, rewrite descriptions, add a board or change the theme.
- **Keep slugs.** To rename a view, change its `label`. To change what a view shows, edit it in place rather than removing it and adding a new one.
- **A request about one person's taste may not need config.** "I'd rather see the board" or "show me the client column" from one person in a shared app is something they can do from the tab or the columns menu, and it is saved for them. Tell them how. Change the default when they say everyone should see it, or when they are the only person using the app.
- **Leave deliberate choices in place.** A custom component, an unusual view order, a label in the owner's own words or a brand colour on `:root` was chosen by someone. Don't replace it with a built-in or a default unless the request is about it.
- **Say who it reaches.** In your report, add one line when a change resets people's own setup: "Changed the Invoices list's default columns: people who picked their own columns will see the new ones."

## 5. The person's words win

Everything above is a default. What the person said beats it.

- A stated preference (a plain table, no dashboard, their colours, dark only, their own names for things) is the design. Use their nouns in labels, descriptions and statuses: if they say "jobs", don't call them "work orders".
- If what they asked for works against a rule here, do it their way and name the trade-off once, in one sentence. Don't refuse, and don't quietly do something else.
- A narrow request gets a narrow diff. "Make the status colours clearer" is a change to that select's option colours, not a new theme.
- Ask only when you can't tell who should get the change: one person, or everyone. Otherwise decide and say what you picked.

## Before you finish a design change

Answer each in one line, to yourself or in your report:

1. Each collection's shape, and the job of each view in its tabs.
2. Why each first view is first.
3. Each view key you added or changed, and whose saved setup it resets (section 4).
4. Anything you changed that the request didn't mention. If there is any, undo it or say why it was needed.
5. For projects, create a record, switch from board to list with a filter, clear it, then switch projects. Check which records appear and reopen the same record after a handoff.
6. Open each changed view in the running app, beside its other views, at phone and desktop widths, in light and dark ([ADMIN-DESIGN.md](ADMIN-DESIGN.md#views-and-screens)).
