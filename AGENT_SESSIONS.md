# Agent sessions: a realm addresses agents through committed intents

> **Status: proposed capability, contract version 1.** No host implements any part of this yet. A
> host that does advertises it (see [is the host ready](#2-is-the-host-ready)), and a realm uses the
> names below only when it sees that. On a host that does not advertise it, `ctx.call` with any of
> these names is refused like any other unknown name (see
> [the model call](TYPESCRIPT_REALMS.md#the-model-call)). The limits quoted are proposed reference
> values.

A realm can store, query and show work. With this capability it can also cause work: it asks one of
the owner's agents to start on one of its items, says more to a run that is already going, or stops
one, and it hears what happens to that run. The coding realm asks an implementer to work a task from
its board and hears when the turn ends; the research realm fans a topic out to several agents.

A realm never starts work by calling the host and hoping the call sticks. A host effect made during
a handler is not undone when the handler later fails (see
[hosted execution](HOSTED_EXECUTION.md)), so a start made that way could run for a task the realm
never saved. Instead the realm writes what it wants, an **intent**, into its own store in the same
transaction as the change it belongs to. The host collects the committed intent after the
invocation has ended, decides once, and hands its answer back to the realm through handlers the
realm declares. Nothing depends on a page staying open: the host finds and finishes every committed
intent at the end of the invocation, at startup and on a schedule.

What the realm holds is small on purpose: the run ids the host gives it, its own items, and the
lifecycle facts it is sent. The transcript, the agent's sign-in, the folder on disk and every
confirmation stay with the host. A realm never renders a transcript and never sees a path.

## Contents

1. [Words used here](#1-words-used-here)
2. [Is the host ready](#2-is-the-host-ready)
3. [Declaring agent sessions](#3-declaring-agent-sessions)
4. [Host calls](#4-host-calls)
5. [The commit boundary](#5-the-commit-boundary)
6. [The intent handlers](#6-the-intent-handlers)
7. [The answer](#7-the-answer)
8. [Lifecycle delivery and the turn receipt](#8-lifecycle-delivery-and-the-turn-receipt)
9. [Start fields](#9-start-fields)
10. [Identity and authority](#10-identity-and-authority)
11. [Workspaces](#11-workspaces)
12. [Refusals](#12-refusals)
13. [The field table](#13-the-field-table)
14. [Conformance cases](#14-conformance-cases)
15. [A worked example](#15-a-worked-example)
16. [Limits at a glance](#16-limits-at-a-glance)
17. [What this replaces](#17-what-this-replaces)

## 1. Words used here

| Word | Meaning |
| --- | --- |
| **Actor** | An agent the realm may address. It is named by the agent's name, and it is either an agent this realm declares under [`agents/`](README.md#agents-agents-and-their-routines) or one the owner lists for it at approval. |
| **Subject** | The realm's own item a run is about, written `{ kind, ref }`, such as `{ kind: "task", ref: "task/42" }`. The host stores it, compares it exactly and never interprets it. |
| **Run** | One actor engaged with one subject. There is at most one open run per installation, subject and actor. A run owns the transcript and the workspace. It is `requested`, `running`, `idle`, `needs_input`, `stopping` or `ended`, and an ended run has an outcome: `succeeded`, `failed`, `stopped`, `lost` or `unknown`. An `idle` run holds no process and costs nothing until it is said something or stopped. |
| **Turn** | One start or one follow-up on a run, numbered from 1 in the order the host accepted them. |
| **Intent** | A row the realm writes in its own store asking for one operation: `start`, `say` or `stop`. It carries the ticket the host issued for it. |
| **Ticket** | An opaque string the host issues for one intent. It ties the committed row to the owner's authority at the moment it was asked for. A realm stores it as it came and never builds, parses or compares one. |
| **Offer** | The host's record of an issued ticket: who asked, the exact command, and what became of it. A realm never sees an offer, only its effects. |
| **Answer** | What the host decided for a committed intent: a receipt or a refusal (see [the answer](#7-the-answer)). Every committed intent gets exactly one. |
| **Subject mark** | An opaque string the realm changes whenever it changes a subject. The host compares two marks for one subject to see that a commit changed it, and never reads one. |
| **Generation** | One published state of the installation's store. Everything one invocation changed is published together as one new generation, or not at all. |

## 2. Is the host ready

A host that implements this contract says so in two places:

- in its [support statement](HOSTED_EXECUTION.md#host-support-statements), as the capability
  `agent-sessions` with the contract versions it accepts, today `1`;
- to every handler, as `ctx.host.capabilities`, a read-only list of strings that includes
  `"agent-sessions/1"` while the capability is accepting new use.

```typescript
if (!ctx.host?.capabilities?.includes("agent-sessions/1")) {
  return { ok: false, reason: "This host cannot run agents yet." };
}
```

A realm never finds out by calling a name to see what happens. On an older host an unknown name can
resolve to a sibling handler or an API operation of the realm's own, so the realm checks the
capability first and uses the names in [host calls](#4-host-calls) only when it is there.

**Turning it off.** The owner or the operator can switch the capability off for an installation or
for the whole host. Off means it stops accepting new use, and nothing already accepted is dropped:

- `"agent-sessions/1"` leaves `ctx.host.capabilities`, and `actor_intent` refuses `start` and
  `say` with `RELAY_CLOSED`.
- `actor_intent` still issues tickets for `stop`, and `actor_list` and `actor_run_read` still
  answer, so a realm can read and stop what it already has.
- The host keeps collecting, deciding and settling every intent that was already committed, and
  keeps delivering lifecycle events, until each accepted run is ended or recorded as `unknown`.
  An intent is decided under the rules in force when the host decides it, whenever it was
  committed, so a `start` the host decides after the switch is answered `RELAY_CLOSED`. That
  answer is stored and settled like any other: committed work is never dropped.
- The realm's runs, intents and events are kept. Switching it back on changes nothing that was
  decided while it was off.

A realm keeps its intent handlers declared while it has any intent that is not released, whether
or not the capability is on.

## 3. Declaring agent sessions

A captured realm asks for agent sessions with a top-level `agentSessions` field in `realm.ts`:

```typescript
export default defineRealm({
  name: "coding",
  version: "0.5.0",
  host: "wasm",
  execution: "captured",
  handlers: {
    runTask: { namespace: "coding" },
    intentRead: { namespace: "coding" },
    intentSettle: { namespace: "coding" },
    intentRelease: { namespace: "coding" },
    runEvent: { namespace: "coding" },
  },
  agentSessions: {
    version: 1,
    actors: ["planner", "implementer", "reviewer"],
    workspace: "project",
    intents: {
      read: "coding.intentRead",
      settle: "coding.intentSettle",
      release: "coding.intentRelease",
    },
    onEvent: "coding.runEvent",
  },
});
```

| Field | Rule |
| --- | --- |
| `version` | Required. The contract version, `1`. A version the host does not accept refuses the declaration, naming it. |
| `actors` | Required. 1 to 32 agent names, each once, each 1 to 64 lowercase letters, digits and dashes, starting with a letter. This is the list the owner approves; the realm can address no other agent. |
| `workspace` | `none` (the default) or `project`. With `none`, a start that names a workspace is refused. With `project`, a start may name one of the owner's projects; see [workspaces](#11-workspaces). |
| `intents.read` | Required. A handler this realm declares, written `namespace.verb`. It answers which intent rows carry a ticket, and the subject mark; see [the read handler](#the-read-handler). |
| `intents.settle` | Required. A declared handler that records the host's answer on an intent row; see [the settle handler](#the-settle-handler). |
| `intents.release` | Required. A declared handler that lets the realm delete a settled intent row; see [the release handler](#the-release-handler). |
| `onEvent` | Optional. A declared handler that receives [lifecycle events](#8-lifecycle-delivery-and-the-turn-receipt) in order. Left out, the realm hears nothing and reads its runs with `actor_run_read`. |

Any other field is refused. A name in `intents` or `onEvent` that the realm does not declare
refuses the declaration. A refused declaration is a load problem naming the field; the rest of the
realm loads, and the realm is treated as declaring no agent sessions.

**Guarantee: without the declaration, every call is refused.** A realm with no `agentSessions`
field gets `NOT_GRANTED` from every call in [host calls](#4-host-calls), and nothing about it
changes.

The declaration is new in `realm.ts` only. Legacy `realm.yml` receives no new features, as
[source selection](TYPESCRIPT_REALMS.md#source-selection-and-legacy-compatibility) says.

### What the owner approves

Installing grants nothing, as for every other capability. The owner gives three kinds of approval:

1. **The address grant, at admission.** The approval screen shows the declaration as written: the
   actors the realm may address, whether it may use projects, and the four handlers. The grant
   covers this installation and its approved revision only, and lists exactly the actors the owner
   allowed, which may be fewer than the realm declared. The intent handlers and `onEvent` are
   approved with it; the realm cannot hold the grant without them. When the grant is approved, the
   host records where in its event log delivery to this installation will start, so no event of a
   run accepted after that moment is missed (see [lifecycle delivery](#8-lifecycle-delivery-and-the-turn-receipt)).
2. **A confirmation per subject, drawn by the host.** The first paid, writable or remotely run
   action on a subject needs the owner to confirm what exactly would run. See
   [confirmation](#confirmation).
3. **A project approval**, the first time a realm's run asks for a project. See
   [workspaces](#11-workspaces).

**Widening asks again.** An upgrade or reinstall whose declaration adds an actor, moves
`workspace` from `none` to `project`, or names a different intent or event handler asks the owner
again before any of it is used. Narrowing keeps the grant. A new revision whose handlers changed in
any way the [admission rules](TYPESCRIPT_REALMS.md#owner-approval-step-by-step) treat as new asks
again too, and until it is approved the older approved revision's handlers keep reconciling the
intents it committed.

**Grants follow the installation, not the name.** Runs, intents and approvals belong to the
installation the owner admitted. A different realm installed later under a name used before starts
with nothing.

**Revoking the grant.** Revoking the address grant refuses every new `start` and `say` with
`NOT_GRANTED`. Runs already accepted keep running until they end or the owner stops them; the
realm can still read and stop them, and the host still collects, decides and settles intents the
realm committed before the revocation, deciding each under the grant as it stands at that moment.
Lifecycle delivery continues for runs already accepted. Every approval and revocation moves the
installation revision.

## 4. Host calls

A handler calls each operation by name with `ctx.call`, as it calls the model. Each call resolves to
the answer shown, or rejects with an error whose `code` is one of the codes in
[refusals](#12-refusals) and whose message says what was refused. Branch on the `code`, never on
the message.

| Call | Kind | Who may call it |
| --- | --- | --- |
| `actor_list` | read | any handler of an installation that holds the address grant |
| `actor_run_read` | read | any handler of that installation, for its own runs |
| `actor_intent` | issues a ticket | a top-level handler invocation of that installation, as [identity and authority](#10-identity-and-authority) allows |

The two reads change nothing and call no model. `actor_intent` is an effectful host call: observe
mode refuses it like any other effect.

### `actor_list`

Lists the actors this installation may address, and whether each could take a run now.

| Input | Rule |
| --- | --- |
| `subject` | Optional. A subject. When given, each entry also says whether an open run for that subject already exists. |

Each entry is `{ actor, label, ready, reasons, run? }`:

- `actor`: the agent's name, one of the names the owner approved.
- `label`: the name the owner sees, for showing on a page.
- `ready`: `true` when a start would be accepted as things stand now, as far as the host can tell
  without deciding it. It is advice: the answer to a committed intent is the decision.
- `reasons`: when `ready` is `false`, one or more `{ code, reason }` entries using the codes in
  [refusals](#12-refusals), such as `ACTOR_OFF` or `NO_RUNNER`. Empty when ready.
- `run`: present when `subject` was given and this actor has an open run on it, with that run's id.

**Input**

```typescript
const { actors } = await ctx.call("actor_list", { subject: { kind: "task", ref: "task/42" } });
```

**Answer**

```json
{
  "actors": [
    { "actor": "implementer", "label": "Implementer", "ready": true, "reasons": [] },
    {
      "actor": "reviewer",
      "label": "Reviewer",
      "ready": false,
      "reasons": [{ "code": "SIGN_IN_REQUIRED", "reason": "The reviewer's runner needs the owner to sign in." }],
      "run": "r-5c1e7a20b94d3f68"
    }
  ]
}
```

**Refusals**

`NOT_GRANTED`, `INVALID`

### `actor_run_read`

Reads one run this installation started, as of one moment.

| Input | Rule |
| --- | --- |
| `run` | Required. A run id from an answer or an event. |
| `parts` | Optional boolean, default `false`. Ask for transcript parts as well as the snapshot. |
| `after` | Optional, with `parts`. The `next` token from an earlier read of the same run. It is opaque: pass it back as it came. |

The answer is a snapshot:

```typescript
interface RunSnapshot {
  run: string;
  actor: string;
  subject: { kind: string; ref: string };
  state: "requested" | "running" | "idle" | "needs_input" | "stopping" | "ended";
  outcome?: "succeeded" | "failed" | "stopped" | "lost" | "unknown";   // when ended
  turns: Array<{ turn: string; ordinal: number; state: "queued" | "claimed" | "running" | "done" | "failed" | "canceled" | "expired" | "unknown" }>;
  access: "read" | "write";
  model?: string;          // the effective model, when the runner reports it
  effort?: "low" | "medium" | "high";
  workspaceRef?: string;   // the branch the run works on, when it has a workspace
  head?: string;           // full commit id at the tip of that branch, when known
  delivery?: { request: string; task: string; station: string };
  startedAt: string;
  endedAt?: string;
  seq: string;             // the installation's event sequence this snapshot is as of, a decimal string
  parts?: Array<{ id: string; from: "agent" | "owner" | "realm"; kind: "message" | "tool"; text: string }>;
  next?: string;           // with parts, present when more parts follow
}
```

`turns` lists at most the newest 100 turns. `seq` is the installation's
[event sequence](#8-lifecycle-delivery-and-the-turn-receipt) the snapshot is as of: an event for this
installation with a sequence at or below it is already reflected. Sequence numbers
are decimal strings so that no JavaScript number ever rounds one; compare them as numbers of any
size, or as strings of equal length.

Parts are finished parts of the transcript, oldest first, at most 200 parts and 1 MiB in one
answer, no part longer than 256 KiB. Reading from the same `after` twice answers the same parts.
**A page never receives the agent's words**: in an invocation a page started, `parts: true` is
refused with `READ_FROM_PAGE`, and the snapshot is the same as for any other caller. Text a
handler copies from a transcript into the realm's own records is the realm's data.

A run that belongs to another installation, another owner or another context, and a run that does
not exist, are refused the same way, with `NO_RUN` and the same message. An ended run stays
readable for at least 30 days after it ends (proposed), then answers `NO_RUN`.

**Input**

```typescript
const snap = await ctx.call("actor_run_read", { run: "r-81f3c09a2d7e4b15" });
```

**Answer**

```json
{
  "run": "r-81f3c09a2d7e4b15",
  "actor": "implementer",
  "subject": { "kind": "task", "ref": "task/42" },
  "state": "idle",
  "turns": [{ "turn": "t-0a91c3", "ordinal": 1, "state": "done" }],
  "access": "write",
  "model": "general-2",
  "workspaceRef": "task-42-fix",
  "head": "9b1e4d7a2c5f8e0b3d6a9c2f5e8b1d4a7c0e3f6b",
  "delivery": { "request": "req-7", "task": "task/42", "station": "implement" },
  "startedAt": "2026-12-11T10:02:11Z",
  "seq": "17"
}
```

**Refusals**

`NOT_GRANTED`, `INVALID`, `NO_RUN`, `READ_FROM_PAGE`

### `actor_intent`

Asks the host for a ticket for one operation. It does not start, say or stop anything: it checks
that the caller may ask, records an offer and answers a ticket. The operation happens only if the
realm then commits an intent row carrying that ticket, and only once the host has decided it.

| Input | Rule |
| --- | --- |
| `op` | Required. `start`, `say` or `stop`. |
| `key` | Required, 1 to 128 characters. The realm's idempotency key for this command. The same key with the same command is the same command; see [the answer](#7-the-answer). |
| `subject` | Required. `{ kind, ref }`: `kind` 1 to 64 lowercase letters, digits, `_` and `-`; `ref` 1 to 256 characters. For `say` and `stop` it must be the run's subject. |
| `actor` | Required for `start`, one of the approved actors. Not allowed for `say` and `stop`. |
| `run` | Required for `say` and `stop`: the run to address. Not allowed for `start`. A stale run id never reaches a newer run on the same subject. |
| `text` | Required for `start` and `say`, 1 byte to 64 KiB. The instruction. Not allowed for `stop`. |
| `title` | Optional for `start`, at most 200 characters. The subject's title, shown to the owner. |
| `body` | Optional for `start`, at most 16 KiB. The subject's description, given to the agent with the instruction. |
| `start` | Optional for `start` only. The [start fields](#9-start-fields). |

Any other field is refused, naming it. The answer is `{ ticket, digest }`:

- `ticket` is the opaque ticket, at most 1,024 characters.
- `digest` is the host's digest of the command, the string the realm stores on the intent row and
  the read handler gives back. It covers the operation, the actor or run, the subject and every
  other input field.

**One ticket per invocation, asked for last.** From the moment `actor_intent` answers until the
invocation ends, the host refuses every host call that invocation makes, with `TICKET_HELD`:
another `actor_intent`, the reads above, sibling handler calls, API operations, the model call,
queries, channel publishes and every other host operation. So a handler does all its host work
first and asks for the ticket last. After that it only writes its own store and returns. See
[the hold](#the-hold).

**What is checked when.** `actor_intent` checks the request and the caller's authority:
`RELAY_CLOSED`, `NOT_GRANTED`, `NOT_OWNER_SURFACE`, `NOT_TOP_LEVEL`, `INVALID`, `UNKNOWN_ACTOR` and
`CONFIRMATION_REQUIRED`. Everything that depends on the state of runs, runners and budgets, such
as `ALREADY_ACTIVE`, `NO_RUNNER` or `BUDGET`, is decided after the commit and arrives as
[the answer](#7-the-answer), never as a rejection of this call.

**Input**

```typescript
const { ticket, digest } = await ctx.call("actor_intent", {
  op: "start",
  key: "task/42#1",
  subject: { kind: "task", ref: "task/42" },
  actor: "implementer",
  text: "Make the importer report dropped rows instead of skipping them.",
  title: "Importer drops rows silently",
  start: {
    access: "write",
    effort: "medium",
    workspace: { project: "importer", branch: "task-42-fix" },
    delivery: { request: "req-7", task: "task/42", station: "implement" },
  },
});
```

**Answer**

```json
{
  "ticket": "tk1.c2V0dGxlZCBvbmx5IGJ5IHRoZSBob3N0.Q7v2",
  "digest": "sha256:4f2a9c0e7b1d3e5f8a6c2b9d0e4f1a7c3b5d8e2f6a9c0b1d4e7f2a5c8b3d6e9f"
}
```

**Refusals**

`RELAY_CLOSED`, `NOT_GRANTED`, `NOT_OWNER_SURFACE`, `NOT_TOP_LEVEL`, `INVALID`, `UNKNOWN_ACTOR`,
`CONFIRMATION_REQUIRED`, `TICKET_HELD`

### Confirmation

The first paid, writable or remotely run action on a subject needs a confirmation the host draws
in its own screens, outside the realm's frame. It shows the actor, the exact instruction, the
provider, placement and device that would run it, the access mode, the workspace binding and
whether a charge is possible. A page cannot draw, fill or submit it.

When one is needed, `actor_intent` is refused with `CONFIRMATION_REQUIRED` and no ticket, and the
host raises the confirmation in its own screens at the same moment. The error carries
`confirmation`, an opaque id, so a page can tell the owner that a confirmation is waiting; the page
needs no other call and learns nothing about the screen. After the owner confirms, the realm asks again with the same command and the same key,
and the ticket's offer refers to that confirmation. A confirmation is bound to everything it
showed, is used by one command, and stops matching when any of it changes: a changed instruction,
actor, subject, access, workspace, model, cost class or limit asks again. If what would run changes
between the commit and the decision, the answer is the refusal `CONFIRMATION_REQUIRED`, and the
realm asks again with a new key. A nested or callback invocation can never obtain a confirmation.

## 5. The commit boundary

A realm's store and the host's store cannot share a transaction, and a handler that returns
normally does not prove the realm did what it was asked. So the realm's own committed row is the
source of truth, and the host collects it.

```mermaid
sequenceDiagram
  participant P as Page (owner's session)
  participant H as Realm handler
  participant X as Host
  participant D as Realm store
  P->>H: coding.runTask(task, text)
  H->>X: actor_intent(op, actor, subject, key, text)
  X->>X: check surface, grant and confirmation, record the offer
  X-->>H: ticket and digest; from here the invocation gets no host call
  H->>D: one transaction: the task change and the intent row (ticket, key, digest)
  Note over H,X: the invocation ends; the host notes which generation it published
  X->>D: read handler, pinned at that generation and the one before
  X->>X: bind the offer to that row, recheck grants, decide, store the answer
  H-->>P: pending
  X->>D: settle handler with the stored answer, then release handler
  Note over X,D: at startup and on a schedule, replay stored answers and finish what a crash left
```

### What the realm does

1. **Host work first, ticket last.** A top-level handler does everything it needs from the host,
   then calls `actor_intent` once.
2. **Commit.** In one transaction of its own store it writes the change the command belongs to,
   moves the [subject mark](#1-words-used-here) of that subject, and writes one intent row:

   | Field | What it holds |
   | --- | --- |
   | `row` | The realm's own id for this row, unique in the realm, 1 to 128 characters. |
   | `ticket` | The ticket, exactly as it came. |
   | `key` | The key the realm passed to `actor_intent`. |
   | `digest` | The digest `actor_intent` answered. |
   | `subject` | The subject the command is about. |
   | `settled` | Empty until the settle handler records the answer's digest here. |
   | `answer` | Empty until the settle handler records the answer here. |

3. **Return.** The handler returns. Its result is held until the host has recorded what the
   invocation published.

A refusal, a conflict or a failure leaves no intent row, because the transaction did not commit.

### The hold

From the mint until the invocation ends, every host call it makes is refused with
`TICKET_HELD`, the reads included. The rule is about where data can go: after the mint nothing the
handler holds leaves the invocation except through its own commit and its own result. A read could
carry the ticket out too: a model call sends its input to a model, and a query's arguments can
reach a source outside the host. So there was nothing for a sibling, a channel, a model or an API
to copy before the commit. A refusal of this kind is held by the host, and nothing the handler
sends removes it.

### What the host does

1. **Witness.** When the invocation ends, and before its result is released, the host records
   whether it published a new generation and which one. An invocation that failed, conflicted or
   changed nothing voids the offer.
2. **Pinned read.** For an offer whose invocation published, the host runs the realm's
   [read handler](#the-read-handler) twice, pinned to two named generations and not to the head:
   the generation the invocation published, and the one before it. The offer is **bound** when
   exactly one intent row carries the ticket at the published generation and none did before, that
   row's subject and digest match the offer, and the subject mark differs between the two
   generations. The offer records that row's id.
3. **Void.** The offer is voided when no row carries the ticket at the published generation, when
   a row already carried it at the one before, when two rows carry it at the published generation,
   when the subject or digest differ from the offer, or when the subject mark did not move.
4. **A read that fails is not an answer.** If a pinned read times out or fails, the offer waits
   and the read is retried at startup and on the schedule, against the same two generations, so a
   later copy of the ticket can never be taken for the original. A transient failure never voids a
   committed command.
5. **History that is gone.** The host keeps store history for longer than its schedule can lag.
   If a generation the offer needs is gone all the same, the offer becomes `unknown` and is shown
   to the owner. Missing history is never read as "nothing was committed".
6. **Decide once.** For a bound offer the host rechecks the current grants and stage and decides,
   then stores the answer with the offer. From then on the ticket has exactly one answer, and every
   later pass replays it rather than deciding again. Deciding and storing the answer are one atomic
   step, so two passes that reach the same offer at once still decide it once.
7. **Settle, then release.** The host gives the realm the answer through the
   [settle handler](#the-settle-handler), and only once the realm has acknowledged it, through the
   [release handler](#the-release-handler).
8. **Leftovers.** An intent row whose ticket is void, already bound to another row, or unknown to
   the host is settled with a refusal, `TICKET_VOID`, `TICKET_SPENT` or `TICKET_UNKNOWN`, under its
   own row id, and released the same way. So when two rows carry one ticket, the bound row gets the
   stored answer and the other gets `TICKET_SPENT`. A void offer is remembered for a fixed period
   (proposed: 7 days), so a late row that carries it gets `TICKET_VOID` with the original reason;
   after that the same ticket answers `TICKET_UNKNOWN`.

The host looks for committed intents when an invocation ends, at startup, and on a bounded
schedule (proposed: every 60 seconds) for every installation that holds the address grant. A
scheduled pass skips an offer whose invocation is still running.

**Guarantee: a committed intent is never dropped silently.** It is accepted, refused with a
stored answer, or held as `unknown` for the owner when the history it needs is gone.

**What a bound intent proves, and what it does not.** The host can establish that the row carrying
the ticket was written by the one commit the authorised invocation published, that the ticket did
not leave the invocation before that commit, and that the same commit moved the subject's mark. It
cannot establish which business rows changed: it does not read a realm's tables. The subject mark
is the realm's own statement. A realm that moves the mark without making the change it stands for
breaks this contract, and the damage is to its own data: the host starts a run for a subject the
realm did not update.

**Crashes.** If the host stops before it records the witness, it finds the generation the
invocation published in the store's history at startup and carries on; if the history from the
offer's starting point is complete and holds none, the offer is voided; if it no longer reaches
back far enough, the offer becomes `unknown`. If the host stops after deciding and before settling,
it replays the stored answer. If it stops after the realm recorded a settlement and before noting
it, the repeat settlement answers `already`. The page plays no part in any of this: it can be
closed, its session can be dropped by a restart, and the host can be down for an hour.

## 6. The intent handlers

The host dispatches the three intent handlers itself, as the realm's own dispatch, in the context
the offer was issued in. They are never started by a page and never by the owner. Each may be
dispatched more than once, so each is idempotent. None of them may call `actor_intent`: it is
refused there with `NOT_TOP_LEVEL`.

### The read handler

Answers which intent rows carry one ticket, and the subject's mark. The host runs it pinned to a
named generation of the realm's store, and the handler does not know which. It runs read-only: a
write to the store is refused and fails the read.

```typescript
interface IntentReadInput {
  ticket: string;
  subject: { kind: string; ref: string } | null;  // null when ticket is "*"
}
interface IntentReadAnswer {
  rows: Array<{ row: string; ticket: string; key: string; digest: string; subject: { kind: string; ref: string }; settled?: string }>;
  subjectMark: string | null;   // null when the realm holds no such subject
}
```

`rows` holds every row that carries exactly this ticket, settled or not, and no other row. At most
16 rows; a realm with more has broken the contract, and the offer is voided. `subjectMark` is at
most 256 characters.

**Input**

```json
{ "ticket": "tk1.c2V0dGxlZCBvbmx5IGJ5IHRoZSBob3N0.Q7v2", "subject": { "kind": "task", "ref": "task/42" } }
```

**Answer**

```json
{
  "rows": [
    {
      "row": "intent-0193",
      "ticket": "tk1.c2V0dGxlZCBvbmx5IGJ5IHRoZSBob3N0.Q7v2",
      "key": "task/42#1",
      "digest": "sha256:4f2a9c0e7b1d3e5f8a6c2b9d0e4f1a7c3b5d8e2f6a9c0b1d4e7f2a5c8b3d6e9f",
      "subject": { "kind": "task", "ref": "task/42" }
    }
  ],
  "subjectMark": "task/42@v18"
}
```

The host also asks the read handler about tickets it does not hold, to find leftover rows: it
passes `ticket` as `"*"`, and the handler answers every row that is not yet settled, at most 100,
oldest first, with `subjectMark` `null`.

### The settle handler

Records the host's answer on one intent row.

```typescript
interface IntentSettleInput {
  ticket: string;
  row: string;
  answer: Answer;           // see the answer, section 7
  answerDigest: string;
}
type IntentSettleResult =
  | { result: "applied" }
  | { result: "already"; answerDigest: string }
  | { result: "gone" };
```

In one transaction the handler finds the row with that `row` id and that `ticket`, and:

- when the row is not settled, records `answer` and `answerDigest` on it, makes whatever change
  of its own the answer calls for (such as noting the run id on the task), and answers `applied`;
- when the row is already settled, changes nothing and answers `already` with the digest it holds;
- when there is no such row, answers `gone`.

It never deletes the row. Settlement is idempotent on the pair of ticket and row, because a copied
row can carry the same ticket and must get a different answer. The host marks the offer settled
when the realm answers `applied`, or `already` with the same digest. `already` with a different
digest is a broken contract: the host stops settling that offer and shows it to the owner. A
`gone` for an offer that has an answer means the realm dropped the intent without waiting; the
host closes the offer as unacknowledged and shows it in diagnostics.

Until the realm acknowledges settlement, the host replays the same stored answer at startup and on
every pass, for as long as it takes: the offer and its answer are kept until then, whatever any
other retention period says.

**Input**

```json
{
  "ticket": "tk1.c2V0dGxlZCBvbmx5IGJ5IHRoZSBob3N0.Q7v2",
  "row": "intent-0193",
  "answer": {
    "receipt": {
      "commandId": "c-3e6b90d4c1f87a35",
      "runId": "r-81f3c09a2d7e4b15",
      "turnId": "t-0a91c3",
      "state": "accepted",
      "runner": { "provider": "p-1", "placement": "local", "access": "write", "mode": "native" }
    }
  },
  "answerDigest": "sha256:9a0e6b2d7c1f4a8e3b5d9c0a3f9c2a7e5b1d4c8f9a0e6b2d7c1f4a8e3b5d9c0a"
}
```

**Answer**

```json
{ "result": "applied" }
```

### The release handler

Lets the realm delete a settled intent row. The host sends it only after it has marked the offer
settled.

```typescript
interface IntentReleaseInput { ticket: string; row: string }
type IntentReleaseResult = { result: "released" } | { result: "gone" };
```

The handler deletes the row with that `row` id and `ticket`, or keeps it as history if it likes,
and answers `released`; when there is no such row, because it never had one or already released
it, it answers `gone`. Either ends the offer. The host never sends a release for a row it has not
seen settled. A realm that gets one for a row that is not settled fails that dispatch and keeps the
row.

**Input**

```json
{ "ticket": "tk1.c2V0dGxlZCBvbmx5IGJ5IHRoZSBob3N0.Q7v2", "row": "intent-0193" }
```

**Answer**

```json
{ "result": "released" }
```

## 7. The answer

The answer to a committed intent is one of two shapes:

```typescript
type Answer =
  | { receipt: Receipt }
  | { refusal: { code: string; reason: string; candidates?: Array<{ runner: string; reason: string }> } };

interface Receipt {
  commandId: string;
  runId: string;
  turnId?: string;          // for start and say
  state: "accepted" | "settled";
  duplicate?: boolean;      // true when this repeats an earlier command with the same key
  runner?: { provider: string; placement: string; access: string; mode: string };
}
```

- `accepted` means the host took the command and will carry it out; `settled` means it was already
  carried out when the answer was stored, as a `stop` of an ended run is.
- The key, the subject and the installation together identify a command. The same key with the
  same digest is the same command: the answer repeats the first receipt with `duplicate: true`,
  after the caller's authority is checked again. The same key with a different digest is refused
  with `KEY_CONFLICT`.
- A `start` on a subject where this actor already has an open run is refused with `ALREADY_ACTIVE`,
  and the reason names that run's id.
- `NO_RUNNER` carries `candidates`, the runners that were passed over, each with a reason.
- `answerDigest` is the host's digest of the answer, sent with every settlement of it.

## 8. Lifecycle delivery and the turn receipt

When the realm declares `onEvent`, the host delivers the lifecycle of every run this installation
started to that handler, in order, one event per dispatch:

```typescript
interface RunEvent {
  seq: string;               // decimal string, grows by one per event for this installation
  kind: "started" | "turn_ended" | "needs_input" | "ended" | "gap";
  run?: string;              // every kind but gap
  actor?: string;
  subject?: { kind: string; ref: string };
  at: string;                // ISO-8601 instant the host recorded it
  turn?: TurnReceipt;        // turn_ended only
  outcome?: "succeeded" | "failed" | "stopped" | "lost" | "unknown";   // ended only
  from?: string;             // gap only: the first sequence that will never be delivered
  to?: string;               // gap only: the last one
}

interface TurnReceipt {
  turn: string;
  ordinal: number;
  state: "done" | "failed" | "canceled" | "expired" | "unknown";
  runState: "idle" | "ended";
  head?: string;             // full commit id at the tip of the run's branch, when it has one
  dirty?: boolean;           // true when the working copy holds uncommitted changes
}
```

- `started`: the run's first turn began. `turn_ended`: a turn finished, with its
  **turn receipt**; `runState` says whether the run went idle or ended with it. `needs_input`: the
  agent stopped to ask the owner something; only the owner answers, in the host's own screens.
  `ended`: the run ended, with its outcome. A run ends once: if a stop and a finish race, the one
  the host records first is the outcome every later read and event reports.
- Events carry lifecycle facts and ids, never transcript text. A handler that needs the agent's
  words calls `actor_run_read` with `parts`.
- **In order, at least once.** The handler applies an event and records its `seq` in the same
  transaction of its own store, and ignores an event whose `seq` is at or below the one it
  recorded. The host delivers the next event only after the handler returned for this one, and
  retries a failed delivery with growing pauses and across restarts.
- **A recorded start.** Delivery to an installation starts from the position the host recorded
  when the owner approved the address grant, so the first events of a run accepted before delivery
  was switched on are still delivered. If the host's retention has passed that position, or passes
  the realm's position while the realm is behind, the realm gets one `gap` event naming what was
  lost, and reads the current state of each run it knows with `actor_run_read`.
- **Stamped as the realm.** The host dispatches `onEvent` as the realm's own dispatch, never as the
  owner and never as the agent, in the context the run was started in. Events go only to the
  installation and approved revision that started the run, or a later revision the owner approved.
- `onEvent` may not call `actor_intent`: it is a callback, refused with `NOT_TOP_LEVEL`. A realm
  that wants to react with a new command records what it wants and asks on the owner's next
  top-level invocation.

A turn receipt looks like this:

```json
{
  "seq": "18",
  "kind": "turn_ended",
  "run": "r-81f3c09a2d7e4b15",
  "actor": "implementer",
  "subject": { "kind": "task", "ref": "task/42" },
  "at": "2026-12-11T10:19:40Z",
  "turn": {
    "turn": "t-0a91c3",
    "ordinal": 1,
    "state": "done",
    "runState": "idle",
    "head": "9b1e4d7a2c5f8e0b3d6a9c2f5e8b1d4a7c0e3f6b",
    "dirty": false
  }
}
```

## 9. Start fields

A `start` intent may carry a `start` object with the fields a crew of agents needs. Each is checked
when the ticket is issued for its shape, and again when the intent is decided.

| Field | Rule |
| --- | --- |
| `access` | `"read"` or `"write"`, default `"write"`. A read run changes no file, and every effect it attempts through the owner's tools or host calls is refused. An actor at stage `observing` is refused a write run with `OBSERVING_WRITE`. |
| `model` | 1 to 128 characters. A model the runner offers. Left out, the runner's default. A runner that cannot apply and confirm it before the instruction reaches the agent is passed over, and with no other runner the answer is `NO_RUNNER`. |
| `effort` | `"low"`, `"medium"` or `"high"`, with the same rule as `model`. |
| `workspace` | Only when the declaration says `workspace: "project"`. See [workspaces](#11-workspaces). |
| `delivery` | `{ request, task, station }`: binds the run to one request and one task of a delivery, at one station, `implement`, `review`, `red_team` or `product`. Bound once at start and never changed. `request` and `task` are each 1 to 128 characters. What a binding allows is in [deliveries](DELIVERIES.md). |
| `parent` | A run id this installation started that has not ended. The new run is shown under it. Stopping a parent does not stop its children. |

The actor is the agent. A run is bound to the agent's current [signed
version](README.md#signed-versions) for its whole life and acts with that version's signed
authority; the host checks the agent again before every turn, and an agent stood down, out of
budget or moved to `observing` ends its open write runs. A run's transcript and spend are recorded
against the agent (its ledger principal is the agent, `agent:<name>@<world>`), while the acting
principal is always the signed-in owner.

## 10. Identity and authority

The host records, for every invocation, the surface that started it: a page of an installation in
the owner's session, an owner's request from outside, a restricted credential, an automation, an
agent, or the host itself. A missing record is refused.

| The top-level invocation was started by | start | say | stop | read |
| --- | --- | --- | --- | --- |
| A page of this installation, in the owner's session | yes, with a confirmation where one is needed | yes | yes | yes |
| The owner, from outside a page, with a session or the owner's password | yes, with a confirmation where one is needed | yes | yes | yes |
| A key or token the owner issued | only with the agent command grant | same | only with the stop grant | only with the read grant |
| An agent's own key | never | never | only with the stop grant | only with the read grant |
| An automation | only what its signed policy names | no | no | no |
| The realm itself, dispatched by the host: an intent handler, the event handler or a schedule | no | no | only through [`delivery_discard`](DELIVERIES.md#delivery_discard), for this installation's own bound runs | yes, this installation's own runs |
| An agent, a channel or a consumer | no | no | no | no |

- Not allowed is `NOT_OWNER_SURFACE`, and a refused read or stop grant is `NOT_GRANTED`.
- The caller kind `realm` that [deliveries](DELIVERIES.md#4-who-may-call) relies on is the "realm
  itself" row: a handler the host dispatched as the realm, never a page, a person, an agent or a
  consumer.
- `actor_intent` is refused with `NOT_TOP_LEVEL` in any nested invocation, any sibling handler
  call, any callback, and the intent and event handlers.
- Reading a transcript and stopping a run are their own permissions. Being allowed to talk to an
  agent grants neither.
- A board's own "as" or "by" fields are data. They never change who is acting.

## 11. Workspaces

A realm that declares `workspace: "project"` may give a run a folder to work in. It names a project,
and optionally a `base` and a `branch`, and the host does the rest:

- `{ project }` works from the project's default branch on a new branch `run/` followed by the
  first 12 characters of the run id.
- `{ project, base }` makes that new branch from `base`.
- `{ project, branch }` works on `branch`, made from the default branch if it does not exist.
- `{ project, base, branch }` works on `branch`, made from `base` if it does not exist. An
  existing branch is used as it is, never reset.
- A reviewing run of a delivery takes no `branch`: it always works on a new `run/` branch made
  from its `base` commit, so what it reads is exactly that commit (see
  [deliveries](DELIVERIES.md#1-the-delivery-binding)).

`project` is the name of a project the owner set up in the host, 1 to 128 characters; the realm
never names a folder and is never told where one is. `base` is a branch name or a full 40 or 64
character commit id; a review station's `base` must be a full commit id (see
[deliveries](DELIVERIES.md)). `base` and `branch` names start with a letter or digit, then up to 199
letters, digits, `.`, `_`, `/` or `-`, never containing `..` or `//`, never ending in `/`, with no
part starting or ending in `.` or ending in `.lock`.

Every run works in a fresh working copy, never the project's own checkout. The project's default
branch is never a run's branch, and a branch another open run holds is refused. The first run that
asks for a project needs the owner's approval of that project for this realm; until then the
answer is `CONFIRMATION_REQUIRED` and names the project. Whether a project, base or branch exists
is decided after the commit, as part of the answer: a problem is `WORKSPACE_UNAVAILABLE` with the
reason. When a run ends, its branch and commits remain the owner's. The host records whether it
made a run's branch for that run; a branch that existed before the run is never deleted on the
run's account.

## 12. Refusals

Every code, where it can appear, and what it means. A refusal from a host call rejects the call; a
refusal in an answer arrives through the settle handler.

| Code | Host call | Answer | Meaning |
| --- | --- | --- | --- |
| `RELAY_CLOSED` | `actor_intent` | yes | The capability is off for new use. `stop` is still accepted. |
| `DELIVERY_INVALID` | | yes | A start's delivery binding or reviewing workspace breaks a rule in [deliveries](DELIVERIES.md#1-the-delivery-binding). The other delivery codes come from the delivery calls and are listed [there](DELIVERIES.md). |
| `NOT_GRANTED` | all | yes | No declaration, no address grant, or the read or stop grant this surface needs. |
| `NOT_OWNER_SURFACE` | `actor_intent` | yes | The invocation was not started by a surface allowed this operation. |
| `NOT_TOP_LEVEL` | `actor_intent` | no | A nested, sibling or callback invocation, or an intent or event handler. |
| `INVALID` | all | no | A field is missing, unknown, too long or of the wrong shape. The message names it. |
| `UNKNOWN_ACTOR` | `actor_intent` | yes | The actor is not in the approved list, or the agent no longer exists. |
| `CONFIRMATION_REQUIRED` | `actor_intent` | yes | The owner must confirm what would run. In an answer, what would run changed since it was confirmed. |
| `TICKET_HELD` | all | no | This invocation already holds a ticket; see [the hold](#the-hold). |
| `NO_RUN` | `actor_run_read` | yes | The run does not exist or is not this installation's. Both read the same. |
| `READ_FROM_PAGE` | `actor_run_read` | no | Transcript parts were asked for in an invocation a page started. |
| `KEY_CONFLICT` | no | yes | The key was used before for a different command. |
| `ACTOR_OFF` | no | yes | The agent is off duty, has no sponsor, or is no longer adopted. |
| `HALTED` | no | yes | The owner's world is halted. |
| `ALREADY_ACTIVE` | no | yes | This actor already has an open run on this subject; the reason names it. |
| `NO_RUNNER` | no | yes | No runner can take it; `candidates` says why each was passed over. |
| `SIGN_IN_REQUIRED` | no | yes | The runner needs the owner to sign in. |
| `WORKSPACE_UNAVAILABLE` | no | yes | The project, base or branch cannot be used; the reason says why. |
| `OBSERVING_WRITE` | no | yes | An observing agent was asked for a write run. |
| `COST_UNBOUNDED` | no | yes | A money ceiling is set and the host cannot work out the turn's worst-case charge. |
| `RATE_LIMITED` | no | yes | Too many commands in a short time. |
| `BUDGET` | no | yes | The turn's worst case is more than what is left of the run's ceiling or the agent's budget. |
| `RUNNER_LIMIT` | no | yes | The runner is at its limit of runs. |
| `TICKET_VOID` | no | yes | The intent row carries a ticket whose offer was voided; the reason says why. |
| `TICKET_SPENT` | no | yes | Another row already carries this ticket and was bound to it. |
| `TICKET_UNKNOWN` | no | yes | The host never issued this ticket, or has retired it. |

## 13. The field table

| Field | Where | Limit or form |
| --- | --- | --- |
| `op` | intent | `start`, `say`, `stop` |
| `key` | intent, intent row, read answer | 1 to 128 characters |
| `subject.kind` | intent, intent row, snapshot, events | 1 to 64 of `a-z 0-9 _ -` |
| `subject.ref` | same | 1 to 256 characters |
| `actor` | intent (start), snapshot, events, list | 1 to 64 of `a-z 0-9 -`, starting with a letter |
| `run` | intent (say, stop), snapshot, events, receipt `runId` | opaque, at most 128 characters |
| `text` | intent (start, say) | 1 byte to 64 KiB |
| `title` | intent (start) | at most 200 characters |
| `body` | intent (start) | at most 16 KiB |
| `ticket` | intent answer, intent row, intent handlers | opaque, at most 1,024 characters |
| `digest`, `answerDigest` | intent answer, intent row, intent handlers | `sha256:` and 64 lowercase hex digits |
| `row` | intent row, intent handlers | 1 to 128 characters, unique in the realm |
| `subjectMark` | read answer | at most 256 characters, or `null` |
| `seq` | events, snapshot | decimal string, no sign, no leading zero |
| `start.access` | start | `read`, `write` |
| `start.model` | start | 1 to 128 characters |
| `start.effort` | start | `low`, `medium`, `high` |
| `start.workspace.project` | start | 1 to 128 characters |
| `start.workspace.base`, `.branch` | start | the naming rule in [workspaces](#11-workspaces), or a full commit id for `base` |
| `start.delivery.request`, `.task` | start | 1 to 128 characters each |
| `start.delivery.station` | start | `implement`, `review`, `red_team`, `product` |
| `start.parent` | start | a run id |
| `head` | snapshot, turn receipt | full commit id |
| `reason` | refusals | at most 1,000 characters |

## 14. Conformance cases

[`fixtures/agent-intents/cases.json`](fixtures/agent-intents/cases.json) holds the cases every host
must agree on, written as steps: an invocation begins, mints a ticket, makes host calls, commits
rows and subject marks or fails, the host restarts, the realm's store forgets history, the realm's
handlers fail, and the host runs a reconcile pass. After a step the case says what must have
happened: which rows were settled with which answer and what the realm replied, which were
released, how many commands were decided, and what state each offer is in. The cases cover:

- a committed intent that carries the host-issued ticket, settled and released;
- an ordinary refusal stored and settled like a receipt;
- a nested caller refused a ticket, and a handler that fails after the mint;
- reassertion after a restart: the stored answer is replayed and nothing is decided again;
- a witness lost in a crash, found again in the store's history, and the same when that history is
  gone, which leaves the offer `unknown`;
- the hold: every host call after the mint, reads and a second mint included, is refused;
- a copied ticket, before and after the original was released, settled `TICKET_SPENT`;
- two rows carrying one ticket in one commit, each settled `TICKET_VOID` and released under its own
  row id;
- an intent with no subject change, exposed by the subject mark, and one whose digest does not
  match;
- a ticket the host never issued;
- an answer replayed until the realm acknowledges it, and a repeated settlement that answers
  `already`;
- a pinned read that fails and is retried;
- release, and the capability switched off with work in flight.

[`check.mjs`](fixtures/agent-intents/check.mjs) plays every case against
[`reference.mjs`](fixtures/agent-intents/reference.mjs), a small model of both sides, and fails on
any difference (`node fixtures/agent-intents/check.mjs`). A host copies `cases.json`, tests that
its copy is byte-equal to the published one so the two cannot drift, and drives its own reconciler
and a stand-in realm through each case. The reference model is an aid for reading the cases, not
part of the contract: where it and this document disagree, this document wins and the model is
fixed.

## 15. A worked example

The coding realm starts an implementer on a task from its board. The page calls `coding.runTask`;
the handler checks the task, asks for the ticket last, and writes the task change and the intent
row in one transaction.

```typescript
export const runTask = async ({ taskId, text }, ctx) => {
  if (!ctx.host?.capabilities?.includes("agent-sessions/1")) return { ok: false, reason: "unsupported" };
  const db = ctx.deps.board;
  const task = db.get("SELECT id, title, version FROM tasks WHERE id = ?", [taskId]);
  if (!task) return { ok: false, reason: "no such task" };
  const subject = { kind: "task", ref: "task/" + task.id };
  const key = subject.ref + "#" + (task.version + 1);

  // The last host call this invocation makes.
  const { ticket, digest } = await ctx.call("actor_intent", {
    op: "start", key, subject, actor: "implementer", text, title: task.title,
    start: { access: "write", workspace: { project: "importer", branch: "task-" + task.id } },
  });

  db.transaction(() => {
    db.run("UPDATE tasks SET status = 'starting', version = version + 1 WHERE id = ?", [task.id]);
    db.run("INSERT INTO intents (row, ticket, key, digest, kind, ref) VALUES (?, ?, ?, ?, ?, ?)",
      ["intent-" + key, ticket, key, digest, subject.kind, subject.ref]);
  });
  return { ok: true, state: "pending" };
};
```

The task's `version` is its subject mark. The read handler answers the rows for a ticket and the
mark:

```typescript
export const intentRead = async ({ ticket, subject }, ctx) => {
  const db = ctx.deps.board;
  const rows = ticket === "*"
    ? db.all("SELECT * FROM intents WHERE settled IS NULL ORDER BY rowid LIMIT 100")
    : db.all("SELECT * FROM intents WHERE ticket = ?", [ticket]);
  const task = subject && db.get("SELECT version FROM tasks WHERE 'task/' || id = ?", [subject.ref]);
  return {
    rows: rows.map((r) => ({ row: r.row, ticket: r.ticket, key: r.key, digest: r.digest, subject: { kind: r.kind, ref: r.ref }, settled: r.settled ?? undefined })),
    subjectMark: task ? String(task.version) : null,
  };
};
```

The settle handler records the answer once and notes the run on the task; the release handler
deletes the row:

```typescript
export const intentSettle = async ({ ticket, row, answer, answerDigest }, ctx) => {
  const db = ctx.deps.board;
  return db.transaction(() => {
    const r = db.get("SELECT * FROM intents WHERE row = ? AND ticket = ?", [row, ticket]);
    if (!r) return { result: "gone" };
    if (r.settled) return { result: "already", answerDigest: r.settled };
    db.run("UPDATE intents SET settled = ?, answer = ? WHERE row = ?", [answerDigest, JSON.stringify(answer), row]);
    if (answer.receipt) db.run("UPDATE tasks SET run = ?, status = 'running' WHERE 'task/' || id = ?", [answer.receipt.runId, r.ref]);
    // A refusal for a copied or forged row must not undo the task's real run.
    else db.run("UPDATE tasks SET status = 'refused', reason = ? WHERE 'task/' || id = ? AND run IS NULL", [answer.refusal.code, r.ref]);
    return { result: "applied" };
  });
};

export const intentRelease = async ({ ticket, row }, ctx) => {
  const db = ctx.deps.board;
  const r = db.get("SELECT settled FROM intents WHERE row = ? AND ticket = ?", [row, ticket]);
  if (!r) return { result: "gone" };
  if (!r.settled) throw new Error("not settled");
  db.run("DELETE FROM intents WHERE row = ?", [row]);
  return { result: "released" };
};
```

Its event handler moves the task along as the run's lifecycle arrives, once per event:

```typescript
export const runEvent = async (event, ctx) => {
  const db = ctx.deps.board;
  const seen = db.get("SELECT seq FROM relay_cursor")?.seq ?? "0";
  if (BigInt(event.seq) <= BigInt(seen)) return {};
  db.transaction(() => {
    if (event.kind === "turn_ended") db.run("UPDATE tasks SET head = ? WHERE run = ?", [event.turn.head ?? null, event.run]);
    if (event.kind === "ended") db.run("UPDATE tasks SET status = ? WHERE run = ?", [event.outcome, event.run]);
    db.run("INSERT OR REPLACE INTO relay_cursor (id, seq) VALUES (1, ?)", [event.seq]);
  });
  return {};
};
```

## 16. Limits at a glance

| Limit | Value |
| --- | --- |
| Approved actors per installation | 32 |
| Tickets per invocation | 1 |
| Instruction text | 64 KiB |
| Subject body | 16 KiB |
| Rows a read answers for one ticket | 16 |
| Rows a leftover read answers | 100 |
| Turns in a snapshot | the newest 100 |
| Transcript parts in one read | 200 parts and 1 MiB, no part over 256 KiB |
| Reconcile schedule | every 60 seconds (proposed) |
| Void offers remembered | 7 days (proposed) |
| Ended runs readable | at least 30 days (proposed) |
| Offers with an answer | until the realm acknowledges settlement and release |

## 17. What this replaces

An earlier draft of this contract had a handler start, message and cancel a session directly,
with `agent_session_start`, `agent_session_say` and `agent_session_cancel` as immediate host
effects, and `onEnded` and `onTurn` callbacks. That draft was never implemented. Its direct calls
are gone: an effect made in a handler is not undone when the handler fails, so a start could
outlive the change it belonged to. Starts, messages and stops are now committed intents, and the
two callbacks are one ordered event handler. What carried over: the realm holds ids and its own
items, never a transcript or a path; a page never receives the agent's words; workspaces are named
projects with branches; the start fields a crew needs ride on the start intent; and the run's
spend is recorded against its agent while the owner is the one acting.
