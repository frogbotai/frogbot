# Design cases

Past design decisions, each with what was proposed, why the owner turned it down, what was chosen and the lesson. Read them before you design anything a developer will write or a person will see, and decide the next question the way these were decided. The rules in [API shape](../../CONTRIBUTING.md#api-shape) are the short form; the cases are the reasoning.

Only decisions the owner made in his own words go here. A recommended option that nobody answered, or a choice an agent made on its own, is not a case and is never added.

To add a case, copy the template at the end. Write what was proposed fairly: a later reader has to see why it looked reasonable.

## 1. Two places asked a person to approve a tool call

- **Situation.** Agents needed app-wide rules for tool calls: log them, block some, ask a person before risky ones.
- **Proposed.** A `beforeToolCall` hook that returns `allow`, `ask` or `deny`. A tool already had `approval`, so a call could be sent to a person by the tool, by a hook, or by both, and core merged the answers (deny beats ask, ask beats allow).
- **Why not.** It is the same job in two places. A developer reading a tool can no longer tell whether its calls will ask. The merge rules were the most complicated code in the change, and the hook's return type had to carry a decision, a reason and a grant key.
- **Chosen.** Asking a person lives only on the tool: `access` says whether an agent or user may have the tool, `approval` says whether a person confirms a call. Hooks never ask.
- **Lesson.** Before adding an option, find the one that already does that job. If it exists, the new one is a duplicate, however convenient. A return type that looks crowded usually means two jobs.

## 2. A separate hook to rewrite a tool's input

- **Situation.** Apps want to change a tool's input before it runs, for example to trim what a browser tool receives.
- **Proposed.** A fifth hook, `transformToolInput`, beside `beforeToolCall`. It ran when the model's call was parsed and again after an approval, so it had to be pure and repeatable, and core checked that both runs matched.
- **Why not.** A developer expects "before the tool call" to be where the input can change, as `beforeChange` is where data changes. Two hooks that both run before a call is one too many, and the second run added rules and a bug where a chat could get stuck.
- **Chosen.** `beforeToolCall` gets the input and returns a new input, or nothing to keep it. It throws to block the call. It runs once, and the result is saved with the waiting call.
- **Lesson.** A hook gets a value and returns the value, as the precedent's hooks do. It returns, it doesn't mutate. Name a hook for when it runs and let it do the one thing people expect there.

## 3. Hooks at the root of the config

- **Situation.** The tool and turn hooks needed a home in the config.
- **Proposed.** The root `hooks` of the config, so one line covers every agent, plus `hooks` on each agent.
- **Why not.** The root `hooks` held only `afterError`. Hooks belong to the thing they act on: collection hooks on the collection, field hooks on the field. An agent is like a collection and a tool is like a field, so a developer looks for agent hooks on the agent.
- **Chosen.** The hooks live on the agent only. A plugin that wants a hook on every agent maps over the agents, the way plugins map over collections. Tools get no hooks of their own: a tool has `execute`.
- **Lesson.** Put a new option at the level where the precedent puts the same kind of thing, even when a higher level would save a line. Nothing new goes at the root.

## 4. A turn that looked like several turns

- **Situation.** `beforeTurn` and `afterTurn` run around a chat reply. A reply can pause for an approval or a tool result, and the browser then sends a new request to continue it.
- **Proposed.** `afterTurn` fired at every pause with the outcome `awaiting`, then again at the end.
- **Why not.** The worry was hooks firing several times for what a person sees as one reply, which is what happens when a turn is counted by requests. A hook that bills, notifies or logs would have to guard against that every time.
- **Chosen.** A turn is one person's message through to the finished reply. A request that resumes it is the same turn. `beforeTurn` and `afterTurn` each fire once.
- **Lesson.** Define a lifecycle event by what is saved, not by how many requests carried it. "Once" has to mean once.

## 5. Approval and mode controls in the chat composer

- **Situation.** People needed a way to stop being asked about the same tool, and apps wanted chat modes such as plan and build.
- **Proposed.** A mode menu in the composer with the Auto-approve switch inside it.
- **Why not.** The owner had already removed Auto-approve from the composer: a setting someone picks once doesn't earn a permanent place beside the text box. The mode menu also arrived as a PR before he had seen any options.
- **Chosen.** "Allow once" and "Allow for this chat" on the approval card, where the question is asked. A chat's `mode` is a plain value core passes along and never reads. A mode picker waits until the owner picks from mockups.
- **Lesson.** Put a control where the person meets the question, not where there is room. For anything a person sees, show mockups and get a pick before building.

## Template

```markdown
## <n>. <The problem, in a few words>

- **Situation.** <What needed designing.>
- **Proposed.** <What was built or suggested, and why it looked reasonable.>
- **Why not.** <The owner's reason, in plain words.>
- **Chosen.** <What was decided.>
- **Lesson.** <The general point that applies to the next design.>
```
