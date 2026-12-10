# Step 3: Plan

A fresh planner writes `step3_plan.md` from the approved spec and the research Summary. The owner says **Go** in chat for the batch; each worker is told "follow `step3_plan.md`".

- `touches:` comes first: every path or glob the ticket will change. It sets the [tier](README.md#tiers) and which tickets can run side by side, so make it complete.
- Every `packages/frogbot/**` path in `touches:` cites its bullet in the spec's `## Core changes` in parentheses, for example `- packages/frogbot/src/plugin.ts (Core changes 1)`. A spec with `None.` has no such path.
- Name the Payload precedent for the approach, or say it is FrogBot-specific.
- Give each alternative one line, with why not.
- Each stage is one fresh worker's job. `Verify:` is the exact command that proves it; `Evidence:` is where the result is kept, a path or a ledger level (`typecheck`, `unit`, `int`, `ui`).
- A plan has at most 3 stages; split a bigger ticket.
- With more than one stage, each stage says `Needs: stage <k>` when it builds on another stage's code, or `Needs: none`. Stages that need none get their own PRs off `main`, which can merge in any order.
- A new decision found while planning becomes a card in the spec, with a recommended option, and goes back to the inbox. Don't settle it in the plan. In the cloud, an unanswered card stops the build from starting ([From plan to build](cloud.md#from-plan-to-build)). A new decision is anything in [What needs the owner](cloud.md#what-needs-the-owner) that the spec, the owner's answers and the rulings don't settle:
  - what users see or do, or the shape of an API, config or stored data;
  - any public piece the spec's `## Public API` table doesn't list: add the row, and an [API card](step2_spec.md#api-cards) when the row needs one;
  - a change to data that can't be undone, or a new paid service or dependency;
  - dropping or changing something the spec promised, or finding the spec can't work as written.

  File layout, internal names and the test approach are the planner's call: say what you chose in the plan. When unsure, write the card.

- Run `pnpm check ticket-docs <n>` before returning.

## Template

```markdown
# Plan: Ticket <n> — <title>

Status: Draft | Go (<date>)

touches:

- <path or glob>

## Approach

<How, in a few sentences.> Payload precedent: <what> (`~/code/payload/path:line`), or FrogBot-specific.

## Alternatives

- <Option>: <why not>.

## Stages

1. <Goal>.
   - Needs: none
   - Verify: `<exact command>`
   - Evidence: <path or ledger level>
```
