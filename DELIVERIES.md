# Deliveries: from reviewed agent work to one draft pull request

> **Status: proposed capability, contract version 1.** No host implements any part of this yet. It
> builds on [agent sessions](AGENT_SESSIONS.md): a host that implements it advertises
> `"deliveries/1"` in `ctx.host.capabilities` beside `"agent-sessions/1"`, and a realm uses the
> calls below only when it sees both. On a host that does not, `ctx.call` with any of these names is
> refused like any other unknown name. The limits quoted are proposed reference values.

A realm that runs a crew of agents on a request, an implementer writing the change and reviewers
judging it, needs a way to take the reviewed work to one draft pull request on the owner's code
host. This document is that way. It fixes the binding a run gets at start, the verdict a reviewing
run ends with, the receipts the host keeps from those verdicts, the identity of a delivery, who may
call, and the calls that integrate, discard, publish, ready, update, read and close a delivery.

Three rules hold throughout:

- **Receipts come only from the host.** Whether a head was reviewed, and with what verdict, is
  something the host reads from a bound run's own transcript. No call writes a receipt, so no realm,
  page or agent can supply one.
- **Only the owner opens the pull request.** Publishing raises the owner's own confirmation for
  that delivery and that exact head. Nothing a realm sends opens it.
- **Ready means gated.** The host marks a pull request ready only on a repository whose base branch
  requires the `shipyard/gate` check. Elsewhere it stays a draft, and the answer tells the owner it
  may be marked.

In this document a **run** is a run of [agent sessions](AGENT_SESSIONS.md): an actor engaged on one
subject. Where an earlier draft said "session", read "run"; a run's id is what the `run` fields
below carry.

## Contents

1. [The delivery binding](#1-the-delivery-binding)
2. [The verdict block and receipts](#2-the-verdict-block-and-receipts)
3. [Delivery identity](#3-delivery-identity)
4. [Who may call](#4-who-may-call)
5. [The calls](#5-the-calls)
6. [The field table](#6-the-field-table)
7. [Refusals](#7-refusals)

## 1. The delivery binding

A `start` intent may carry `start.delivery` (see
[start fields](AGENT_SESSIONS.md#9-start-fields)):

```json
{ "request": "req-7", "task": "task/42", "station": "implement" }
```

| Field | Rule |
| --- | --- |
| `request` | Required, 1 to 128 characters. The realm's id for the owner's request the work belongs to. |
| `task` | Required, 1 to 128 characters. The realm's id for one task of that request. |
| `station` | Required. `implement`, `review`, `red_team` or `product`. |

- The binding is fixed when the run starts and never changes. No call, intent or answer moves a run
  to another request, task or station.
- An `implement` run writes the change. Its workspace is the run's own branch in the request's
  project (see [workspaces](AGENT_SESSIONS.md#11-workspaces)), and the host records the head it
  last reported.
- A `review`, `red_team` or `product` run judges a head. Its workspace is `{ project, base }`,
  where `base` is a full commit id, the head under review, and there is no `branch`: the host
  always gives it a new `run/` branch made from that commit. It starts with `access: "read"`. A
  branch name as `base`, a `branch`, or write access is refused with `DELIVERY_INVALID` in the
  answer to the start. So what a reviewer reads is exactly the head its receipt names.
- A run with no binding takes no part in a delivery: every call below refuses it with
  `DELIVERY_SESSION_UNBOUND`.

## 2. The verdict block and receipts

A `review`, `red_team` or `product` run ends its final answer with one fenced block, the last thing
in the message:

```json
{
  "verdict": "pass",
  "head": "9b1e4d7a2c5f8e0b3d6a9c2f5e8b1d4a7c0e3f6b",
  "findings": 0
}
```

| Field | Rule |
| --- | --- |
| `verdict` | `pass` or `fail`. |
| `head` | The full commit id the run judged. It must equal the run's bound `base`. |
| `findings` | A whole number from 0 to 10,000: how many findings the run reported. |
| `mac` | Only from a `product` run, and optional there: `{ "applicable": false, "reason": "..." }`, a reason of 1 to 1,000 characters for why no app scenario applies to this head. |

A block from any other station that carries `mac`, a block with any other field, a block whose
`head` is not the bound `base`, and a final answer that does not end with a block all count as no
verdict.

**Receipts.** When a bound reviewing run's turn ends, the host reads the final answer from its own
copy of that run's transcript and, when it holds a valid block, keeps a **receipt**:

```json
{
  "installation": "inst-3c7e",
  "request": "req-7",
  "task": "task/42",
  "run": "r-5c1e7a20b94d3f68",
  "station": "review",
  "head": "9b1e4d7a2c5f8e0b3d6a9c2f5e8b1d4a7c0e3f6b",
  "verdict": "pass",
  "findings": 0,
  "at": "2026-12-11T11:40:02Z"
}
```

- A receipt is bound to the installation, request, task, run, station and head, and only that
  installation's calls ever see it. It counts for that
  head only: a new head needs a new review.
- Receipts come only from the host's own reading of a bound run's transcript. There is no call that
  writes, edits or deletes one, and text a realm, a page or another agent puts anywhere else is
  never read as a verdict. A verdict the realm's own records hold is the realm's data and proves
  nothing to the host.
- When one run produces more than one valid block for the same head, the latest turn's block is the
  receipt for that run, except that a fail is never replaced: once any run of a station has failed
  a head, that station's verdict for that head is fail. Fixing it means a new head.
- The realm learns of a receipt through [`delivery_ready`](#delivery_ready), which reports the
  evidence it found, and can read the run itself with
  [`actor_run_read`](AGENT_SESSIONS.md#actor_run_read).

## 3. Delivery identity

A delivery is one request's work on its way to one pull request. It is identified by:

| Part | Meaning |
| --- | --- |
| `project` | The owner's project, by name (see [workspaces](AGENT_SESSIONS.md#11-workspaces)). |
| `request` | The realm's request id. |
| `base` | The branch the pull request will target, such as `main`. |
| `delivery` | The delivery branch, named by the realm under the branch rule in [workspaces](AGENT_SESSIONS.md#11-workspaces), such as `delivery/req-7`. |

One installation owns a delivery: the one whose first `delivery_integrate` created its branch. Any
other installation gets `DELIVERY_NOT_OWNED`, with the same message whether the branch belongs to
another installation, to the owner by hand, or does not exist. The delivery branch is never the
project's default branch, and never a run's own branch: naming one is refused with
`DELIVERY_INVALID`.

A delivery is open until `delivery_close` closes it, or its pull request is merged or closed on
the code host. A closed delivery answers every call except `delivery_status` and a repeated
`delivery_close` with `DELIVERY_CLOSED`.

## 4. Who may call

- Every delivery call runs only in an invocation whose caller kind is `realm`: a handler the host
  dispatched as the realm itself, such as the [event handler](AGENT_SESSIONS.md#8-lifecycle-delivery-and-the-turn-receipt)
  or a schedule. An invocation of any other [caller kind](HOSTED_EXECUTION.md#agent-wake-profile),
  such as one started by a page, a person, an agent or a consumer, is refused with
  `DELIVERY_CALLER`, whatever the person's or agent's grants.
- The installation must hold the [address grant](AGENT_SESSIONS.md#what-the-owner-approves) and the
  owner's approval of the project; without either, `NOT_GRANTED`.
- Each call is safe to repeat with the same input: it answers the same result and makes no second
  change. So a handler that fails after a call can simply call again when it is dispatched again.
- `delivery_publish` and `delivery_ready` never act on their own authority: publishing waits for
  the owner's confirmation, and ready only marks where the base branch requires the gate.

## 5. The calls

### `delivery_integrate`

Merges an implementer run's reviewed head into the delivery branch, creating the branch from
`base` on the first call.

| Input | Rule |
| --- | --- |
| `project` | Required. The project. |
| `base` | Required. The branch the pull request will target. Must exist in the project. |
| `request` | Required. The request id. |
| `delivery` | Required. The delivery branch name. |
| `run` | Required. An implementer run of this installation. |
| `head` | Required. A full commit id: the run head to integrate. |

The host checks, in order:

1. The run is this installation's and is bound to this `request` at station `implement`; otherwise
   `DELIVERY_SESSION_UNBOUND`.
2. The delivery is this installation's, or does not exist yet; otherwise `DELIVERY_NOT_OWNED`.
   When it exists, its `project`, `request` and `base` equal the input's; otherwise
   `DELIVERY_INVALID`.
3. `head` equals the head the run last reported; otherwise `DELIVERY_HEAD_MOVED`.
4. A receipt with verdict `pass` exists from a `review` run of this installation bound to the
   same request and task, for exactly that head, and no review run of this installation has failed
   that head; otherwise `DELIVERY_NOT_REVIEWED`.
5. The merge applies without conflict; otherwise `DELIVERY_CONFLICT`, whose error carries `paths`,
   the conflicting paths (at most 100, each at most 1,024 bytes), and `truncated` when there were
   more. The delivery branch is left as it was.

The answer is `{ delivery, head, merged }`: the delivery branch, its new head, and `true`. A
repeat for a run head that is already in the delivery changes nothing and answers the delivery's
current head with `merged: true`. The host keeps the delivery branch on the owner's machine and
pushes it to the code host only at [publish](#delivery_publish) and [update](#delivery_update).

**Input**

```json
{
  "project": "importer",
  "base": "main",
  "request": "req-7",
  "delivery": "delivery/req-7",
  "run": "r-81f3c09a2d7e4b15",
  "head": "9b1e4d7a2c5f8e0b3d6a9c2f5e8b1d4a7c0e3f6b"
}
```

**Answer**

```json
{ "delivery": "delivery/req-7", "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d", "merged": true }
```

**A conflict**

```json
{ "code": "DELIVERY_CONFLICT", "paths": ["src/importer/batch.ts", "src/importer/batch.test.ts"], "truncated": false }
```

**Refusals**

`DELIVERY_CALLER`, `NOT_GRANTED`, `DELIVERY_INVALID`, `DELIVERY_SESSION_UNBOUND`, `DELIVERY_NOT_OWNED`,
`DELIVERY_HEAD_MOVED`, `DELIVERY_NOT_REVIEWED`, `DELIVERY_CONFLICT`, `DELIVERY_CLOSED`

### `delivery_discard`

Throws away a run's work that will not be integrated: its working copy, and its branch when the host
made that branch for the run. A branch that existed before the run is the owner's and is left as it
is. A run that is still open is stopped first. Commits already merged into a delivery stay there.

| Input | Rule |
| --- | --- |
| `run` | Required. A run of this installation with a delivery binding. |

The answer is `{ run, discarded }`, with `discarded` `true`. A repeat answers the same.

**Input**

```json
{ "run": "r-2e6b90d4c1f87a35" }
```

**Answer**

```json
{ "run": "r-2e6b90d4c1f87a35", "discarded": true }
```

**Refusals**

`DELIVERY_CALLER`, `NOT_GRANTED`, `DELIVERY_INVALID`, `DELIVERY_SESSION_UNBOUND`

### `delivery_publish`

Asks the owner to open the delivery's draft pull request at one exact head.

| Input | Rule |
| --- | --- |
| `delivery` | Required. An open delivery of this installation. |
| `head` | Required. A full commit id; must be the delivery's current head. |
| `title` | Required, 1 to 256 characters. |
| `body` | Required, at most 60,000 characters. |

The first call raises the owner's own publish confirmation, bound to the owner, the installation,
the delivery and that exact head, and showing the title and body. Only that confirmation can open
the pull request: nothing a realm, page or agent sends opens it. The answer is the confirmation's
state:

| `state` | Meaning |
| --- | --- |
| `pending` | The owner has not answered yet. |
| `published` | The owner confirmed and the draft pull request is open; `url` and `number` are present. |
| `rejected` | The owner declined. A new call raises a new confirmation. |
| `expired` | The owner did not answer in time (proposed: 7 days). A new call raises a new confirmation. |
| `head_moved` | The delivery moved past `head` before the owner confirmed, so the confirmation can no longer be used. Publish again at the new head. |

A repeat call with the same delivery and head answers the same state and raises nothing new while
it is `pending` or `published`. When the owner's publisher is not reachable, such as the desktop
being closed, the call is refused with `DELIVERY_PUBLISHER_UNAVAILABLE` and nothing is raised.

**Input**

```json
{
  "delivery": "delivery/req-7",
  "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d",
  "title": "Report dropped rows in the importer",
  "body": "The importer now reports rows it cannot write instead of skipping them."
}
```

**Answer**

```json
{ "state": "published", "url": "https://code.example/owner/importer/pull/58", "number": 58 }
```

**Refusals**

`DELIVERY_CALLER`, `NOT_GRANTED`, `DELIVERY_INVALID`, `DELIVERY_NOT_OWNED`, `DELIVERY_HEAD_MOVED`,
`DELIVERY_PUBLISHER_UNAVAILABLE`, `DELIVERY_CLOSED`

### `delivery_ready`

Asks the host to mark the delivery's pull request ready for review, once the evidence is complete.

| Input | Rule |
| --- | --- |
| `request` | Required. The request id. |
| `delivery` | Required. A published delivery of this installation. |
| `number` | Required. Its pull request number. |
| `head` | Required. A full commit id; must be the pull request's current head. |

**The call takes no records.** The host gathers the evidence itself: the receipts it holds for this
installation, request and head, and its own app scenario result. Any other field, `records`, `receipts` or
`evidence` included, is refused with `DELIVERY_INVALID` naming it.

The evidence is complete for a head when, for that exact head, the latest `red_team` receipt and the
latest `product` receipt for the request both pass and neither station has failed that head, and the product receipt either says no app
scenario applies (`mac.applicable: false`, with its reason) or the host holds a passing app scenario
result for that head. Otherwise the call is refused with `DELIVERY_GATE_INCOMPLETE`, whose error
carries `missing`, a list of what is absent or failing.

With complete evidence, the host reads whether the pull request's base branch requires the
`shipyard/gate` check, records the evidence as the delivery's factory ready state for that head, and:

- where the base branch **requires** `shipyard/gate`, marks the pull request ready: `ready`
  `true`, `markable` `false`, `transition` `"marked"`;
- where it **does not**, leaves the pull request a draft: `ready` `false`, `markable` `true`,
  `transition` `"none"`. `markable` tells the owner they may mark it themselves.

`gateRequired` says which case it was, and `evidence` lists what the host relied on. A pull request
that is no longer a draft is refused with `DELIVERY_NOT_DRAFT`. A repeat for the same head answers
the same.

**Input**

```json
{ "request": "req-7", "delivery": "delivery/req-7", "number": 58, "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d" }
```

**Answer**

```json
{
  "ready": true,
  "markable": false,
  "gateRequired": true,
  "transition": "marked",
  "evidence": [
    { "station": "red_team", "run": "r-0d4c1f87a352e6b9", "verdict": "pass", "findings": 0, "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d" },
    { "station": "product", "run": "r-7a20b94d3f685c1e", "verdict": "pass", "findings": 0, "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d", "mac": { "applicable": false, "reason": "The change has no screen in the app." } }
  ]
}
```

**Refusals**

`DELIVERY_CALLER`, `NOT_GRANTED`, `DELIVERY_INVALID`, `DELIVERY_NOT_OWNED`, `DELIVERY_HEAD_MOVED`,
`DELIVERY_GATE_INCOMPLETE`, `DELIVERY_NOT_DRAFT`, `DELIVERY_PUBLISHER_UNAVAILABLE`, `DELIVERY_CLOSED`

### `delivery_update`

Moves a published draft pull request from one head to the delivery's newer head, after more work
was integrated.

| Input | Rule |
| --- | --- |
| `delivery` | Required. A published delivery of this installation. |
| `number` | Required. Its pull request number. |
| `previous` | Required. A full commit id: the head the realm believes the pull request is at. |
| `head` | Required. A full commit id: the delivery's current head. |

`previous` must be the pull request's current head and `head` the delivery's current head; when
either is not, the call is refused with `DELIVERY_HEAD_MOVED` and nothing moves. A pull request
that is no longer a draft is refused with `DELIVERY_NOT_DRAFT`, because its ready evidence was for
the old head. The answer is `{ number, head, draft }`. A repeat after the move answers the same.

**Input**

```json
{ "delivery": "delivery/req-7", "number": 58, "previous": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d", "head": "c4e7a0d3f6b9c2e5a8d1f4b7e0c3a6d9f2b5e8c1" }
```

**Answer**

```json
{ "number": 58, "head": "c4e7a0d3f6b9c2e5a8d1f4b7e0c3a6d9f2b5e8c1", "draft": true }
```

**Refusals**

`DELIVERY_CALLER`, `NOT_GRANTED`, `DELIVERY_INVALID`, `DELIVERY_NOT_OWNED`, `DELIVERY_HEAD_MOVED`,
`DELIVERY_NOT_DRAFT`, `DELIVERY_PUBLISHER_UNAVAILABLE`, `DELIVERY_CLOSED`

### `delivery_status`

Reads where a delivery's pull request stands. It changes nothing and also answers for a closed
delivery.

| Input | Rule |
| --- | --- |
| `delivery` | Required. A delivery of this installation. |

| Answer field | Meaning |
| --- | --- |
| `number`, `url` | The pull request, or `null` before it is published. |
| `state` | `open`, `merged` or `closed`, or `null` before it is published. |
| `draft` | Whether the pull request is a draft. |
| `head` | The pull request's head, or the delivery's head before it is published. |
| `checks` | At most 100 `{ name, status, conclusion }` entries for that head, as the code host reports them. |
| `gateRequired` | Whether the base branch requires `shipyard/gate`. |
| `factoryReady` | `{ head, transition, evidence }` from the last successful `delivery_ready`, or `null`. |
| `gated` | `true` when `factoryReady` is for the current head and the base branch requires the gate. |
| `ungatedReason` | When `gated` is false, why: `not_published`, `no_evidence`, `head_moved` or `gate_not_required`. Otherwise `null`. |

**Input**

```json
{ "delivery": "delivery/req-7" }
```

**Answer**

```json
{
  "number": 58,
  "url": "https://code.example/owner/importer/pull/58",
  "state": "open",
  "draft": false,
  "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d",
  "checks": [{ "name": "shipyard/gate", "status": "completed", "conclusion": "success" }],
  "gateRequired": true,
  "factoryReady": {
    "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d",
    "transition": "marked",
    "evidence": [
      { "station": "red_team", "run": "r-0d4c1f87a352e6b9", "verdict": "pass", "findings": 0, "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d" },
      { "station": "product", "run": "r-7a20b94d3f685c1e", "verdict": "pass", "findings": 0, "head": "7d2e5a8c1f4b9e0d3a6c9f2b5e8d1a4c7f0b3e6d", "mac": { "applicable": false, "reason": "The change has no screen in the app." } }
    ]
  },
  "gated": true,
  "ungatedReason": null
}
```

**Refusals**

`DELIVERY_CALLER`, `NOT_GRANTED`, `DELIVERY_INVALID`, `DELIVERY_NOT_OWNED`,
`DELIVERY_PUBLISHER_UNAVAILABLE`

### `delivery_close`

Ends a delivery. An open pull request for it is closed without merging; the delivery branch and its
commits remain the owner's.

| Input | Rule |
| --- | --- |
| `delivery` | Required. A delivery of this installation. |
| `outcome` | Required. `abandoned`, `superseded` or `done`. |

The answer is `{ delivery, state, outcome }` with `state` `"closed"`. A repeat answers the outcome
first recorded. A delivery whose pull request was merged is closed with outcome `done` whatever
was asked.

**Input**

```json
{ "delivery": "delivery/req-7", "outcome": "abandoned" }
```

**Answer**

```json
{ "delivery": "delivery/req-7", "state": "closed", "outcome": "abandoned" }
```

**Refusals**

`DELIVERY_CALLER`, `NOT_GRANTED`, `DELIVERY_INVALID`, `DELIVERY_NOT_OWNED`,
`DELIVERY_PUBLISHER_UNAVAILABLE`

## 6. The field table

Every input and answer of every call, with its limit. A commit id is always the full 40 or 64
lowercase hex digits; a branch name follows the rule in [workspaces](AGENT_SESSIONS.md#11-workspaces).

| Call | Field | In or out | Limit or form |
| --- | --- | --- | --- |
| binding | `request`, `task` | in | 1 to 128 characters |
| binding | `station` | in | `implement`, `review`, `red_team`, `product` |
| verdict block | `verdict` | out | `pass`, `fail` |
| verdict block | `head` | out | commit id, equal to the run's bound `base` |
| verdict block | `findings` | out | 0 to 10,000 |
| verdict block | `mac.applicable`, `mac.reason` | out | `false`; 1 to 1,000 characters; `product` only |
| `delivery_integrate` | `project` | in | 1 to 128 characters |
| `delivery_integrate` | `base`, `delivery` | in | branch name |
| `delivery_integrate` | `request` | in | 1 to 128 characters |
| `delivery_integrate` | `run` | in | run id, at most 128 characters |
| `delivery_integrate` | `head` | in | commit id |
| `delivery_integrate` | `delivery`, `head`, `merged` | out | branch name, commit id, `true` |
| `delivery_integrate` | `paths`, `truncated` | out, on `DELIVERY_CONFLICT` | at most 100 paths of at most 1,024 bytes; boolean |
| `delivery_discard` | `run` | in and out | run id |
| `delivery_discard` | `discarded` | out | `true` |
| `delivery_publish` | `delivery`, `head` | in | branch name, commit id |
| `delivery_publish` | `title` | in | 1 to 256 characters |
| `delivery_publish` | `body` | in | at most 60,000 characters |
| `delivery_publish` | `state` | out | `pending`, `published`, `rejected`, `expired`, `head_moved` |
| `delivery_publish` | `url`, `number` | out, when `published` | at most 2,048 characters; whole number |
| `delivery_ready` | `request` | in | 1 to 128 characters |
| `delivery_ready` | `delivery`, `number`, `head` | in | branch name, whole number, commit id |
| `delivery_ready` | `ready`, `markable`, `gateRequired` | out | booleans |
| `delivery_ready` | `transition` | out | `marked`, `none` |
| `delivery_ready` | `evidence` | out | at most 50 receipts, each `{ station, run, verdict, findings, head, mac? }` |
| `delivery_ready` | `missing` | out, on `DELIVERY_GATE_INCOMPLETE` | at most 20 entries of at most 200 characters |
| `delivery_update` | `delivery`, `number`, `previous`, `head` | in | branch name, whole number, commit id, commit id |
| `delivery_update` | `number`, `head`, `draft` | out | whole number, commit id, boolean |
| `delivery_status` | `delivery` | in | branch name |
| `delivery_status` | `number`, `url`, `state` | out | whole number or `null`; at most 2,048 characters or `null`; `open`, `merged`, `closed` or `null` |
| `delivery_status` | `draft`, `head` | out | boolean, commit id |
| `delivery_status` | `checks` | out | at most 100 `{ name, status, conclusion }`, names at most 256 characters |
| `delivery_status` | `gateRequired`, `gated` | out | booleans |
| `delivery_status` | `factoryReady` | out | `{ head, transition, evidence }` or `null` |
| `delivery_status` | `ungatedReason` | out | `not_published`, `no_evidence`, `head_moved`, `gate_not_required` or `null` |
| `delivery_close` | `delivery` | in and out | branch name |
| `delivery_close` | `outcome` | in and out | `abandoned`, `superseded`, `done` |
| `delivery_close` | `state` | out | `closed` |

## 7. Refusals

| Code | Meaning |
| --- | --- |
| `NOT_GRANTED` | The installation lacks the address grant or the owner's approval of the project. |
| `DELIVERY_CALLER` | The invocation's caller kind is not `realm`: a page, a person, an agent, a consumer or any other starting point. Delivery calls run only as the realm. |
| `DELIVERY_INVALID` | A field is missing, unknown, too long or of the wrong form, or a reviewing run's base is not a commit id. The message names it. |
| `DELIVERY_NOT_OWNED` | The delivery belongs to another installation, to nobody, or does not exist. All read the same. |
| `DELIVERY_SESSION_UNBOUND` | The run is not this installation's, has no delivery binding, or is bound to another request or station. |
| `DELIVERY_HEAD_MOVED` | A head the call named is no longer the current one. |
| `DELIVERY_NOT_REVIEWED` | No passing review receipt exists for that task and head. |
| `DELIVERY_CONFLICT` | The merge does not apply; `paths` lists the conflicts. |
| `DELIVERY_GATE_INCOMPLETE` | The ready evidence is not complete for that head; `missing` says what. |
| `DELIVERY_NOT_DRAFT` | The pull request is no longer a draft. |
| `DELIVERY_CLOSED` | The delivery is closed, or its pull request was merged or closed. |
| `DELIVERY_PUBLISHER_UNAVAILABLE` | The owner's publisher cannot be reached now. Try again later. |
