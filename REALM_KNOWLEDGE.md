# Realm knowledge

> **Status:** normative. This is the contract for the four host calls a realm handler uses to keep
> short scoped statements in the owner's knowledge store, keyed by the realm's own row ids.

## What it is for

A realm keeps its own records, such as the lessons a crew learned or the decisions it made, in its
own storage. The realm owns each record. Alongside each one it can hand the host a proposition: a
short statement with a scope and a confidence, keyed by the record's row id. The host indexes one
proposition per record so the realm can recall the ones that matter most, ranked, and so it can
let them decay over time.

There are four calls. Their wire names are `knowledge_put`, `knowledge_recall`,
`knowledge_status` and `knowledge_remove`. A TypeScript handler calls them as
`ctx.knowledge.put(args)`, `ctx.knowledge.recall(args)`, `ctx.knowledge.status(args)` and
`ctx.knowledge.remove(args)`. Each returns a promise that resolves to the answer, or rejects with
an `Error`. A knowledge refusal carries one of the four [refusal codes](#refusal-codes) as its
`code`; the gateway's own size and decoding refusals, described there, carry none of the four,
though a runtime may give them a code of its own. The host's refusal text is fixed and never says
which rule failed.

The four wire names are reserved host call names, so a realm may not declare an API operation or
a GraphQL operation whose call name is one of them.
The host treats such a clash as it treats a clash with any other host call's name.

## The namespace

Every call works on one namespace: the calling installation in the owner's world. The host takes
the owner, the world and the installation from its own record of the invocation. Call arguments
never name an owner, a world or an installation. A field that tries, such as `owner` or
`installation`, is an unknown field and is refused with `KNOWLEDGE_ARGUMENT`.

This matters because realm row ids repeat across installations. Two installations of the same
realm both have a row 42, so the namespace cannot come from the arguments.

Here is what that looks like. Installation A and installation B of the same realm each put the key
`learning:42` with different text. That makes two separate propositions.

Installation A puts:

```json
{
  "key": "learning:42",
  "text": "Deploys on Fridays need a second reviewer.",
  "scope": { "topic": "deploys" },
  "confidence": 0.8
}
```

Installation B puts:

```json
{
  "key": "learning:42",
  "text": "Release notes go out before the tag is pushed.",
  "scope": { "topic": "releases" },
  "confidence": 0.6
}
```

A recalls with an empty scope:

```json
{ "scope": {} }
```

It gets only its own text:

```json
{
  "items": [
    {
      "key": "learning:42",
      "text": "Deploys on Fridays need a second reviewer.",
      "scope": { "topic": "deploys" },
      "status": "ACTIVE",
      "effectiveConfidence": 0.8
    }
  ]
}
```

Then B removes its own copy:

```json
{ "key": "learning:42" }
```

B gets:

```json
{ "removed": true }
```

A's proposition is untouched, so when A asks for the status of `learning:42` it still gets:

```json
{
  "items": [
    { "key": "learning:42", "status": "ACTIVE", "effectiveConfidence": 0.8 }
  ]
}
```

## Precision

These rules hold for every call, stated once here.

- Keys and scope values are compared exactly and are case-sensitive. `Learning:42` and
  `learning:42` are two different keys.
- A key is 1 to 128 characters matching `^[A-Za-z0-9][A-Za-z0-9.:_-]{0,127}$`: letters,
  digits, dot, colon, underscore and dash, starting with a letter or a digit.
- The lengths of `text` and of scope values count Unicode code points. A JavaScript string's
  `length` counts UTF-16 code units instead, so a character outside the basic plane, such as an
  emoji, counts as one code point here but adds 2 to `length`.
- Arguments that decode as a JSON object but break a field rule are refused with
  `KNOWLEDGE_ARGUMENT`: a bound broken, a field of the wrong type, a `limit` that is not a whole
  number (such as 5.5), or a field the call does not list. A `limit` written `5.0` or `5e0` is
  the whole number 5. Numeric bounds apply to the number after it is decoded as a
  64-bit binary floating point value, so a confidence written `1.00000000000000001` is read as 1
  and accepted.
- A scope, in a put or in a recall, has at most 8 entries. Each scope key matches
  `^[a-z0-9_]{1,32}$` and each scope value is a string of 1 to 128 characters.
- Where answers are ordered by key, the order is ascending by character code, which for the
  characters a key may hold is the same as code-point order.

## Put

Put keeps one proposition under a key. It is a write.

| Field | Type | Required | Bounds | Default |
| --- | --- | --- | --- | --- |
| `key` | string | yes | the key rule: 1 to 128 characters matching `^[A-Za-z0-9][A-Za-z0-9.:_-]{0,127}$` | none |
| `text` | string | yes | 1 to 2,000 Unicode code points | none |
| `scope` | object | no | at most 8 entries; each key matches `^[a-z0-9_]{1,32}$`; each value a string of 1 to 128 code points | `{}` |
| `confidence` | number | yes | 0 to 1 inclusive | none |
| `importance` | number | no | 0 to 1 inclusive | 0.5 |
| `confirmedAt` | string, an instant | no | an RFC 3339 date-time with seconds required: `YYYY-MM-DDTHH:MM:SS`, an optional fraction of 1 to 9 digits, then `Z` or an offset `+HH:MM` or `-HH:MM`, such as `"2026-12-11T05:46:07Z"` or `"2026-12-11T16:46:07.250+11:00"` | the moment the host receives the put |

`confirmedAt` says when the realm last confirmed the record. An instant later than the host's
clock counts as the moment the host received the put. `2026-12-11T05:46Z`, with no seconds, is
refused with `KNOWLEDGE_ARGUMENT`. `T` and `Z` are uppercase, and seconds run from 00 to 59: a
leap second such as `2016-12-31T23:59:60Z` is refused with `KNOWLEDGE_ARGUMENT`. The host keeps
at least millisecond precision. Any field not
in this table is refused with `KNOWLEDGE_ARGUMENT`.

A put with a key the installation already holds replaces that proposition whole: its text, scope,
confidence, importance and confirmedAt. It makes the proposition ACTIVE whatever its earlier
status was, so putting the same record twice leaves one proposition. It replaces whole even when
the new `confirmedAt` is older than the one held.

Request:

```json
{
  "key": "learning:42",
  "text": "Deploys on Fridays need a second reviewer.",
  "scope": { "topic": "deploys", "team": "platform" },
  "confidence": 0.8,
  "importance": 0.7,
  "confirmedAt": "2026-12-11T05:46:07Z"
}
```

Answer:

```json
{ "key": "learning:42", "status": "ACTIVE" }
```

## Recall

Recall answers the propositions whose scope matches, best first. It is a read. It takes no query
text: recall is not a text search.

| Field | Type | Required | Bounds | Default |
| --- | --- | --- | --- | --- |
| `scope` | object | no | the same as put: at most 8 entries; each key matches `^[a-z0-9_]{1,32}$`; each value a string of 1 to 128 code points | `{}` |
| `limit` | integer | no | 1 to 50 | 20 |

A proposition matches when it holds every scope entry given, with exactly that value
(case-sensitive). Entries it holds beyond those do not matter. `{}` matches every proposition.

The answer holds ACTIVE propositions only, at most `limit` of them, highest
`effectiveConfidence` first. Equal values are ordered by `key` ascending in character-code
order. The host orders every match this way, then keeps the first `limit`, so a tie at the cut
is settled by key. When nothing matches the answer is:

```json
{ "items": [] }
```

`effectiveConfidence` is a number from 0 to 1. The host measures a proposition's age from its
`confirmedAt`. A put with no `confirmedAt`, or one at or after the moment the host receives it,
has an `effectiveConfidence` equal to its `confidence`. A put with an earlier `confirmedAt` may
start lower once the host applies decay. The host may lower it afterwards as the
proposition decays, and may move an ACTIVE proposition to STALE at any time.

Request:

```json
{ "scope": { "topic": "deploys" }, "limit": 5 }
```

Answer:

```json
{
  "items": [
    {
      "key": "learning:42",
      "text": "Deploys on Fridays need a second reviewer.",
      "scope": { "topic": "deploys", "team": "platform" },
      "status": "ACTIVE",
      "effectiveConfidence": 0.8
    },
    {
      "key": "learning:7",
      "text": "Roll back first, then find the cause.",
      "scope": { "topic": "deploys" },
      "status": "ACTIVE",
      "effectiveConfidence": 0.55
    }
  ]
}
```

## Status

Status tells the realm where the host stands on keys it asks about. It is a read.

| Field | Type | Required | Bounds | Default |
| --- | --- | --- | --- | --- |
| `keys` | array of strings | yes | 1 to 100 keys, each following the key rule | none |

The answer has one entry per key asked, in the order asked. A key given twice is answered twice.
Each entry's `status` is ACTIVE, STALE, SUPERSEDED, CONTRADICTED or MISSING, and its
`effectiveConfidence` is `null` for MISSING.

Request:

```json
{ "keys": ["learning:42", "learning:9", "learning:42"] }
```

Answer:

```json
{
  "items": [
    { "key": "learning:42", "status": "ACTIVE", "effectiveConfidence": 0.8 },
    { "key": "learning:9", "status": "MISSING", "effectiveConfidence": null },
    { "key": "learning:42", "status": "ACTIVE", "effectiveConfidence": 0.8 }
  ]
}
```

## Remove

Remove deletes the proposition held under a key. It is a write.

| Field | Type | Required | Bounds | Default |
| --- | --- | --- | --- | --- |
| `key` | string | yes | the key rule | none |

`removed` is `true` when a proposition was deleted and `false` when none was held.
Being absent is not itself a refusal.

Request:

```json
{ "key": "learning:42" }
```

Answer:

```json
{ "removed": true }
```

When nothing was held under the key:

```json
{ "removed": false }
```

## Statuses

| Status | Meaning |
| --- | --- |
| ACTIVE | Current. The only status recall answers. |
| STALE | The host moved it here as it decayed. |
| SUPERSEDED | The host's store marked it replaced by other knowledge. |
| CONTRADICTED | The host's store marked it in conflict with other knowledge. |
| MISSING | Nothing is held under that key. |

Every status is advice the realm may act on: put the record again to confirm it, or remove it.
No status ever deletes or changes the realm's own record.

## Reads and writes

Put and remove are writes. Recall and status are reads, and they change no text, scope,
confidence or status.

A write is refused with `KNOWLEDGE_READ_ONLY` when it comes from a method the realm declared
read-only, or from a dispatch that came from a page. That refusal happens at the gateway's
preflight, before the call's arguments are read; only the gateway's size bound, which every host
call has, comes before it (see [refusal codes](#refusal-codes)). So a malformed write from such a
dispatch, say a put with no `text` from a page, still answers `KNOWLEDGE_READ_ONLY`, not
`KNOWLEDGE_ARGUMENT`. Reads work from those dispatches.
A consumer running in observe mode may call recall and status. Its puts and removes are refused,
as every write from an observing consumer is; this document does not fix that refusal's code.

If a write's answer is lost, for example the call rejects after the store has already changed, the
write may have taken effect. A status call shows where the key stands. A put replaces the
proposition again, so put the realm's current
record with its own `confirmedAt` rather than retrying a copy that may be stale.

## Refusal codes

The host checks these in the order listed, and a call that breaks more than one answers the first.

Two checks the gateway makes on every host call come around these and carry none of the four
codes, though a runtime may give them a code of its own.
Arguments over the gateway's size bound are refused before
everything below. Arguments that do not decode as a JSON object are refused after
`KNOWLEDGE_READ_ONLY` and before `KNOWLEDGE_ARGUMENT`.

| Code | Calls | When |
| --- | --- | --- |
| `KNOWLEDGE_READ_ONLY` | put, remove | The write comes from a method declared read-only or from a page dispatch. Checked before the arguments are read. |
| `KNOWLEDGE_ARGUMENT` | every call | The arguments are a JSON object, but a bound or type is broken or a field is unknown. |
| `KNOWLEDGE_UNAVAILABLE` | every call | The owner's knowledge store is off. |
| `KNOWLEDGE_FULL` | put | The key is not already held and the installation already holds 10,000 propositions of any status. |

`KNOWLEDGE_FULL` only ever stops a new key. When the installation holds 10,000 propositions, a
put of a key it does not hold answers `KNOWLEDGE_FULL`, while a put of a key it already holds
replaces that proposition and answers ACTIVE. A remove frees room for one more. The limit holds
when puts race: if two puts of new keys arrive for the last free place,
one is stored and the other answers `KNOWLEDGE_FULL`.

On the wire a knowledge refusal carries its code the same way the model call's and the assistant
call's refusals do. These refusals carry a code, but still no detail about which rule failed.
This document fixes the codes, not the envelope.

## Privacy

Nothing a realm puts appears in the owner's personal memory search, and recall never answers the
owner's personal memories.

## A handler example

This handler recalls what the installation already knows about deploys, then puts one record. It
logs a hint when the store is full and rethrows every refusal, so the dispatch fails rather than
reporting a record it never stored.

```typescript
export const learn = async (input: { id: number; lesson: string }, ctx) => {
  const known = await ctx.knowledge.recall({ scope: { topic: "deploys" }, limit: 5 });
  ctx.log(`recalled ${known.items.length} deploy lessons`);
  try {
    await ctx.knowledge.put({
      key: `learning:${input.id}`,
      text: input.lesson,
      scope: { topic: "deploys" },
      confidence: 0.7,
    });
  } catch (e) {
    if ((e as { code?: string }).code === "KNOWLEDGE_FULL") {
      ctx.log("knowledge is full; remove an old lesson first");
    }
    throw e;
  }
  return {};
};
```

## Not defined here

This document does not define an owner grant for these calls, what happens to an installation's
propositions on uninstall, how decay works or when it runs, or semantic search in recall.
