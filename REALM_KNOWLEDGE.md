# Realm knowledge

> **Status:** normative. This is the contract for how a realm adds what it learns to the owner's
> world knowledge, searches what it added, and takes it back.

## What it is for

A realm keeps its own records, such as the lessons a crew learned or the work it finished, in its
own storage, and those records stay the realm's. When a record says something worth knowing
outside the realm, the realm publishes it as an event on a source it declares as a knowledge
source. The host reads each such event and adds what it says to the owner's world knowledge: the
same knowledge the owner's assistant and the owner's other agents search.

A realm never writes a statement into that knowledge itself. The host decides what an event says,
how it fits with what the world already knows, and how its confidence changes over time. That is
what lets one lesson from a realm, one message from a chat and one line from a document all
support the same statement instead of sitting side by side as three copies.

The contract has three parts:

- a `knowledge` block on a source the realm publishes to, which names the payload field that
  holds the text, the payload field that holds the source key, and who may read what comes of it;
- `ctx.knowledge.recall(args)`, which searches what this installation's knowledge sources added;
- `ctx.knowledge.forget(args)`, which takes back what one source key added.

The wire names of the two calls are `knowledge_recall` and `knowledge_forget`. Each call returns
a promise that resolves to the answer or rejects with an `Error`. A knowledge refusal carries one
of the [refusal codes](#refusal-codes) as its `code`, and its text is fixed and never says which
rule failed.

The two wire names are reserved host call names, so a realm may not declare an API operation or a
GraphQL operation whose call name is one of them. The host treats such a clash as it treats a
clash with any other host call's name.

## Declaring a knowledge source

A source in `dataPipes.sources` becomes a knowledge source when it carries a `knowledge` block:

```typescript
dataPipes: {
  sources: {
    learnings: {
      stream: "learnings",
      type: "learning.recorded",
      knowledge: { text: "lesson", sourceKey: "learningId", visibility: "shared" },
    },
  },
},
```

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `text` | string | yes | The payload field that holds the text the host reads. |
| `sourceKey` | string | yes | The payload field that holds the event's [source key](#source-keys). |
| `visibility` | `"shared"` or `"restricted"` | no | Who may read what the source adds. The default is `"shared"`. See [visibility](#visibility). |

`text` and `sourceKey` name top-level payload properties, each matching
`^[A-Za-z_][A-Za-z0-9_]{0,63}$`, and may not name the same property. The host refuses a realm
whose `knowledge` block breaks these rules, or that puts one on a source declared in
`connecting`: such a source is fed by a channel, and what a channel carries is the host's to read.

Every event published on a knowledge source must carry both fields. The text is a non-empty
string, and the source key follows the [key rule](#source-keys). The host refuses to publish an
event that breaks either rule, as it refuses any event that breaks its source's rules, so a realm
never files an event that silently adds nothing.

The text has no limit of its own. It is bounded by the payload limit of the route the event is
published through, as [publication](HOSTED_EXECUTION.md#publication) describes; a single publish,
for example, takes at most 64 KiB of UTF-8 JSON, with at most 65,536 characters in any one string.
That is room for a whole retro, a day's work log or a long discussion in one event, and the host
reads all of it, however many statements it holds. The host checks both knowledge fields before it
appends the event, on every route, so an event that breaks them is never filed. Longer material,
such as a document, belongs in [document ingestion](EXTERNAL_DOCUMENTS.md) instead.

## What the host does with an event

- It reads the text as evidence about the world, never as something the owner said.
- One event may add several statements, or none, when it says nothing new or nothing the host can
  use.
- A statement may join what the world already knows. When the world already holds it, the event
  supports it rather than adding a copy. When it refines or contradicts a statement the world
  holds, the host may mark the older one replaced or in conflict. Whether a statement is current is
  decided over all of the world's knowledge, whatever its visibility, so a statement can stop being
  answered because of evidence its reader may not read; the reader still sees nothing of that
  evidence.
- Every statement records the realm, the installation and the source key of each event that
  supports it.
- It reads every event filed on a knowledge source, eventually, and reading the same event again
  adds no second copy of what it supports. A publish the journal answers as replayed adds nothing
  new.
- Reading is not immediate. An event's statements appear some time after its publish resolves, so
  a recall made straight after may not answer them yet.
- While the owner's knowledge store is off, events on knowledge sources are still filed, and the
  host reads them once it is on again.
- A statement's confidence changes over time by the host's own rules. A statement that nothing
  confirms fades, and a statement that fades far enough stops being answered.

## Source keys

A source key names one of the realm's own records, such as `learning:42`. It ties together every
event about that record, so that [forget](#forget) can take all of them back at once. Several
events may carry the same key: a realm that records a lesson, later confirms it and later renews
it publishes three events with one key.

A key is 1 to 128 characters matching `^[A-Za-z0-9][A-Za-z0-9.:_-]{0,127}$`: letters, digits, dot, colon,
underscore and dash, starting with a letter or a digit. Keys are compared exactly and are
case-sensitive, so `Learning:42` and `learning:42` are two keys.

Keys belong to the installation. Two installations of one realm that both use `learning:42` name
two different records, and neither can recall or forget what the other added. Call arguments never
name an owner, a world, an installation or a realm: the host takes all four from its own record of
the invocation.

## Visibility

- `shared`, the default: anyone the owner lets read the world's knowledge may read what the
  source adds. That includes the owner, the owner's assistant and any agent the owner has granted
  knowledge to, through memory search and through graph queries. Every statement says which realm
  it came from, so a reader can ask for one realm's knowledge or look across all of them.
- `restricted`: only the owner, the owner's assistant and this installation's own handlers may
  read what the source adds.

The owner sees each knowledge source's visibility when approving the installation, and may make a
shared source restricted. A restricted source cannot be made shared. A statement that several
sources support may be read by anyone who may read at least one of them, and that reader sees only
the realms and source keys it may read: asking for one realm's knowledge matches only support the
reader may read, so a restricted source's contribution stays hidden from those who may not read it.
An owner's restriction stays with the source across upgrades for as long as the source keeps its
name, and an upgrade that still declares the source shared does not loosen it.

## Precision

These rules hold for both calls.

- Lengths count Unicode code points. A JavaScript string's `length` counts UTF-16 code units
  instead, so a character outside the basic plane, such as an emoji, counts as one code point here
  but adds 2 to `length`.
- Arguments that decode as a JSON object but break a field rule are refused with
  `KNOWLEDGE_ARGUMENT`: a bound broken, a field of the wrong type, a `limit` that is not a whole
  number (such as 5.5), or a field the call does not list. A `limit` written `5.0` or `5e0` is
  the whole number 5. Numeric bounds apply to the number after it is decoded as a 64-bit binary
  floating point value, so a `limit` written `50.0000000000000001` is read as 50 and accepted.
  A field that tries to name an owner, a world, an installation or a realm is an unknown field and
  is refused the same way.
- Where an answer lists source keys, they are in ascending character-code order, which for the
  characters a key may hold is the same as code-point order.

## Recall

Recall searches the statements this installation's knowledge sources support, best match first.
It is a read.

| Field | Type | Required | Bounds | Default |
| --- | --- | --- | --- | --- |
| `query` | string | yes | 1 to 2,000 code points | none |
| `limit` | integer | no | 1 to 50 | 10 |

Each item in the answer is one statement:

- `text` is the statement as the host holds it. That is the host's wording, which need not match
  any event's text.
- `sourceKeys` lists this installation's keys that support it, at least one.
- `confidence` is a number from 0 to 1, as of the moment of the call.

The answer holds current statements only: never one the host marked replaced or in conflict, one
that faded too far, or one that was forgotten. It holds at most `limit` items, the best match for
the query first, as the host's search ranks it; the order of equally good matches is not fixed.

Recall never answers what another installation or another realm added, or what the owner told the
assistant, even when that knowledge is shared. A realm handler reads only its own installation's
knowledge. A statement this installation's keys support is answered even when other evidence also
supports it, and its `sourceKeys` lists only this installation's keys.

Request:

```json
{ "query": "what to check before a Friday deploy", "limit": 5 }
```

Answer:

```json
{
  "items": [
    {
      "text": "Deploys on Fridays need a second reviewer.",
      "sourceKeys": ["learning:42"],
      "confidence": 0.8
    },
    {
      "text": "Roll back first, then find the cause.",
      "sourceKeys": ["learning:7", "learning:9"],
      "confidence": 0.55
    }
  ]
}
```

When nothing matches, the answer is:

```json
{ "items": [] }
```

## Forget

Forget takes back everything one source key added. It is a write.

| Field | Type | Required | Bounds | Default |
| --- | --- | --- | --- | --- |
| `sourceKey` | string | yes | the [key rule](#source-keys) | none |

- A statement that only this key supports is removed. Recall, memory search and graph queries no
  longer answer it. `retracted` counts these.
- A statement that other evidence also supports stays, without this key's support, so its
  confidence may drop. `weakened` counts these.
- Forget covers every event with that key published on this installation's knowledge sources
  before the call, including one the host has not read yet.
- When forget removes the last support for a replacement or a conflict, the statement it marked is
  answered again, unless something else still keeps it from being current.
- Forget does not block the key. An event published later with the same key is read as usual, so
  a record the realm retires and later restores is simply published again.
- Forget changes nothing in the realm's own records and removes no event from the source's
  journal.
- Forgetting a key that supports nothing answers zeros. That is not a refusal.

Request:

```json
{ "sourceKey": "learning:42" }
```

Answer:

```json
{ "retracted": 1, "weakened": 1 }
```

## Reads and writes

Recall is a read and changes nothing. Forget is a write. Publishing to a knowledge source is a
publish, and follows the ordinary publish rules.

Forget is refused with `KNOWLEDGE_READ_ONLY` when it comes from a method the realm declared
read-only, from a dispatch that came from a page, or from a consumer running in observe mode. That
refusal happens at the gateway's preflight, before the call's arguments are read, so a malformed
forget from such a dispatch still answers `KNOWLEDGE_READ_ONLY`. Recall works from all of them.

If a forget's answer is lost, for example the call rejects after the host has already acted, call
it again before publishing anything new under that key. A repeated forget takes back nothing twice,
but a forget retried after a new publish with the same key also takes back that publish.

## Refusal codes

The host checks these in the order listed, and a call that breaks more than one answers the first.

Two checks the gateway makes on every host call come around these and carry none of the codes
below, though a runtime may give them a code of its own. Arguments over the gateway's size bound
are refused before everything below. Arguments that do not decode as a JSON object are refused
after `KNOWLEDGE_READ_ONLY` and before `KNOWLEDGE_ARGUMENT`.

| Code | Calls | When |
| --- | --- | --- |
| `KNOWLEDGE_READ_ONLY` | forget | The call comes from a method declared read-only, a page dispatch or a consumer in observe mode. Checked before the arguments are read. |
| `KNOWLEDGE_ARGUMENT` | both | The arguments are a JSON object, but a bound or type is broken or a field is unknown. |
| `KNOWLEDGE_UNAVAILABLE` | both | The owner's knowledge store is off. |

On the wire a knowledge refusal carries its code the same way the model call's and the assistant
call's refusals do. This document fixes the codes, not the envelope.

## A handler example

One handler records a lesson and publishes it, one finds lessons related to a topic, and one
retires a lesson. Each new change to a lesson (recording, renewing, restoring) gets its own event
id, built here from the lesson's revision, so a restore is read as new evidence; a retry of the
same change reuses its event id, so the journal replays it instead of filing it twice. Recording does not wait on recall: an event is filed even while the owner's
knowledge store is off.

```typescript
import type { RecordHandler, RelatedHandler, RetireHandler } from "../handler-types";

export const record: RecordHandler = async (input, ctx) => {
  await ctx.gateway.channel.publish({
    source: "learnings",
    eventId: `learning-${input.id}-rev-${input.revision}`,
    streamId: `learning-${input.id}`,
    occurredAt: new Date().toISOString(),
    payload: { learningId: `learning:${input.id}`, lesson: input.lesson },
  });
  return {};
};

export const related: RelatedHandler = async (input, ctx) => {
  try {
    const { items } = await ctx.knowledge.recall({ query: input.topic, limit: 5 });
    return { lessons: items.map((item) => item.text) };
  } catch (e) {
    if ((e as { code?: string }).code === "KNOWLEDGE_UNAVAILABLE") return { lessons: [] };
    throw e;
  }
};

export const retire: RetireHandler = async (input, ctx) => {
  const { retracted, weakened } = await ctx.knowledge.forget({ sourceKey: `learning:${input.id}` });
  ctx.log(`retracted ${retracted}, weakened ${weakened}`);
  return {};
};
```

## Not defined here

- How the host decides what an event says, how it ranks recall, and how fast confidence fades.
- How the owner grants an agent knowledge, and how the host checks an agent's identity.
- What happens to an installation's knowledge when it is uninstalled.
- A way for a handler to recall another realm's knowledge. When it comes, it will need a
  dependency the owner approves.
- Graph queries over statements, which run under the ordinary graph query approval.
