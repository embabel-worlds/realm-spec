# Agent sessions: a realm starts work on an agent and hears when it ends

> **Status: proposed capability.** No host implements any part of this yet. No host accepts the
> `agentSessions` field, the `sessions` app flag or the operation names below today; `ctx.call` with
> any of those names is refused like any other unknown name (see
> [the model call](TYPESCRIPT_REALMS.md#the-model-call)). It is written so the declaration, the
> calls and the refusals are fixed before any host reads them. The limits quoted are proposed
> reference values.

A realm can store, query and show work. With this capability it can also cause work: a handler
starts a session on an agent, the agent works in the owner's name, and the realm hears when the
session ends. The coding realm starts research on a task from its board; the research realm fans a
topic out into parallel sessions.

What the realm holds is small on purpose: a session id, and a `ref` of its own choosing that says
which of its items the session is for. The transcript, the agent's sign-in, the folder on disk and
every consent prompt stay with the host. A realm never renders a transcript and never sees a path.

## Contents

1. [Declaring agent sessions](#1-declaring-agent-sessions)
2. [Handler operations](#2-handler-operations)
3. [Opening a session from a page](#3-opening-a-session-from-a-page)
4. [The ended event](#4-the-ended-event)
5. [Workspaces](#5-workspaces)
6. [Provider kinds](#6-provider-kinds)
7. [The field table](#7-the-field-table)
8. [Turn receipts](#8-turn-receipts)
9. [Sessions in Cypher](#9-sessions-in-cypher)
10. [How agents are reached](#10-how-agents-are-reached)
11. [Refusals](#11-refusals)
12. [Worked examples](#12-worked-examples)
13. [Limits at a glance](#13-limits-at-a-glance)

## 1. Declaring agent sessions

A captured realm asks for agent sessions with a top-level `agentSessions` field in `realm.ts`:

```typescript
export default defineRealm({
  name: "coding",
  version: "0.4.0",
  host: "wasm",
  execution: "captured",
  handlers: {
    startResearch: { namespace: "coding" },
    sessionEnded: { namespace: "coding" },
    turnFinished: { namespace: "coding" },
  },
  agentSessions: {
    providers: ["local", "host"],
    workspace: "project",
    maxConcurrent: 3,
    onEnded: "coding.sessionEnded",
    onTurn: "coding.turnFinished",
  },
});
```

| Field | Rule |
| --- | --- |
| `providers` | Required. The provider kinds the realm may start sessions on, each once: `local`, `host` or `remote`, where `host` and `remote` are reserved; see [provider kinds](#6-provider-kinds). An unknown kind refuses the declaration, naming it. |
| `workspace` | `none` (the default) or `project`. With `none`, a session works in no project and any `workspace` on a start is refused. With `project`, a start may name one of the owner's projects; see [workspaces](#5-workspaces). |
| `maxConcurrent` | Whole number from 1 to 3, default 1. How many sessions may be open at once for one ticket (one `ref`, see below). The host's cap is three per ticket, so a larger number refuses the declaration. |
| `onEnded` | Optional. A handler this realm declares, written `namespace.verb`, that receives the [ended event](#4-the-ended-event). A name the realm does not declare refuses the declaration. Left out, the realm hears nothing and learns of ended sessions by listing them. |
| `onTurn` | Optional. A handler this realm declares, written `namespace.verb`, that receives a [turn receipt](#8-turn-receipts) each time a `stayOpen` session finishes a turn. A name the realm does not declare refuses the declaration. Left out, the realm learns of finished turns by listing sessions. |

Any other field is refused. A refused declaration is a load problem naming the field; the rest of
the realm loads, and the realm is treated as declaring no agent sessions.

**Guarantee: without the declaration, every call is refused.** A realm with no `agentSessions`
field gets `AGENT_SESSIONS_NOT_DECLARED` from every operation in section 2, and a page of that
realm cannot open a session. Nothing about a realm that does not declare it changes.

The declaration is new in `realm.ts` only. Legacy `realm.yml` receives no new features, as
[source selection](TYPESCRIPT_REALMS.md#source-selection-and-legacy-compatibility) says.

### What the owner approves

Installing grants nothing, as for every other capability. The owner decides three things, at
three moments:

1. **At admission**, the resource `agent_sessions`, separately from the handlers. The approval
   screen shows the declaration as written: which kinds, whether the realm may use projects, how
   many sessions per ticket, and which handlers hear the end and each finished turn. Approving the
   resource never grants a handler, and the `onEnded` and `onTurn` handlers each still need their
   own handler approval.
2. **Per ticket and provider kind**, for `local` and `remote` sessions. The first start for a
   `ref` and kind the owner has not yet allowed asks the owner, showing the realm, the `ref`, the
   `title` and the provider kind; with no `title`, the prompt shows the `ref` alone. Until they
   agree, that start is refused with `AGENT_SESSION_CONSENT`. Once allowed, any later start under
   that `ref` and kind needs no prompt, whatever its title or prompt says, up to `maxConcurrent`
   open at once. Allowing `local` for a ref does not allow `remote` for it. A start while the
   owner has not yet answered is refused again and does not prompt again. Once the owner declines,
   a later start for that ref and kind is refused without a new prompt; only the owner reverses it,
   in the host's settings for the realm. `host` sessions, a [reserved kind](#6-provider-kinds), run
   the host's own agent under the owner's existing budgets and need only the admission approval.
3. **Per project**, the first time any session asks for a project folder. See
   [workspaces](#5-workspaces).

**Approve all.** Every one of those approvals can be given once, for good. The admission screen
offers **Approve all**, and so does every ticket and project prompt. One click grants the
`agent_sessions` resource and the `onEnded` and `onTurn` handlers, and allows every ticket and
every project the realm asks for, now and later, for every provider kind the declaration names.
After that the realm never sees `AGENT_SESSION_CONSENT` or `AGENT_WORKSPACE_CONSENT`, and the
owner is never asked again. The standing grant covers only this installation of the realm and only
what its declaration named when the owner gave it: its provider kinds, its workspace mode, its
`maxConcurrent` and its `onEnded` and `onTurn` handlers. An upgrade or reinstall that widens any
of these asks again. Widening is any of:

- a provider kind the grant did not cover;
- `workspace: project` where the grant covered `none`;
- a higher `maxConcurrent`;
- adding an `onEnded` or `onTurn` handler where there was none, or changing either to a different
  handler.

Narrowing any of them keeps the grant: dropping a provider kind, going back to `workspace: none`, a
lower `maxConcurrent`, or removing `onEnded` or `onTurn`. `maxConcurrent` still applies under the
grant, because it limits load rather than asking the owner anything.

**Grants follow the installation, not the name.** Ownership of sessions, the standing grant, and
every ticket and project approval belong to the installation the owner admitted, which keeps one
identity for as long as it stays installed. A different realm installed later under a name that
was used before starts with nothing: no sessions, no grants, no approvals.

The owner can withdraw the standing grant at any time, which returns the realm to asking per
ticket and per project; sessions already open keep running, and ticket and project approvals
already given one by one stay given. Withdrawing it is not the same as revoking `agent_sessions`:
**Approve all** granted that resource as a separate approval, and withdrawing the standing grant
leaves it granted. Revoking it is described below.

A **ticket** is everything a realm starts under one `ref`. The host compares refs exactly and never
reads meaning into them: `task/42` and `task/42/a` are two tickets.

**One start, one prompt.** A start checks the request first: an invalid field, a workspace whose
fields have the wrong shape, or a branch name that breaks [the naming rule](#5-workspaces) is
refused before the owner is asked anything, and so is a start that the agent, model or access checks
refuse (see [the order of checks](#agent_session_start)). Whether the project exists, and what is in
it, is checked only once the owner has allowed the project for this realm. Then the host gathers
every approval the start still needs, the `agent_sessions` resource, the ticket and the project,
and asks for all of them in a single prompt. When the owner approves that prompt, the next start
goes through.

Until then the start is refused, with the same code on the first start and on every retry:

- When the project approval is the only one missing, asked or not, the start is refused with
  `AGENT_WORKSPACE_CONSENT`.
- When anything else is missing too, the start is refused with `AGENT_SESSION_CONSENT`, whose
  message names everything pending.

The resource, the ticket and the project each have one of three answers: allowed, pending (asked,
not yet answered) or declined. Pending is never asked again: a start while anything it needs is
pending gets the same refusal as before and raises no new prompt. A declined answer is never asked
again either, and it is refused before any prompt is raised for the rest:

- When the owner declined the `agent_sessions` resource, every operation, `start` included, is
  refused with `AGENT_SESSIONS_NOT_GRANTED`. A start checks this right after the declaration,
  before the provider.
- When the owner declined the ticket for this provider kind, the start is refused with
  `AGENT_SESSION_CONSENT` and its declined text.
- When the owner declined the project, the start is refused with `AGENT_WORKSPACE_CONSENT` and its
  declined text, even if the ticket has not been asked about yet.

Only the owner reverses a declined answer, in the host's settings for the realm.

**After revocation.** Revoking `agent_sessions` ends every open session of the realm with outcome
`cancelled`, idle ones included, the way [cancel](#agent_session_cancel) ends a session. From then
on every handler operation is refused with `AGENT_SESSIONS_NOT_GRANTED`, and the page bridge's
`realm.sessions.open` is refused. The realm's query still sees its own `AgentSession` nodes until
each one's [retention period](#agent_session_list) ends. Every approval and revocation moves the
installation revision, as
[owner approval](TYPESCRIPT_REALMS.md#owner-approval-step-by-step) describes.

## 2. Handler operations

A handler calls each operation by name with `ctx.call`, as it calls the model:

```typescript
const { session, state } = await ctx.call("agent_session_start", {
  provider: "local",
  ref: "task/42",
  title: "Where does the importer drop rows?",
  prompt: "Find where the importer drops rows without an error, and say why.",
});
```

Each call resolves to the answer shown, or rejects with an error whose `code` is one of the codes in
[refusals](#11-refusals) and whose message says what was refused and what to do. Branch on the
`code`, never on the message.

### States and outcomes

A session is always in one of four states:

| State | Meaning |
| --- | --- |
| `running` | The agent is working on a turn. |
| `needs_input` | The agent has stopped to ask something: a question, or permission to act. |
| `idle` | The agent finished a turn and the session is open for another message. Only a session started with `stayOpen: true` goes idle. |
| `ended` | No further turns. An ended session carries an outcome. |

| Outcome | Meaning |
| --- | --- |
| `done` | The agent finished. A session without `stayOpen` ends `done` when its first turn finishes without a question; one with `stayOpen` ends `done` when the realm or the owner cancels it while idle, or once it has been idle for the idle period in [the limits table](#13-limits-at-a-glance). |
| `failed` | The agent or its tool stopped with an error, the workspace could not be prepared, or the provider never took a session whose start answer was lost. |
| `cancelled` | The realm or the owner cancelled it while it was running or waiting for input. Also, in any open state: `agent_sessions` was revoked, its named agent was stood down, or its named agent moved to `observing` while the session could write. |
| `limit` | The agent's tool reported a usage limit, the session reached the host's time limit, or its named agent's budget ran out. |

A session never leaves `ended`. A realm cannot set a state or an outcome; the host records both.

### `agent_session_providers`

```typescript
const { providers } = await ctx.call("agent_session_providers", {});
// providers: Array<{ id, kind, label, access, state }>
```

Lists the providers this realm may use now: only the kinds it declared, and only those the owner has
in this installation. Each entry is:

- `id`: the host's id for the provider, stable for the installation. Pass it to `start`. It is
  opaque; a realm must not parse it or keep a list of known ids.
- `kind`: `local`, `host` or `remote`; see [provider kinds](#6-provider-kinds).
- `label`: the name the owner sees, for showing on a page.
- `access`: how the agent is signed in. `subscription` is the owner's own sign-in to their own
  tool; `key` is a key the owner chose, for a `remote` provider or for a local agent tool the owner
  set to run on their own key; `local` is a tool that needs no sign-in; `host` is the
  host's own agent. This is how the agent is signed in. It is not the session's `access` (read or
  write) that a start asks for.
- `state`: `ready`, or `unavailable` when the owner has the provider but it cannot start a session
  now (signed out, not installed on this machine, or not offered in this installation).

What a realm sees when no provider is ready is in [provider kinds](#6-provider-kinds).

**Input**

```typescript
const { providers } = await ctx.call("agent_session_providers", {});
```

**Answer**

```json
{
  "providers": [
    { "id": "p-1", "kind": "local", "label": "Coding agent on this machine", "access": "subscription", "state": "ready" },
    { "id": "p-2", "kind": "local", "label": "Second coding agent", "access": "key", "state": "unavailable" }
  ]
}
```

**Refusals**

`AGENT_SESSIONS_NOT_DECLARED`, `AGENT_SESSIONS_NOT_GRANTED`, `AGENT_SESSION_INVALID`

### `agent_session_start`

| Input | Rule |
| --- | --- |
| `provider` | Required. A provider `id` from `agent_session_providers`, or a bare kind (`local`, `host`, `remote`), which picks the owner's default provider of that kind. See [provider kinds](#6-provider-kinds). |
| `prompt` | Required, not blank, at most 64 KiB. The first message to the agent. |
| `ref` | Required, 1 to 256 characters. The realm's own key for the item this session is for. The host stores it, compares it exactly, and never interprets it. |
| `title` | Optional, at most 200 characters. Shown to the owner in the consent prompt and the session view. |
| `workspace` | Optional, and only when the declaration says `workspace: project`. See [workspaces](#5-workspaces). |
| `stayOpen` | Optional boolean, default false. Keeps the session open for further messages after a turn. Each finished turn then produces a [turn receipt](#8-turn-receipts). |
| `parent` | Optional. The id of a session this realm started that has not ended. The new session is shown under it as a subsession. |
| `agent` | Optional. The name of an agent this realm declares under [`agents/`](README.md#agents-agents-and-their-routines). The host starts the session only when that agent is adopted, signed, on duty and within its budget, in a world that is not halted. The session is bound to the agent's current [signed version](README.md#signed-versions) for its whole life: signing a newer version later does not change a running session. The session acts with that version's signed authority, which covers what the agent does through the owner's tools and through host calls: the host checks each of those effects against that version, and at stage `observing` refuses and reports each one. A `local` agent tool's own shell and file edits fall outside signed authority (see [how agents are reached](#10-how-agents-are-reached)). The host checks the agent again before every turn; see **Standing an agent down** below. The session counts against the agent's budget. An agent at [stage](README.md#stage-off-duty-observing-on-duty) `observing` may run only a session with `access: "read"`. An agent another realm declares is treated as not declared. Left out, the session runs for the realm itself, with no named agent, under the owner's existing approvals. |
| `model` | Optional, 1 to 128 characters. The name of a model the provider offers. Left out, the provider's default. |
| `effort` | Optional. `"low"`, `"medium"` or `"high"`. Left out, the provider's default. |
| `access` | Optional. `"read"` or `"write"`, default `"write"`. A read session changes no file, and every effect it attempts through the owner's tools or through host calls is refused. A provider that cannot hold a session to read refuses it, with `AGENT_SESSION_ACCESS_UNSUPPORTED`. |

Any other field is refused, naming it. The answer is `{ session, state, parent?, workspaceRef? }`:

- `session` is the new session id, and `state` its first state, normally `running`.
- `parent` is present exactly when the start passed `parent`, and carries the same id.
- `workspaceRef` is present exactly when the start asked for a workspace. It is the branch the
  session works on (see [workspaces](#5-workspaces)).

[The field table](#7-the-field-table) is the reference for every field in this answer. The host
issues the id. It is opaque, unique across every provider, and stable for the life of the session:
the same id names the session in `list`, `read`, the ended event, Cypher and the host's view. The host stamps the session with the calling realm as its owner.
A realm cannot name another owner, and no input field can change it.

**Guarantee: a session stays in its context.** A session belongs to the
[confidentiality context](README.md#world-execution-and-isolation-boundary) of the dispatch that
started it, as well as to its realm and owner. `list`, `read`, `say`, `cancel`, the
`AgentSession` nodes a realm's query sees and the page bridge's `realm.sessions.open` all treat a
session from another context as one that does not exist. Where a code applies, that is
`AGENT_SESSION_NOT_OWNED`, with the same message as for an unknown id.

**Guarantee: callbacks run in the session's context.** The host dispatches the ended event and
every turn receipt, each retry included, in the confidentiality context the session started in.
The `onEnded` and `onTurn` handlers run as the realm's own dispatch, never as the owner or the
agent, so they see the same sessions the starting dispatch could see.

**Model and effort.** The provider applies `model` and `effort`, and confirms the model and effort
it will run with before the prompt or any tool reaches the agent. When they differ from the ones
the start asked for, the host refuses the start with `AGENT_SESSION_MODEL_NOT_APPLIED` before
anything ran: the session is not listed, no ended event or turn receipt is delivered for it, and it
counts nothing against the ticket's `maxConcurrent` or the agent's budget. On a provider that
cannot confirm them before the prompt, a start that names `model` or `effort` is refused with
`AGENT_SESSION_MODEL_UNAVAILABLE`.

**The order of checks.** The host checks a start in this order, and the first check that fails is
the refusal:

1. The declaration, then a declined `agent_sessions` resource, which is refused with
   `AGENT_SESSIONS_NOT_GRANTED` before the provider or anything else is looked at.
2. The request's fields, the provider, and the shape of the workspace: which fields it has, their
   lengths, and the branch [naming rule](#5-workspaces).
3. The agent, model availability and access. Among the agent checks the order is
   `AGENT_SESSION_AGENT_UNKNOWN`, then `AGENT_SESSION_AGENT_UNSIGNED`, then
   `AGENT_SESSION_AGENT_STOOD_DOWN`, then `AGENT_SESSION_AGENT_BUDGET`. A model or effort the
   provider does not offer, or cannot confirm before the prompt, is
   `AGENT_SESSION_MODEL_UNAVAILABLE`, and read access on a provider that cannot enforce it is
   `AGENT_SESSION_ACCESS_UNSUPPORTED`.
4. Consent: the one prompt described in [section 1](#what-the-owner-approves). It comes after the
   checks above, so the owner is never asked about a start those checks would refuse.
5. The workspace's contents, once the realm holds the project approval: whether the project exists,
   whether `base` exists, whether the branch is the project's default branch, and whether another
   session holds it (see [workspaces](#5-workspaces)).
6. The host records the session, then asks the provider to start it. The provider confirms the
   model and effort before the agent gets the prompt, and a mismatch is
   `AGENT_SESSION_MODEL_NOT_APPLIED`. Nothing is started until checks 1 to 5 pass.

**When the provider's answer is lost.** Because the host records the session before it calls the
provider, a start whose provider answer never comes back still answers with the session. If the
provider never took it, the session ends `failed` and its ended event is delivered as for any other
session. On `AGENT_SESSION_MODEL_NOT_APPLIED` the host drops that record, so the session is never
listed.

**Budgets.** The host decides what an agent's budget is and how much one session uses.
`AGENT_SESSION_AGENT_BUDGET` says there is no room, and the realm sees the same refusal whatever
limit was reached.

**Standing an agent down.** The host checks a named agent again before every turn of its sessions,
including a turn that a message from the realm or the owner starts. When the agent is stood down,
meaning it is at stage `off`, has no sponsor, is no longer adopted, or the owner's world is halted,
the host ends each open session of that agent with outcome `cancelled`. When the agent moves to
`observing`, its open write sessions end `cancelled` and its read sessions go on. When its budget
runs out, its open sessions end with outcome `limit`. Each of these ends a session the way
[cancel](#agent_session_cancel) does, and the realm hears of it through the ended event.

A start is one session. To ask two agents the same question, start two sessions; the count against
`maxConcurrent` is per ticket, and covers every session under that `ref` that has not ended.

**Subsessions.** A session started with `parent` is a child of that session. It keeps its own `ref`,
which may differ from its parent's, and counts against `maxConcurrent` under its own ref. A parent
that is unknown or belongs to anyone else is refused with `AGENT_SESSION_NOT_OWNED`, exactly as for
any other session id; a parent that has ended is refused with `AGENT_SESSION_ENDED`. Ending or
cancelling a parent does not end its children: a realm that wants them stopped cancels each one.

**Guarantee: a realm-started session stays on its provider.** The host's session view offers the
owner no way to move a session a realm started to another provider or agent. The `provider` a realm
sees in a summary is the one the session runs on for its whole life. A chat the owner starts
themselves is not bound by this.

**Input**

```typescript
const started = await ctx.call("agent_session_start", {
  provider: "local",
  ref: "task/42",
  title: "Review the importer fix",
  prompt: "Read the change on this branch and list anything that could drop rows.",
  workspace: { project: "importer", branch: "task-42-fix" },
  stayOpen: true,
  parent: "s-7c02d4e9b1a35f60",
  agent: "reviewer",
  model: "general-2",
  effort: "medium",
  access: "read",
});
```

**Answer**

```json
{
  "session": "s-81f3c09a2d7e4b15",
  "state": "running",
  "parent": "s-7c02d4e9b1a35f60",
  "workspaceRef": "task-42-fix"
}
```

**Refusals**

`AGENT_SESSIONS_NOT_DECLARED`, `AGENT_SESSIONS_NOT_GRANTED`, `AGENT_SESSION_INVALID`, `AGENT_SESSION_REF_TOO_LONG`, `AGENT_PROVIDER_UNKNOWN`, `AGENT_PROVIDER_UNAVAILABLE`, `AGENT_WORKSPACE_NOT_DECLARED`, `AGENT_WORKSPACE_UNKNOWN`, `AGENT_SESSION_NOT_OWNED`, `AGENT_SESSION_ENDED`, `AGENT_SESSION_LIMIT`, `AGENT_SESSION_AGENT_UNKNOWN`, `AGENT_SESSION_AGENT_UNSIGNED`, `AGENT_SESSION_AGENT_STOOD_DOWN`, `AGENT_SESSION_AGENT_BUDGET`, `AGENT_SESSION_MODEL_UNAVAILABLE`, `AGENT_SESSION_ACCESS_UNSUPPORTED`, `AGENT_SESSION_CONSENT`, `AGENT_WORKSPACE_CONSENT`, `AGENT_SESSION_MODEL_NOT_APPLIED`

### `agent_session_say`

```typescript
await ctx.call("agent_session_say", { session, text: "Also check the retry path." });
// resolves to { state }
```

Sends `text` (1 byte to 64 KiB) to the agent as a message in the session. In the owner's view it
shows as coming from the realm, never as the owner's own words. A message to a running session is
taken at the agent's next opportunity. A message answers a question the agent asked, but never a
permission request: only the owner, in the host's session view, can grant an agent permission to
act. While the agent waits for the owner to allow an action, `say` is refused with
`AGENT_SESSION_AWAITING_OWNER`; send the message again after the owner answers. A message to an
ended session, including a session without `stayOpen` that ended when its turn finished, is
refused with `AGENT_SESSION_ENDED`. When the provider cannot be reached, the message is refused
with `AGENT_PROVIDER_UNREACHABLE`. When the host cannot tell whether the provider took the message,
`say` is refused with `AGENT_PROVIDER_UNREACHABLE` too, and the message may still arrive; read the
transcript with `agent_session_read` before sending it again.

**Input**

```typescript
await ctx.call("agent_session_say", { session: "s-81f3c09a2d7e4b15", text: "Also check the retry path." });
```

**Answer**

```json
{ "state": "running" }
```

**Refusals**

`AGENT_SESSIONS_NOT_DECLARED`, `AGENT_SESSIONS_NOT_GRANTED`, `AGENT_SESSION_INVALID`, `AGENT_SESSION_NOT_OWNED`, `AGENT_SESSION_ENDED`, `AGENT_SESSION_AWAITING_OWNER`, `AGENT_PROVIDER_UNREACHABLE`

### `agent_session_cancel`

```typescript
await ctx.call("agent_session_cancel", { session });
// resolves to the session's summary, now ended
```

Ends the session. A running or waiting session ends `cancelled`; an idle one ends `done`, since
nothing was interrupted. Cancelling a session that has already ended changes nothing and answers
its summary, so a retried cancel is safe.

**Guarantee: cancel always succeeds.** A cancel ends the session in the host's record at once and
frees its place under `maxConcurrent`, even when the provider cannot be reached. At the same moment
the host takes the owner's tools and host calls away from that agent. The host passes the cancel on
to the provider as soon as it can, and keeps trying until the provider confirms the agent stopped
or no longer knows the session. Until then the session's branch stays held, and a start that names
it is refused as held (see [workspaces](#5-workspaces)). Revoking `agent_sessions` and standing an
agent down end a session the same way, except that an idle session then ends `cancelled` too.

**Guarantee: the first end wins.** A session ends once. If the agent finishes and a cancel arrives
at the same moment, whichever the host records first is the outcome, and every later answer, the
ended event and the `AgentSession` node all report that one outcome.

**Input**

```typescript
const summary = await ctx.call("agent_session_cancel", { session: "s-81f3c09a2d7e4b15" });
```

**Answer**

```json
{
  "session": "s-81f3c09a2d7e4b15",
  "state": "ended",
  "parent": "s-7c02d4e9b1a35f60",
  "workspaceRef": "task-42-fix",
  "ref": "task/42",
  "provider": "p-1",
  "kind": "local",
  "title": "Review the importer fix",
  "outcome": "cancelled",
  "startedAt": "2026-12-11T09:14:02Z",
  "endedAt": "2026-12-11T09:31:47Z",
  "lastText": "The retry path skips the row count check when the batch is empty.",
  "agent": "reviewer",
  "agentVersion": "v7",
  "model": "general-2",
  "effort": "medium",
  "access": "read",
  "head": "3f9c2a7e5b1d4c8f9a0e6b2d7c1f4a8e3b5d9c0a"
}
```

**Refusals**

`AGENT_SESSIONS_NOT_DECLARED`, `AGENT_SESSIONS_NOT_GRANTED`, `AGENT_SESSION_INVALID`, `AGENT_SESSION_NOT_OWNED`

### `agent_session_list`

```typescript
const { sessions } = await ctx.call("agent_session_list", { refPrefix: "task/42" });
```

| Input | Rule |
| --- | --- |
| `ref` | Optional, 1 to 256 characters. Sessions with exactly this ref. |
| `refPrefix` | Optional, 1 to 256 characters. Sessions whose ref starts with this text. Not with `ref`. |
| `state` | Optional. One of the four states. |
| `limit` | Optional, 1 to 100, default 50. |
| `after` | Optional. The `next` cursor from an earlier list with the same filters. It is opaque: pass it back as it came. |

A `ref` or `refPrefix` outside 1 to 256 characters, or an `after` that is not a cursor the host
gave for the same filters, is refused with `AGENT_SESSION_INVALID`.

Answers `{ sessions, next? }`, newest first. `next` is present when more summaries match; pass it
as `after` to read on. Each entry is a summary:

```typescript
interface SessionSummary {
  session: string;
  state: "running" | "needs_input" | "idle" | "ended";
  parent?: string;           // the parent session id, when started with parent
  workspaceRef?: string;     // the branch the session works on, when a workspace was asked for
  ref: string;
  provider: string;          // the id of the provider the session runs on
  kind: "local" | "host" | "remote";
  title?: string;
  outcome?: "done" | "failed" | "cancelled" | "limit";   // present when ended
  startedAt: string;         // ISO-8601
  endedAt?: string;          // present when ended
  lastText?: string;         // the agent's latest message, cut to 1,000 characters
  agent?: string;            // when started with agent
  agentVersion?: string;     // the signed version the session is bound to
  model?: string;            // the effective model, when the provider reports it
  effort?: "low" | "medium" | "high";
  access: "read" | "write";
  head?: string;             // commit id at the tip of the session's branch
}

interface SessionList {
  sessions: SessionSummary[];
  next?: string;             // present when more summaries match; pass it as after
}
```

[The field table](#7-the-field-table) says when each field is present and what it means.

A list only ever holds sessions this realm started, for this owner, in the context of the dispatch
that asks. There is no way to ask for another realm's sessions.

**Guarantee: ended sessions are kept for 30 days.** An ended session stays listed, readable with
`agent_session_read` and visible in Cypher for at least 30 days after it ends (proposed). That is
longer than the 24 hours an ended event is retried, so a late `onEnded` handler can still read the
transcript. After that the host forgets the session: its id is answered like one that never
existed, with `AGENT_SESSION_NOT_OWNED`, and its node leaves Cypher.

**Guarantee: a page never receives the agent's words from a session operation.** In an invocation a
page started through `realm.call`, any summary a page receives leaves out `lastText`, whichever
operation returned it: `list`, `cancel`, or any other answer that carries a summary. The page
bridge's `realm.sessions.open` gives the page none either. Text a handler copies from a transcript
into the realm's own records is the realm's data, and this guarantee does not cover it.

**Input**

```typescript
const first = await ctx.call("agent_session_list", { ref: "task/42", limit: 1 });
const second = await ctx.call("agent_session_list", { ref: "task/42", limit: 1, after: first.next });
```

**Answer**

```json
{
  "sessions": [
    {
      "session": "s-2e6b90d4c1f87a35",
      "state": "idle",
      "workspaceRef": "session/s-2e6b90d4c1",
      "ref": "task/42",
      "provider": "p-1",
      "kind": "local",
      "title": "Where does the importer drop rows?",
      "startedAt": "2026-12-11T10:02:11Z",
      "lastText": "Rows with an empty id are skipped in the batch writer without a log line.",
      "model": "general-2",
      "access": "write",
      "head": "9b1e4d7a2c5f8e0b3d6a9c2f5e8b1d4a7c0e3f6b"
    }
  ],
  "next": "c-5d20a8e17b"
}
```

**Refusals**

`AGENT_SESSIONS_NOT_DECLARED`, `AGENT_SESSIONS_NOT_GRANTED`, `AGENT_SESSION_INVALID`

### `agent_session_read`

```typescript
const { parts, rev, truncated } = await ctx.call("agent_session_read", { session, afterRev: 0 });
```

Answers the session's finished parts after `afterRev` (0 when left out), in the order they were
finished. Each part is `{ id, rev, from, kind, text }`: `id` is stable for the part, `from` is
`agent`, `owner` or `realm`, and `kind` is `message` or `tool`, where a `tool` part carries a short
description of what the agent did. No part is longer than 256 KiB: the host splits longer text into
consecutive parts. A message the agent is still writing is not returned until it is finished, and a
finished part never changes. `rev` is the last revision returned; pass it as
`afterRev` to read on. Reading the same `afterRev` twice answers the same parts in the same order,
so a retried read is safe. On a session that is still live, a later read from the same `afterRev`
starts with exactly the parts the earlier read returned, and may add parts finished since then
after them. `truncated` is true when more parts exist than fit one answer (at most 200 parts and
1 MiB); read again from `rev`. When the provider cannot be reached, a read is refused with
`AGENT_PROVIDER_UNREACHABLE`.

A read is for handlers that act on what the agent said, such as an `onEnded` handler writing a
result into the realm's own records. It is refused, with `AGENT_SESSION_READ_FROM_PAGE`, in any
invocation a page started through `realm.call`: a page shows a session by opening the host's view,
never by rendering its parts.

**Input**

```typescript
const { parts, rev, truncated } = await ctx.call("agent_session_read", { session: "s-81f3c09a2d7e4b15", afterRev: 0 });
```

**Answer**

```json
{
  "parts": [
    { "id": "pt-1", "rev": 1, "from": "realm", "kind": "message", "text": "Read the change on this branch and list anything that could drop rows." },
    { "id": "pt-2", "rev": 2, "from": "agent", "kind": "tool", "text": "Read the batch writer and its tests." },
    { "id": "pt-3", "rev": 3, "from": "agent", "kind": "message", "text": "The retry path skips the row count check when the batch is empty." }
  ],
  "rev": 3,
  "truncated": false
}
```

**Refusals**

`AGENT_SESSIONS_NOT_DECLARED`, `AGENT_SESSIONS_NOT_GRANTED`, `AGENT_SESSION_INVALID`, `AGENT_SESSION_NOT_OWNED`, `AGENT_SESSION_READ_FROM_PAGE`, `AGENT_PROVIDER_UNREACHABLE`

## 3. Opening a session from a page

A captured app that declares `sessions: true` gets one more call on its bridge:

```typescript
apps: {
  "board.html": {
    handlers: ["coding.board", "coding.startResearch"],
    sessions: true,
  },
},
```

```javascript
const { sessions } = await realm.call("coding.board", { task: "42" });
await realm.sessions.open(sessions[0].session);
```

`realm.sessions.open(session)` asks the host to show its own session view for that session, outside
the page's frame. It resolves once the host has shown it, and tells the page nothing about what
happens there. The view is the host's: it names the realm and the session's `title`, shows the
transcript, and lets the owner reply, answer a question, grant or refuse a permission, and cancel.
The page learns any change by calling one of its own handlers that lists sessions.

Realm sessions also appear in the owner's own list of chat sessions in the host, grouped by realm and
then by `ref`, with each subsession under its parent. That is where the owner reads a transcript;
a page still never receives one.

- The session must belong to this realm and to the confidentiality context the page runs in. The
  call follows the bridge's rules for
  [captured browser apps](HOSTED_EXECUTION.md#captured-browser-apps) and shares the page's one call
  slot with `realm.call`: a call made while another is waiting gets the bridge's "A Realm call is
  already running" answer, and every other refusal rejects with the fixed message, "Realm call
  refused or unavailable".
- Once the owner has revoked `agent_sessions`, every `realm.sessions.open` is refused.
- An app without `sessions: true` has no `realm.sessions`. A realm whose declaration has no
  `agentSessions` cannot set the flag; the app is refused, naming the field.
- The flag gives the page no transcript, no session state of its own, and no way to start or
  cancel a session. A summary that reaches a page through one of its handlers never carries
  `lastText`. Those go through the realm's handlers, under their approvals.

## 4. The ended event

When a session ends, for any reason and whoever ended it, the host calls the `onEnded` handler with
a summary:

```typescript
interface AgentSessionEnded {
  session: string;
  parent?: string;
  workspaceRef?: string;
  ref: string;
  provider: string;
  kind: "local" | "host" | "remote";
  title?: string;
  outcome: "done" | "failed" | "cancelled" | "limit";
  startedAt: string;
  endedAt: string;
  agent?: string;
  agentVersion?: string;
  model?: string;
  effort?: "low" | "medium" | "high";
  access: "read" | "write";
  head?: string;
}
```

The event carries no `state`, since it is always `ended`. [The field table](#7-the-field-table)
says when each field is present and what it means. Its `head` is the last head the host observed
for the session's branch, and is absent when the host never observed one. After a cancel the agent
may still move the branch until the provider confirms it stopped.

The event is a summary only. It carries no transcript and no final text; a handler that needs the
agent's words calls `agent_session_read`.

**Guarantee: at least once.** Every session that ends produces an event, and the host keeps trying,
with growing pauses and across a host restart, until the handler returns successfully or 24 hours
have passed. An event still undelivered after 24 hours is dropped and recorded where the owner can
see it. The same event may arrive more than once. It may arrive after a later
`agent_session_list` already shows the session ended, and it may arrive before the
`agent_session_start` call that began the session has returned. Key every effect on `session`:
publish with the session id as the event id, or check your own record before writing a second
time.

**Guarantee: no event without a grant.** While `agent_sessions` or the `onEnded` handler is not
approved, no event is delivered and none is kept for later. A realm that may have missed events
reconciles with `agent_session_list({ state: "ended" })`, reading on with `after` until no `next`
comes back. That list is the authority on what ended within the
[retention period](#agent_session_list). The event, and each retry of it, runs in the context the
session started in; see **Guarantee: callbacks run in the session's context** under
[`agent_session_start`](#agent_session_start).

The handler runs like any other dispatch, with the same budgets. It may start a new session, for
example to retry on another provider, and that start counts against the ticket as usual.

## 5. Workspaces

A realm that declares `workspace: project` may give a session a folder to work in. It names a
project, and optionally a `base` and a `branch`, and the host does the rest. A start takes one of
four forms:

- `workspace: { project: "importer" }` works from the project's default branch. The host makes a
  new branch named `session/` followed by the first 12 characters of the session id, such as
  `session/s-81f3c09a2d`.
- `workspace: { project: "importer", base: "release-2" }` makes a new `session/<12 characters>`
  branch from `release-2`.
- `workspace: { project: "importer", branch: "task-42-fix" }` works on `task-42-fix`. If that
  branch does not exist, the host makes it from the project's default branch.
- `workspace: { project: "importer", base: "release-2", branch: "task-42-fix" }` works on
  `task-42-fix`. If that branch does not exist, the host makes it from `release-2`. If it exists,
  it is used as it is, never reset, and `base` is not used.

The rules:

- `project` is the name of a project the owner has set up in the host, 1 to 128 characters. The
  realm gets the name from the owner, for example as a field on its own item. It never names a
  folder, and the host never tells it where the project lives.
- Every form runs in a fresh working copy made for the session, never in the project's own
  checkout, so sessions that change files do not disturb each other. The owner's folder is never
  switched to another branch, even when the owner has the session's branch checked out there.
- The agent is started in the session's working copy (see
  [how agents are reached](#10-how-agents-are-reached) for what that launch does and does not
  limit). A read session changes no file anywhere.
- The `session/` branch the host makes is always new. A named branch that already exists is used
  as it is, never reset.
- The project's default branch is never a session's branch. A branch that another session holds is
  refused. A session holds its branch while it is open, and after it ends by cancel, revocation or
  a stood-down agent until the provider confirms the agent stopped. The refusal is the same
  whichever realm's session holds the branch. A `base` that does not exist in the project is
  refused, whether or not the named branch exists. Each of these is refused with
  `AGENT_SESSION_INVALID`, and the message names the reason.
- Before the realm holds the approval for the project, the host checks only the shape of the
  workspace fields and the branch naming rule. Whether the project exists, whether `base` exists,
  whether a branch is the default branch, and whether another session holds it are checked only
  once the realm holds the project approval. Until then every other workspace problem is reported
  as the pending project approval, with `AGENT_WORKSPACE_CONSENT`, or `AGENT_SESSION_CONSENT` when
  other approvals are missing too. So a realm learns which branches are in use only in a project
  the owner approved for it.
- `base` and `branch` each start with a letter or digit, then up to 199 more letters, digits, `.`,
  `_`, `/` or `-`. Neither may contain `..` or `//`, or end in `/`. No part between slashes may
  start or end with `.`, or end with `.lock`. Any other name is refused with
  `AGENT_SESSION_INVALID`, and the message states this rule.
- The session's `workspaceRef` is the branch the session works on, whichever form made it. It is
  present whenever the start asked for a workspace, with the same value in the start answer, the
  summary and the ended event.

**Guarantee: approval is per project and held by the host.** The first session to use a project
asks the owner, naming the project and the realm, and the prompt tells the owner when no project
has that name. The answer covers that project for every later session of the realm, on any
provider and with any agent, until the owner withdraws it. A realm never sees the approval, cannot grant it, and
learns of it only through `AGENT_SESSION_CONSENT` or `AGENT_WORKSPACE_CONSENT` while it is missing.

When a session ends, its branch and the commits on it remain the owner's. A realm cannot
delete a branch or a working copy.

## 6. Provider kinds

A provider kind says where an agent runs. It is a category, never a vendor or a product. The
contract has three:

- `local`: the owner's own agent tool on the owner's own machine. It is the only kind a host offers
  today.
- `host`: the host's own agent, under the owner's existing budgets. Reserved.
- `remote`: an agent that runs elsewhere, under a key the owner chose. Reserved.

A realm may declare `host` and `remote` now, so it need not change when a host offers them. Until
one does, `agent_session_providers` lists no provider of a reserved kind, and a start that names a
reserved kind the realm declared is refused with `AGENT_PROVIDER_UNAVAILABLE`.

**When no provider is ready.** A provider the owner has that cannot start a session now is listed
with `state: "unavailable"`. An installation with no local agent tool, such as a server deployment,
lists no `local` provider at all, so a realm that declares only `local` gets an empty list there
and should say so on its page rather than fail. A start by bare kind with nothing of that kind ready
is refused with `AGENT_PROVIDER_UNAVAILABLE`, carrying the no-ready message that
[refusals](#11-refusals) gives. That message names the declared kinds that do have a ready provider.

## 7. The field table

This table is the reference for the start answer, `SessionSummary` and the ended event. A field
means the same thing wherever it appears. `always` means the field is always present, `no` means
it never is, and `when` gives the condition for it to be present.

| Field | Start answer | SessionSummary | Ended event | Meaning |
| --- | --- | --- | --- | --- |
| `session` | always | always | always | The session id. |
| `state` | always | always | no | The session's state. The ended event is always `ended` and does not carry it. |
| `parent` | when started with `parent` | when started with `parent` | when started with `parent` | The parent session's id. |
| `workspaceRef` | when a workspace was asked for | when a workspace was asked for | when a workspace was asked for | The branch the session works on (see [workspaces](#5-workspaces)). The same value in all three. |
| `ref` | no | always | always | The ref the realm passed to start. |
| `provider` | no | always | always | The id of the provider the session runs on. This is the effective provider, also when the start named a bare kind. |
| `kind` | no | always | always | The provider's kind: `local`, `host` or `remote`. |
| `title` | no | when given | when given | The title the start passed. |
| `outcome` | no | when ended | always | How the session ended: `done`, `failed`, `cancelled` or `limit`. |
| `startedAt` | no | always | always | When the session started, as an ISO-8601 instant. |
| `endedAt` | no | when ended | always | When the session ended, as an ISO-8601 instant. |
| `lastText` | no | when the agent has said something | no | The agent's latest message, cut to 1,000 characters. A summary a page receives never carries it. |
| `agent` | no | when started with `agent` | when started with `agent` | The name of the agent the session runs as. |
| `agentVersion` | no | when started with `agent` | when started with `agent` | An opaque string naming the signed version of the agent the session is bound to. |
| `model` | no | when the provider reports it (always when the start named one) | when the provider reports it (always when the start named one) | The effective model. |
| `effort` | no | when the provider reports it (always when the start named one) | when the provider reports it (always when the start named one) | The effective effort. |
| `access` | no | always | always | The session's `read` or `write` access. It is not the provider's `access` in `agent_session_providers`, which says how the agent is signed in. |
| `head` | no | when a workspace was asked for and its working copy is ready | when a workspace was asked for and the host observed a head for its branch | The full commit id at the tip of the session's branch. In a summary it is as of the last finished turn or the moment the host last looked. In the ended event it is the last head the host observed, and it is absent when the host never observed one. |

## 8. Turn receipts

A session started with `stayOpen: true` can take many turns. When such a session finishes a turn
and goes `idle`, the host delivers a turn receipt to the declaration's `onTurn` handler (see
[section 1](#1-declaring-agent-sessions)):

```typescript
interface AgentSessionTurn {
  session: string;
  ref: string;
  rev: number;
  state: "idle";
  head?: string;
  dirty?: boolean;
}
```

- `rev` is the transcript revision at the end of the turn, the same counter `agent_session_read`
  returns. The `rev` values for one session only grow.
- `head` is the commit id at the tip of the session's branch, and `dirty` is `true` when the
  working copy holds uncommitted changes and `false` when it does not. Both are present only when
  the session has a workspace, and absent for a session with no workspace.
- A receipt's key is `session` and `rev` together.

Receipts are delivered only for `stayOpen` sessions. The first turn counts: a receipt arrives the
first time the session goes idle after its start, and again after every later turn that ends idle.
A turn that ends the session produces the [ended event](#4-the-ended-event) and no receipt, and a
turn that stops at `needs_input` produces none.

**Guarantee: at least once.** A receipt is delivered the way the ended event is: retried with
growing pauses and across a host restart for up to 24 hours, then dropped and recorded where the
owner can see it. While `agent_sessions` or the `onTurn` handler is not approved, no receipt is delivered and
none is kept for later. A receipt may arrive more than once, out of order, or after the session has
moved on to another turn or ended. Key every effect on `session` and `rev`, and read the session's
current state with `agent_session_list`. Each delivery runs in the context the session started in;
see **Guarantee: callbacks run in the session's context** under
[`agent_session_start`](#agent_session_start).

A receipt looks like this:

```json
{
  "session": "s-2e6b90d4c1f87a35",
  "ref": "task/42",
  "rev": 4,
  "state": "idle",
  "head": "9b1e4d7a2c5f8e0b3d6a9c2f5e8b1d4a7c0e3f6b",
  "dirty": false
}
```

This handler files each finished turn once on the task's stream, however many times the receipt
arrives. To know where the session is now, the realm lists it with `agent_session_list` rather than
trusting the latest receipt.

```typescript
export const turnFinished = async (turn, ctx) => {    // onTurn
  await ctx.gateway.channel.publish({
    source: "turns",
    eventId: `${turn.session}/${turn.rev}`,       // a repeated receipt files nothing new
    streamId: turn.ref,
    occurredAt: new Date().toISOString(),
    payload: { session: turn.session, rev: turn.rev, head: turn.head, dirty: turn.dirty },
  });
  return {};
};
```

## 9. Sessions in Cypher

Every session is a node of the host type `AgentSession`. Its properties mean the same as the
fields of the same name in [the field table](#7-the-field-table):

| Property | Meaning |
| --- | --- |
| `id` | The session id. |
| `owner` | The realm installation that started the session: an opaque value, stable while the realm stays installed. A different realm later installed under the same name has a different value. |
| `ref` | The ref the realm passed. |
| `provider` | The id of the provider the session runs on. |
| `state` | One of the four states. |
| `outcome` | Present once ended. |
| `startedAt`, `endedAt` | Timestamps; `endedAt` once ended. |
| `workspaceRef` | The branch the session works on, when a workspace was asked for. |
| `parent` | The parent session's id, for a subsession. |
| `agent` | The name of the agent the session runs as, when started with `agent`. |
| `agentVersion` | An opaque string naming the signed version of the agent the session is bound to, when started with `agent`. |
| `model` | The effective model, when the provider reports it. |
| `effort` | The effective effort, when the provider reports it. |
| `access` | The session's `read` or `write` access. |
| `head` | The full commit id at the tip of the session's branch, when a workspace was asked for and its working copy has been made. |

A realm's query sees only the `AgentSession` nodes it owns in the context the query runs in, and
each only until its [retention period](#agent_session_list) ends. The owner sees all of their own. A
realm cannot declare `AgentSession`, add properties to it, or write it through a write proposal.
The node may trail a change by a few seconds; `agent_session_list` answers the current state.

There is no edge between a session and a realm's item. A realm joins them by value, on `ref`:

```typescript
const { rows } = await ctx.gateway.cypher.query({
  cypher: `MATCH (t:CodingTask), (s:AgentSession)
           WHERE t.id = $task AND s.ref = $ref
           RETURN s.id AS session, s.state AS state, s.outcome AS outcome
           LIMIT 20`,
  params: { task: "42", ref: "task/42" },
});
```

The usual rules of the [graph-query profile](HOSTED_EXECUTION.md#captured-graph-query-profile)
apply, including its `cypher_query` approval. Choosing refs that are a stable property of the item
(`task/<id>`) is what makes the join a single equality.

## 10. How agents are reached

These are guarantees to the owner. A realm can rely on them, and cannot change them.

- A `local` session runs the owner's own installed local agent tool, on the owner's own machine,
  under the owner's own sign-in to that tool. The host drives the tool; it does not install it,
  sign it in, or hold its login.
- The host never handles a login for any provider: it does not read, store, copy or refresh one,
  and never signs an agent in on the owner's behalf somewhere else.
- The owner may choose, for any one local agent tool, to run it on their own key instead of their
  sign-in. That is the owner's choice, made in the host and never by a realm, and the default is
  always the owner's own sign-in. The key comes from the owner's own stored credentials, reaches
  that tool only while the owner's choice stands, and is never shown to a realm. The provider's
  `access` is then `key`.
- A `remote` session, a reserved kind, uses a key the owner chose for that provider. A realm never
  sees it.
- A `host` session, a reserved kind, runs the host's own agent, under the owner's existing budgets.
- Which kinds a host offers, and what a realm sees when no provider is ready, is in
  [provider kinds](#6-provider-kinds).
- A session belongs to the owner who was signed in when it started. Another owner of the same host
  never sees it, and a local session refuses to run under a different sign-in than the one it
  started with.
- An agent in a session without `agent` reaches the owner's tools, including a realm's published
  tools, the same way any agent the owner connects does, under the approvals that already exist.
  Starting a session grants the agent nothing new.
- The agent's tool calls and host calls run as the owner. A session started with `agent` acts
  with that agent's signed authority. It covers what the agent does through the owner's tools and
  through host calls: the host checks each of those effects against the signed version the session
  is bound to. At stage `observing` each of those effects is refused and reported, as
  [the README says for routines](README.md#stage-off-duty-observing-on-duty).
- A `local` agent tool's own shell and file edits fall outside signed authority. The host's launch
  limits two things only: what the tool's environment carries, built from an allowlist with no
  provider keys and no repository credentials, and where the tool starts, which is the session's
  working copy, or an empty folder the host makes for the session when it has no workspace. It
  does not limit where the tool can write or read on the owner's machine. The one key such a tool
  can get is the owner's own, when the owner chose to run it on a key as described above. The host
  does not refuse a start that names `agent` on a `local` provider for this reason.
- A session started with `access: "read"` changes no file, and every effect it attempts through the
  owner's tools or through host calls is refused.

## 11. Refusals

Every refusal rejects with an error carrying a `code` and a message. The message names what was
refused and the lever that fixes it, so the person or the model reading it can act. It contains only
values the realm supplied or may already see: its own refs and titles, its declared kinds, provider
ids from its own list. The same call refused for the same reason gets the same message.

| Code | When | Message |
| --- | --- | --- |
| `AGENT_SESSIONS_NOT_DECLARED` | The realm declares no `agentSessions`. | "This realm cannot start agent sessions because it declares no agentSessions block. Add agentSessions to realm.ts with the provider kinds it needs, then reinstall." |
| `AGENT_SESSIONS_NOT_GRANTED` | Any operation other than `start` while the owner has not approved `agent_sessions`, or any operation, `start` included, once the owner has declined or revoked it. A `start` while the resource is unasked or pending is refused with `AGENT_SESSION_CONSENT` instead. | "The owner has not allowed this realm to run agent sessions. Ask the owner to approve agent sessions for this realm." If the owner declined: "The owner declined agent sessions for this realm. Do not start sessions unless the owner asks; the owner can change this in the realm's settings." |
| `AGENT_PROVIDER_UNKNOWN` | `provider` is a kind the realm did not declare, or not a kind or an id at all. | "Provider 'cloud' is not one this realm may use. Declared kinds: local, host. Pass one of these kinds, or an id from agent_session_providers." |
| `AGENT_PROVIDER_UNAVAILABLE` | A start names a provider, or a kind, that exists but cannot start a session now, or a reserved kind no host offers yet. Used only by `start`. | The message gives one reason and its lever. Not installed: "Provider 'p-2' is not available now: its local agent tool is not installed on this machine. Ready providers of kind local: p-1. Start with one of them, or ask the owner to install the tool." Signed out: "... it is signed out. ... or ask the owner to sign in." Machine not connected: "... the owner's machine that runs it is not connected. ... or start again once the owner is back." Other: "... it cannot start sessions right now. ... or try again later." When no provider of the kind is ready, the lever lists only the realm's declared kinds that have a ready provider: "No host provider is available in this installation. Ready kinds this realm may use: local." With none: "No provider this realm may use is ready. Tell the owner, and try again later." |
| `AGENT_PROVIDER_UNREACHABLE` | `say` or `read` while the session's provider cannot be reached, or `say` when the host cannot tell whether the provider took the message. | "The provider running session 's-81f' cannot be reached. Try again later, or cancel the session to free its slot." When delivery is uncertain: "The provider running session 's-81f' did not confirm the message. It may still arrive; read the session before sending it again." |
| `AGENT_SESSION_LIMIT` | The ticket already has `maxConcurrent` open sessions, or the installation has reached the host's ceiling on open sessions (proposed: 12), or the provider is refusing new sessions because it is busy. | "Ticket 'task/42' already has 3 open sessions, the most this realm allows. Cancel one with agent_session_cancel, or start again after one ends." At the ceiling: "This realm already has 12 open sessions, the most the host allows for one installation. Cancel one, or start again after one ends." Provider busy: "Provider 'p-1' is not taking new sessions right now. Start again later, or use another provider." |
| `AGENT_SESSION_CONSENT` | Something the start needs other than the project is not yet approved: the `agent_sessions` resource or the ticket for this provider kind, with or without the project. One prompt asks for all of them. When the project is the only approval missing, the code is `AGENT_WORKSPACE_CONSENT`. | "Waiting for the owner to allow: agent sessions for this realm; local sessions for 'Where does the importer drop rows?' (task/42); project 'importer'. They have been asked once for all of these; start again after they agree." With no title, the ticket is named by its ref alone. If the owner declined the ticket: "The owner declined local sessions for 'task/42'. Do not start again for this ticket unless the owner asks; the owner can change this in the realm's settings." |
| `AGENT_WORKSPACE_NOT_DECLARED` | A start names a `workspace` but the declaration says `none`. | "This realm declares workspace: none, so a session cannot have a project. Remove workspace from the start, or declare workspace: project and reinstall." |
| `AGENT_WORKSPACE_UNKNOWN` | No project of that name, found once the realm holds the approval for that project. Before then the start is refused as waiting for the project approval. | "There is no project named 'importr'. Check the name with the owner, or ask them to add the project." |
| `AGENT_WORKSPACE_CONSENT` | The project approval is the only approval the start is missing, asked or not, on the first start and on every retry; or the owner has declined the project (then whatever the ticket's answer, and with no prompt). | "The owner has not yet allowed agents to work in project 'importer'. They have been asked; start again after they agree." If declined: "The owner declined agents in project 'importer'. Start without a workspace, or ask the owner." |
| `AGENT_SESSION_AGENT_UNKNOWN` | `agent` names no agent this realm declares, including an agent another realm declares. | "This realm declares no agent named 'reviwer'. Name an agent from this realm's agents/ folder, or leave agent out to start the session for the realm itself." |
| `AGENT_SESSION_AGENT_UNSIGNED` | The agent is declared but has no signed version. | "Agent 'reviewer' has no signed version, so it cannot run a session. Ask the owner to have its sponsor sign it, or leave agent out." |
| `AGENT_SESSION_AGENT_STOOD_DOWN` | The agent is not adopted, has no sponsor, or is at stage `off`, or the owner's world is halted; or it is at stage `observing` and the start asked for write access. | The message names which. World halted: "Agent 'reviewer' cannot work while the owner's world is halted. Start again after the owner resumes it." Not adopted: "Agent 'reviewer' is not adopted in this world. Ask the owner to adopt it, or leave agent out." No sponsor: "Agent 'reviewer' has no sponsor. Ask the owner to find one, or leave agent out." Off duty: "Agent 'reviewer' is off duty. Ask the owner to put it on duty, or leave agent out." Observing: "Agent 'reviewer' is observing, so it may only read. Start with access: 'read', or ask the owner to put it on duty." |
| `AGENT_SESSION_AGENT_BUDGET` | The agent's budget has no room for another session. | "Agent 'reviewer' has no budget left for another session. Start again after one of its sessions ends, or ask the owner to raise its budget." |
| `AGENT_SESSION_MODEL_UNAVAILABLE` | The provider does not offer the named `model` or `effort`, or cannot confirm the model and effort it runs with before the prompt reaches the agent. | "Provider 'p-1' does not offer model 'general-9'. Name a model the provider offers, or leave model out to use its default." For effort: "Provider 'p-1' does not offer effort 'high'. Ask for a lower effort, or leave effort out to use its default." Cannot confirm: "Provider 'p-2' cannot confirm its model before a session starts, so it cannot take model or effort. Leave both out, or use another provider." |
| `AGENT_SESSION_MODEL_NOT_APPLIED` | The provider confirmed a different model or effort than the one asked for, before the prompt or any tool reached the agent. Nothing ran: the host does not list the session, delivers no ended event or turn receipt for it, and counts nothing against the ticket's `maxConcurrent` or the agent's budget. | The message names both. The effective model it names is one the realm may see, since a summary of a started session would carry it. "Provider 'p-1' would run model 'general-1', not 'general-2' as asked, so nothing was started. Start again with model 'general-1', or leave model out, or use another provider." For effort: "Provider 'p-1' would run with effort 'medium', not 'high' as asked, so nothing was started. Start again with effort 'medium', or use another provider." |
| `AGENT_SESSION_ACCESS_UNSUPPORTED` | `access: "read"` on a provider that cannot enforce it. | "Provider 'p-2' cannot hold a session to read access. Start on a provider that can, or start with access: 'write' if the session may change files." |
| `AGENT_SESSION_REF_TOO_LONG` | A start's `ref` is longer than 256 characters. A list filter that is too long is `AGENT_SESSION_INVALID`. | "ref is 312 characters; the limit is 256. Use a shorter key, such as the item's id." |
| `AGENT_SESSION_NOT_OWNED` | The session id, or a start's `parent`, is unknown, belongs to another realm, owner or confidentiality context, or names a session the host has forgotten after its retention period. | "No session 's-81f' belongs to this realm. Use a session id returned by agent_session_start or agent_session_list." |
| `AGENT_SESSION_ENDED` | `say` to an ended session, or a start whose `parent` has ended. | "Session 's-81f' has ended (outcome: done). Start a new session to continue the work." For a parent: "Parent session 's-81f' has ended (outcome: done). Start without a parent, or under a session that is still open." |
| `AGENT_SESSION_AWAITING_OWNER` | `say` while the agent waits for the owner to allow an action in the host. | "Session 's-81f' is waiting for the owner to allow an action in the host. Try again after the owner answers." |
| `AGENT_SESSION_READ_FROM_PAGE` | `read` in an invocation a page started. | "A page cannot read a session's messages. Call realm.sessions.open(session) to show it; read from a handler that runs without a page, such as onEnded." |
| `AGENT_SESSION_INVALID` | A field is missing, blank, out of range, or unknown; a branch name breaks the rule in [workspaces](#5-workspaces); a list's `ref` or `refPrefix` is outside 1 to 256 characters, or its `after` is not a cursor the host gave for the same filters. Once the realm holds the project approval, also: the branch is the project's default branch, another session holds it, or `base` does not exist in the project. | "agent_session_start does not accept 'priority'. Accepted fields: provider, prompt, ref, title, workspace, stayOpen, parent, agent, model, effort, access." For a branch: "branch 'fix..retry' is not a usable branch name. A branch starts with a letter or digit, uses only letters, digits, '.', '_', '/' and '-', has no '..' or '//', and does not end in '/'. No part between slashes starts or ends with '.' or ends in '.lock'." Default branch: "branch 'main' is the project's default branch, which a session may not work on. Name a branch of its own, for example 'task-42'." In use: "branch 'task-42' is held by another session. Name a different branch, or start again after that session ends." Unknown base: "base 'release-9' does not exist in project 'importer'. Name a branch the project has as base, or leave base out to start from the default branch." |

**Guarantee: another realm's session is indistinguishable from none.** An id that belongs to
another realm, another owner or another confidentiality context is refused with `AGENT_SESSION_NOT_OWNED` and the same message as an
id that does not exist, so a realm cannot learn that someone else's session exists.

The single fixed refusal message of other gateway calls does not apply here. Like the
[model call](TYPESCRIPT_REALMS.md#the-model-call) and the
[assistant call](HOSTED_EXECUTION.md#the-assistant-call), these refusals carry a code, because a
realm must be able to tell "ask the owner" from "pick another provider". A page's
`realm.sessions.open` is the exception: it keeps the bridge's answers, the busy answer and one
fixed message for every other refusal.

## 12. Worked examples

### Coding: research on two local agents for one task

The board's "Start research" button calls `coding.startResearch` for a task. The handler picks two
ready local providers from the list, never from a list of vendor ids it keeps itself, and starts one
session on each under the task's ref. Listing providers needs the `agent_sessions` grant, so until
the owner has granted it the handler starts one session by the bare kind `local`, and that start
asks the owner for everything at once. The prompt tells the agent to record what it finds with the
realm's own tool, so findings come back as the realm's own records, and the board reads them with
the Cypher it already has.

```typescript
const waitingForOwner = (e) =>
  e.code === "AGENT_SESSION_CONSENT" || e.code === "AGENT_WORKSPACE_CONSENT";

export const startResearch = async (input: { task: string; question: string; project: string }, ctx) => {
  const ref = `task/${input.task}`;
  let ids = ["local"];        // before the grant, start by bare kind; that start asks the owner
  try {
    const { providers } = await ctx.call("agent_session_providers", {});
    ids = providers.filter((p) => p.kind === "local" && p.state === "ready").slice(0, 2).map((p) => p.id);
    if (ids.length === 0) return { started: [], note: "No local agent is available here." };
  } catch (e) {
    if (e.code !== "AGENT_SESSIONS_NOT_GRANTED") throw e;
  }
  const started = [];
  for (const id of ids) {
    try {
      started.push(await ctx.call("agent_session_start", {
        provider: id,
        ref,
        title: input.question,
        workspace: { project: input.project },
        prompt: `${input.question}\n\nRecord each finding with the coding realm's record findings tool for task ${input.task}.`,
      }));
    } catch (e) {
      if (waitingForOwner(e)) return { started, waiting: true };  // the owner has been asked
      throw e;
    }
  }
  return { started };
};

export const sessionEnded = async (event, ctx) => {    // onEnded
  if (event.outcome === "done") return {};
  await ctx.gateway.channel.publish({
    source: "questions",
    eventId: `unfinished-${event.session}`,        // the same event twice files once
    streamId: event.ref,
    occurredAt: event.endedAt,
    payload: { ref: event.ref, title: event.title, outcome: event.outcome,
               text: "Research session did not finish" },
  });
  return {};
};
```

If the owner chose **Approve all**, the button starts both at once with no prompt. Otherwise the
first start for `task/42` asks the owner, once, for everything it needs; the handler treats
`AGENT_SESSION_CONSENT` and `AGENT_WORKSPACE_CONSENT` alike, starts nothing more, and the page says
it is waiting. When the owner
agrees, pressing the button again starts both. Partial starts are fine: if the second start is
refused for another reason, the first session keeps running and the board shows what started. The board lists
them with `agent_session_list({ ref: "task/42" })` and opens one with `realm.sessions.open`. A
session that does not end `done` (`failed`, `cancelled` or `limit`) files an open question on the
task, once, however many times the event arrives within the journal's deduplication window.

### Research: fanning a topic out to the host's own agent

This example needs a `host` provider, a [reserved kind](#6-provider-kinds) that no host offers yet.
Until one does, every start in it is refused with `AGENT_PROVIDER_UNAVAILABLE`.

The research realm declares `providers: ["host"]`, `workspace: "none"` and `maxConcurrent: 3`, and
runs in an installation with no local agent tools, where `agent_session_providers` lists only the
host's agent. For each topic, its daily run starts one session per sub-question under the topic's
ref for that day:

```typescript
export const researchDaily = async (input: { topic: string; day: string; questions: string[] }, ctx) => {
  const ref = `topic/${input.topic}/${input.day}`;          // for example topic/7/2026-11-13
  for (const q of input.questions.slice(0, 3)) {
    await ctx.call("agent_session_start", { provider: "host", ref, title: q, prompt: q });
  }
  return {};
};

export const sessionEnded = async (event, ctx) => {    // onEnded
  if (event.outcome !== "done") return {};
  const texts = [];
  let afterRev = 0;
  for (;;) {                                         // read on until nothing is left
    const { parts, rev, truncated } = await ctx.call("agent_session_read", { session: event.session, afterRev });
    texts.push(...parts.filter((p) => p.from === "agent" && p.kind === "message").map((p) => p.text));
    if (!truncated) break;
    afterRev = rev;
  }
  // finished parts never change, so a redelivered event reads the same answer
  const answer = texts.join("\n\n");
  await ctx.gateway.channel.publish({
    source: "sections",
    eventId: event.session,                         // redelivery files nothing new
    streamId: event.ref,
    occurredAt: event.endedAt,
    payload: { ref: event.ref, question: event.title, answer },
  });
  return {};
};
```

The handler reads from `rev` until `truncated` is false before it publishes, so a long answer is
never published as its first page alone. Using the session id as the event id stops a redelivered
event from filing a second section only within the journal's
[deduplication window](HOSTED_EXECUTION.md#capacity); a retry that arrives after the id has left that
window is appended again.

`host` sessions need no per-ticket consent, so the schedule runs unattended once the owner has
approved `agent_sessions` and both handlers. A fourth sub-question would be refused with
`AGENT_SESSION_LIMIT`; the realm starts it from `onEnded` when one of the first three ends. Nothing
in this realm changes when it moves to an installation that also has local agent tools.

## 13. Limits at a glance

| What | Proposed limit |
| --- | --- |
| `maxConcurrent` | 1 to 3 open sessions per ticket |
| Open sessions per installation | 12, the host's ceiling |
| Ended event delivery | retried for up to 24 hours |
| `ref` | 1 to 256 characters |
| `title` | 200 characters |
| `prompt`, `say` text | 64 KiB |
| `project` | 1 to 128 characters |
| `model` | 1 to 128 characters |
| Turn receipt delivery | retried for up to 24 hours |
| `list` | 1 to 100 summaries, default 50 |
| `read` | 200 parts or 1 MiB per answer |
| Transcript part | 256 KiB |
| Ended session kept | at least 30 days after it ends |
| Idle period before an idle stayOpen session ends done | 24 hours |
| `lastText` | 1,000 characters |
