# Hosts retain Realm authority across sandbox execution

A host admits a captured Realm artifact and its requested capabilities before executing code.
The selected backend receives the program, bounded arguments and mediated callbacks. It does
not receive a World object, host filesystem path, credential store or provider token.

An author writing a captured realm in TypeScript starts from [TypeScript realms](TYPESCRIPT_REALMS.md),
which shows each declaration in `realm.ts` form and links back to the sections here.

## Source declarations

Hosts read `realm.ts` directly under the [definition evaluation rules](TYPESCRIPT_REALMS.md#definition-evaluation).
The entire transitive definition import graph is subject to those rules before admission.
Handler isolation does not make unrestricted definition evaluation safe. A host must enforce
confinement and deterministic evaluation before admitting the declaration, or refuse it.

File-form declarations below describe legacy compatibility. They do not require generating
or committing files from `realm.ts`, and do not add features to YAML. When both forms are
present, [source selection](TYPESCRIPT_REALMS.md#source-selection-and-legacy-compatibility)
uses only `realm.ts` for declarations and reports ignored legacy paths.

## Admission

An invocation retains its World, Realm installation, artifact digest, approval revision and
handler. Every host effect checks that retained authority. Retries and nested calls preserve
it; a newer approval does not authorize an older invocation. Removing a grant blocks later
operations but cannot undo an effect that has already completed.

In a Wasm guest, every `ctx.gateway.<namespace>.<operation>` call and `ctx.writePropose` returns
a promise. It resolves to the host's answer or rejects with the refusal.

A source grant has its own revision. It remains stable across unrelated handler or consumer
approval changes, allowing self-consumption and cyclic pipelines. Removing and reapproving a
source, changing its artifact or reinstalling the Realm invalidates the old source reference.
The host allocates revisions; Realm declarations and guest arguments cannot assign them.

```mermaid
flowchart LR
    Capture[Verified Realm capture] --> Target[Retained invocation]
    Approval[Owner grants] --> Target
    Target --> Backend[Selected sandbox backend]
    Backend --> Callback[Host callback]
    Approval --> Check[Current handler and source checks]
    Callback --> Check
    Check --> Journal[Bounded durable journal]
    Journal --> Receipt[Receipt after force]
    Journal --> Replay[Approved consumer replay]
    Replay --> Target
```

## Data pipes

A channel is a general data pipe. Discord messages, webhook events, database change feeds
and Realm-produced events can supply it. A channel may be inbound, outbound or bidirectional;
a live conversational connection is one provider adapter.

`data-pipes.yml` version 1 declares sources and consumers:

```yaml
version: 1
sources:
  - name: changes
    stream: events
    type: note.changed
consumers:
  - name: archive
    handler: notes.store
```

Either list may be omitted. Source and consumer names are unique within their own lists.
A source supplies its name, partition stream and event type. A consumer supplies its name
and a captured `namespace.function` handler. Neither declaration supplies credentials or
selects an owner World. Consumer names identify independent cursors.

A legacy Realm may carry four further declaration files, and a consumer
file is held to the same rules whether the host reads it at installation or at run time: a key
the host owns is refused at both, so is a handler the Realm never declared, and a conforming
consumer is accepted at both. A consumer file carrying a YAML tag or anchor is refused, and the
same file without them is read. `channels/<name>.yml` declares one channel: its transport,
endpoint, credential and handler. `sources/<name>.yml` names the channel a source draws its
events from. `consumers/<name>.yml` names the source and the handler, and says whether that
consumer speaks to the assistant, which is dispatched as declared. `credentials.yml` is a
non-empty list of declared credentials. A source name the Realm's `data-pipes.yml` already
claims is refused, and one unreadable file refuses its own scan without leaking its contents.

Source approval grants publication. Consumer approval grants access to one exact source
reference and requires separate handler approval. Host-source references bind a World,
provider registration, source revision and stream. Realm-source references bind a World,
Realm installation, artifact digest, source name, source-grant revision and stream.

A host must reject unknown declaration fields, duplicate names or keys, YAML aliases/tags,
malformed Unicode and scalar coercion. The governed reference implementation limits the
file to 64 KiB and each list to 128 entries. Source field values are nonblank, exclude control
characters and occupy at most 256 UTF-8 bytes.

## Publication

A captured handler uses `gateway.channel.publish`; Wasm handlers access it through
`ctx.gateway.channel.publish`:

```typescript
const receipt = await gateway.channel.publish({
  source: "changes",
  eventId: input.eventId,
  streamId: input.streamId,
  occurredAt: input.occurredAt,
  payload: { noteId: input.noteId },
});
```

All five fields are required. `occurredAt` is an ISO instant and `payload` is a JSON object.
The host derives the owner, installation, event type and partition from the retained target
and verified declaration. `streamId` identifies a logical event stream within that partition.
It does not select another source or World.

Publication returns `{receiptId, offset, replayed}` after the durable append. Keep the
producer identity, stream ID, event ID and payload stable on retry. A retry is the same event
when its source, event ID, stream ID and payload match, whatever its `occurredAt` says: it
returns the original receipt, and the first stored time stands. A different payload or stream
under the same event ID is refused. A receipt confirms acceptance, not completed downstream
effects.

The governed reference implementation accepts at most 64 KiB UTF-8 JSON with nesting depth
32 and string values up to 65,536 characters. It rejects extra fields, duplicate keys,
trailing JSON and invalid Unicode. This callback route requires a retained captured
invocation; the owner-authenticated and delegated-bearer ingress routes below append to the
same journal through their own authenticated identity instead, with no captured guest
invocation in the loop. There is no generic HTTP publication tool.

## Reading back a realm's own records (proposed)

A handler reads the records its own Realm published to one of its sources with
`gateway.channel.read`; Wasm handlers use `ctx.gateway.channel.read`:

```typescript
const { entries, next, last } = await gateway.channel.read({ source: "changes", after: 0, limit: 50 });
```

`source` names a source the Realm declares, `after` is an offset (0 when omitted) and `limit`
is a whole number from 1 to 100. The answer lists the records with offsets above `after`,
oldest first, at most `limit` of them, each as `{offset, gap, record}`: `record` holds the
`eventId`, `streamId`, `type`, `occurredAt` and `payload` as published, and `gap` is true where
earlier records are no longer held. `next` is the offset to pass as `after` to read on, equal to
`after` when nothing was returned, and `last` is the source's newest offset, 0 when it holds
nothing. To get the newest `n` records, read once to learn `last`, then read after
`last - n`.

A read answers only the calling Realm's own records of that source in the World the invocation
runs for. It never returns another Realm's records, even of a source with the same name, nor
another World's or installation's, and a request cannot select any of them. The record does not
say who published it. An undeclared source, or a call from anything that is not a Realm
handler, is refused as not granted; a `limit` or `after` out of range is refused as invalid.
The answer holds only as many records as fit the invocation's payload budget, so it may hold
fewer than `limit`; a single record larger than that budget is refused as too large rather than
skipped. Each read counts as one host call against the invocation's budget and is recorded like
any other host call.

## Channels

A channel declaration names exactly one transport (a live socket, a polled endpoint, or an
inbound webhook), and the host refuses any other. It names the captured handler its frames are
delivered to, spelled as a namespaced verb, and that handler must be one the Realm's own
inventory declares. It names a credential the Realm also declares and never says where the
secret lives. Host-owned fields are refused in a declaration, as are unknown keys and keys
belonging to another transport. An outbound channel declares a reachable provider origin;
loopback and bare addresses refuse, only the scheme that transport speaks is accepted, and the
url may carry one credential placeholder in its path or query and nothing else in braces. One
file declares one channel name, the file is at most 64 KiB, and a symlink is refused however
good the file it points at.

Proposed: an outbound channel needs the owner's approval and also refuses a destination that
resolves to a nonpublic address when the host connects. See
[egress destinations](#egress-destinations-and-what-an-approval-covers-proposed).

The host attaches the bound credential, and a socket carries it on the upgrade; a polled
endpoint carries it on the request, or, where the declaration says the credential travels in
the path, exactly once in the path and in no header. A bearer credential goes out under the
declared scheme word, or under the usual one when none is declared. The api document has to
agree: its http security scheme is the declared word, or the usual one when none is declared,
and a document that spells another word is refused at install in either direction. A socket
channel may declare a handshake whose named reply field supplies the url it connects to; the
handshake goes out under the channel's own credential rather than the one serving the named
operation, and borrowing that operation does not borrow its approval. A handshake cannot name
an author-declared POST read: it supplies no request body. A reply missing the
declared field refuses rather than connecting somewhere unnamed, and a handshake url outside
the operator's allowed origins is refused. Redirects are never followed.

An inbound channel is served at an address the host mints at approval, and the address shown to
the owner is the one the host serves. A request is dispatched only after its declared signature
verifies against the bound secret; a body changed after signing is refused and a timestamp
outside the declared window is refused. An inbound channel may declare a verification reply,
which the host answers itself after the signature check, dispatching nothing, either echoing a
named field or returning a declared constant. A badly signed check is refused like any other
request, an ordinary event at such a channel is still dispatched, a verification reply is
refused on the outbound transports, and a constant answer over a kilobyte is refused at
declaration. The host's own authority headers never reach the guest, and the receipts answered
back are the publications the handler actually made.

A dispatch hands the guest the frame, the cursor the last dispatch left, and the headers the
transport carried; where there is no cursor yet and the transport carried no headers, neither
is handed over. Control frames reach the guest as an open and a close carrying the host's own
reason and nothing else, and every close reason is a tag from the host's own list. A keepalive
tick is its own kind of control frame, distinguishable from a real open, reaches the guest as
such, runs on its own declared schedule while the connection is open, and costs nothing against
the frame budget because the host authored all of it. Binary frames are dropped and counted,
never handed to a handler. A cursor the handler returns is kept along with the parameter name
it asked for and is sent on the next request under that name; a handler that threw leaves the
cursor where it was, and the cursor a handler is given is the one read before it ran. Each
installation and each channel keeps its own cursor, and a replacement is whole or not at all.

Reconnect backoff doubles from one second and stops at five minutes, jitter only shortens a
wait and never past the floor, and an operator's configured limits replace those defaults. A
provider close reconnects, and the reopened channel carries the cursor the last dispatch kept.
A socket handler may ask the host to end the connection: it ends after the handler in flight
returns, and the guest sees a close carrying the reason `guest` followed by a fresh open. That
request reaches only the channel's own live connection and refuses on anything else. A polled
endpoint may not poll faster than the operator's floor, whatever interval the Realm declared; a
429 or a 5xx dispatches nothing and waits out the backoff, while a 401 or a 403 closes the
channel with an error, tells the owner the status, and stops polling.

Budgets are per source per rolling minute, and two sources or two installations never spend
each other's. The six hundred and first frame in a minute is dropped and the cursor holds at
the six hundredth; each window costs the owner one visible problem and no more. An over-budget
frame never reaches the handler and never moves the cursor. A frame over the size limit is
dropped without spending a slot in the rate window, publications carry their own budget and
their own drop reason, and two sources or two installations never spend each other's budget. A
polled response past the frame cap is dropped rather than handed to a guest, and an inbound
body over the cap is refused before anything is looked up while a body at the cap is still
verified and dispatched. Repeated drops of one kind are counted every time but told to the
owner once.

Egress is bounded by the declared origin: a channel pointed at an origin the operator never
allowed refuses at start, before any connection. Guest-authored outbound bytes may carry the
credential placeholder, which the host substitutes on the way out, leaving the guest's own text
unchanged; an outbound frame holding the credential anywhere else is refused and never written,
including in an encoded form, and a cursor parameter name that spells the credential refuses
the request rather than sending it. Inbound content is scanned the same way: a provider
response that says the credential back is dropped whole rather than handed to a guest, encoded
forms included. Frame content is guest text and reaches no log line, including the content of a
refused request. The publications a dispatch reports are the host's own count, not the
handler's word for it, and a count the handler writes into its own result is not the reported
one.

## Credentials

A captured Realm declares the credentials it needs in `credentials.yml` by purpose (kind,
provider, description and docs link), and never says what the secret is or where it lives. A
conventional Realm names its keys in `keys.yml` instead; both work, and
[keys and declared credentials](README.md#keys-and-declared-credentials) says which applies
where. Declared credentials are the recommended path for new Realms. Five kinds are accepted and
anything else is refused. Only an authorization-flow credential carries scopes, and it names at
least one. A bearer credential may name the scheme word its token is sent under, and a scheme
the host would not put in a header is refused. Two entries may not claim one id, a docs link
the host would not show a person is refused, and a credential nothing in the Realm references
refuses the whole list.

The owner binds each declared credential: the owner's view is the list the Realm asked for,
showing nothing bound yet. A pasted secret is filed in the owner's wallet under a derived key,
and the grant holds only that key; an existing wallet item may be bound only when its shape
matches the declared kind; an authorization-flow credential is refused as not yet implemented
and names the follow-up. A binding survives a restart, and concurrent binds leave exactly one
winner with no orphaned secret. A pasted secret reaches the wallet and nowhere else, and a
failure after storage leaks it no further than a refusal does.

Nothing starts before binding: no transport is constructed while a credential is unbound, and
one is built once it is bound. Readiness names what is missing, a grant carrying no wallet key
is not a binding, each channel waits on its own credential and not another's, and a granted
source with a bound credential is ready. An unapproved source blocks the channel even when
every credential is bound.

Rebinding rotates: the running transport is stopped with a rotation reason and a fresh one
starts; the revision advances and the replaced secret is dropped. A rotation waits for the
frame already inside the handler before it dispatches the close, comes to rest, and a later
start reads whatever value the binding now names. An inbound channel rebinds only after the
request in flight is out, and a request signed with the credential the owner rebound away from
is refused.

Revocation closes and does not reopen: revoking the source closes the channel as revoked and no
later pass reopens it; revoking the installation closes its channels on the next reconcile;
revoking a credential drops the grant and the secret the host filed, and cannot be done twice.
A revocation arriving while a rotation is still draining is permanent, an inbound revoke
finishes the request in flight and refuses every one after it, and a channel with no credential
bound refuses every request.

The host, not the guest, puts the value on the wire: an outbound frame goes out with the
credential substituted while the guest's own text is unchanged, the host's own authority
headers never reach the guest, and an outbound request that would echo a path credential back
is refused rather than sent. The host reads whichever wallet item the grant names at the moment
it is needed, and a read that fails costs that attempt without putting anything it said into a
log. Where a declaration says the credential travels in a request path, the host substitutes it
at the declared placeholder and nowhere else; a url with no placeholder, or with two, refuses
rather than guessing; a url that already holds the credential refuses rather than sending it
twice; and a url whose decoding would spell the credential a second time out of one insertion
refuses. An outbound request that echoes the credential nowhere else is admitted, while an echo
in a header, in a header name, or in the body under any supported encoding is refused. The scan
has a documented depth and a documented limit, and a request that would spend the whole work
allowance is refused rather than admitted.

## The assistant call

A consumer may declare that it speaks to the owner's assistant, and the owner grants that one
consumer at a time. A consumer that never asked cannot be granted one, and the owner can see
and withdraw the grant from the same surface as the other approvals. A call from a consumer
with no grant is refused and no session is ever created, and so is a call from a sender the
owner has not paired. A refusal is returned to the guest as a code and never rides in an
exception message, so a Realm can answer with its own pairing hint. In a Wasm guest the call
rejects with an error whose `code` is `ASSISTANT_NOT_GRANTED` or `SENDER_NOT_PAIRED`. A call
from a paired sender returns the assistant's final message and nothing else; a session evicted mid-turn still
answers, and the next call gets a fresh one. Withdrawing the grant refuses the call in flight
and everything after it, while unpairing a sender lets the turn in flight finish and stops the
next one. What a sender wrote never reaches a log line, a meter or a span.

## The model call

A Realm that declares the `model` capability asks, at admission, to put questions to the
owner's model. The owner grants or withholds it on its own, like any other approval, and can
withdraw it from the same surface. A Realm without the declaration has no model call, and a
handler that asks anyway is refused. The grant unlocks nothing else: no API, no graph read, no
credential.

The handler names a role, never a model or a provider: `cheap`, `workhorse` or `best`, or none
for the owner's default. The host chooses the model behind each role, holds the credential and
pays the call against the owner's budgets; the guest never sees a model name, a key or a
provider reply beyond the text. The request carries the prompt, the role, up to eight skill
names and an output token cap, and nothing else; any other field refuses the call. A skill is
named, never sent: it is one of the Realm's own under `skills/`, bare or as
`<realm>-<skill>`, or one the owner's World already has, and the host supplies its text. The
reply is the model's text and whether the host cut it.

Every refusal is a code, never prose: `MODEL_NOT_GRANTED`, `MODEL_SKILL_UNKNOWN`,
`MODEL_CALL_BUDGET`, `MODEL_DAILY_BUDGET` and `MODEL_PROMPT_TOO_LARGE`. A request the host
cannot read is refused with no code. The call is bounded three ways: by calls per dispatch, by
prompt bytes and output tokens, and by time, since it runs inside the dispatch's own deadline.
The reference host allows two calls per dispatch, 64 KiB of prompt and 4,096 output tokens
across them, and a daily budget the operator sets. The prompt and the reply are the Realm's own
words and reach no log line, meter or span, as [observability](#observability) requires.

This is the only model surface a captured handler has. The `gateway.ai.*` calls in the main
specification belong to the conventional code-mode sandbox, lenses and routines; a captured
handler does not see them.

## Pairing

The owner mints a pairing code for a granted consumer; it has the pairing shape and is never
readable again. A consumer the owner has not let answer cannot be given a code, and a code
minted for one installation is not there to claim on another. Redeeming a code pairs the thread
it arrived on, persists the binding, and works exactly once. Minting again invalidates the code
the owner walked away from, a redemption that stalls until the code expires binds nothing, and
senders racing one code produce exactly one binding. Pairing does not advance the installation,
so a call holding the earlier revision still stands, and a sender pairing while the owner is
acting does not spoil the revision the owner holds. The owner sees the senders a consumer
answers and can stop answering one; unpairing a sender who is not paired is a conflict, not a
silent success; a pairing and an unpair colliding either both land or the loser is told so; and
an owner acting on an installation that has moved on is told so. Pairings survive a restart,
and the pairing endpoints are served under the versioned prefix, the declared path alone being
no surface at all.

## Polling positions

A captured poller reads its source cursor with `gateway.channel.position({source})`, which
returns `{position: string | null}`. It commits a page through `gateway.channel.publishBatch`:

```typescript
const { position } = await gateway.channel.position({ source: "changes" });
const receipt = await gateway.channel.publishBatch({
  source: "changes",
  batchId: page.id,
  expectedPosition: position,
  nextPosition: page.nextCursor,
  events: page.events,
});
```

Each event has `eventId`, `streamId`, `occurredAt` and object `payload`, with the same meaning
as single publication. All batch fields are required; only `expectedPosition` may be null.
The host appends the events and cursor change in one journal frame. A mismatched expected
position refuses the batch. An empty event list may advance the cursor. The receipt contains
`receiptId`, `offsets` and `replayed`.

Keep the batch ID, event identities, original timestamps, payloads and both positions stable
when retrying a page. An identical retry returns its original receipt; changed content under
the same batch ID is refused. A frame may already be durable when admission is revoked and
the response is refused. Admission is checked after force and before returning to the guest;
a retry still needs current authority. Receipt replay does not repeat the cursor update.

Position reads and batches require the current handler and same-installation source grant.
Requests cannot select an owner, World, installation or event type. A cursor belongs to the
logical source and its declared partition stream, not an event's `streamId`. Approving an
updated artifact preserves that logical cursor. A provider change or incompatible cursor
format needs a new source/stream identity or an explicit migration.

The reference host limits position requests to 8 KiB of UTF-8 JSON and batches to 1 MiB with
at most 256 events. Positions are nonblank opaque strings of at most 4 KiB UTF-8, without NUL.
A batch ID, event ID and stream ID are each nonblank, NUL-free and at most 256 UTF-8 bytes;
an occurrence timestamp is bounded to 128 bytes and an event payload to 256 KiB (4 KiB when
the event instead carries a gap marker). A duplicate event ID within the same batch refuses
it. Strict JSON parsing, journal payload limits and host/Realm storage caps also apply. These
callbacks work on the `wasm`, `native` and `docker` hosts. They support Realm-authored pollers using
approved schedules and API operations; automatic provider polling and webhook adapters remain separate.

## Replay

A consumer receives all seven fields by default (`offset`, `eventId`, `streamId`, `type`,
`occurredAt`, `gap` and `payload`) unless a [declared trigger](#captured-trigger-profile)
narrows the selection down to a subset of them. The envelope omits host paths, credentials
and authority selectors. Processing retains the source and consumer grants through host
callbacks and nested calls. A checkpoint advances only after the handler succeeds and
admission remains current. A host retains at most 1,024 sources, and at most 128 captured
consumers may bind to any one source; registration or delivery can refuse at these limits
even while the journal still has byte capacity to spare.

Delivery is at least once. A failed or interrupted handler keeps its durable offer for retry;
external effects need their own stable idempotency key. A redelivered handler may make a new call
to an [author-declared POST read](TYPESCRIPT_REALMS.md#post-searches-under-a-read-grant-proposed),
subject to the same grant and mode checks. That is not a transport retry of the original request.
A completed Signal Bus handoff does not confirm completion by every bus listener.

The reference implementation restores Realm source bindings on World load and rebuild.
After restart, replay begins when the owner World loads through startup warming or first
access. Provider connectors retain a separate approved lifecycle. Source discovery starts
no guest execution; the bounded replay scheduler performs delivery.

## Legacy event declarations

The reference host excludes live Realm `events/` files from runtime loading when captured
execution is selected. This covers scheduled polls, manual polls, webhook event projection
and declared-signal discovery, including a World previously loaded in compatibility mode.
The host checks the execution model before resolving live Realm directories.

With admission on, a captured Realm's `actions/`, `events/` and `webhooks/` are not loaded, and
each of those kinds the Realm ships is reported once as a loading problem.

Captured data-pipe publication and approved channel consumers keep their existing paths.
Generic captured polling and webhook event manifests remain unsupported. Explicit owner
webhook actions use a separate route. Declaration reads for authoring do not register a
source or grant execution.

## Capacity

Every Realm has finite host-enforced execution and storage limits. A dependency declaration
cannot increase them. Journal records, consumer control frames and recovery metadata count
against host storage policy. Exceeding a limit must refuse new writes without acknowledging
an uncommitted append or deleting unread records.

The reference journal defaults to 64 MiB shared across the host and 8 MiB of retained frame
bytes per World and Realm installation. A separate free-space check reserves 64 MiB. The
per-Realm charge spans all source names and streams. Reinstalling does not reclaim the old
installation's bytes from the shared limit.

By default, the reference journal reserves 25% of frame capacity for consumer control writes,
within both existing caps. The shared percentage applies after its metadata allowance.
Appends stop at the lower ceiling; adoption, offers and checkpoints may use the remaining
capacity. All frames consume append capacity. Hosts may configure 0 to 50%; zero disables the
reserve. Changing it affects new appends without rewriting existing data. A full total budget
can still block offers or checkpoints.

A record becomes eligible for reclamation once every adopted consumer of its source has
checkpointed past it; the reference host's automatic compaction only rewrites the log once
usage crosses a configured threshold (50% of frame capacity by default) and the rewrite
would shrink the log by a configured minimum (10% by default), so an eligible record can sit
unreclaimed for a while under those defaults, and automatic compaction also skips a rewrite
when the host's temporary scratch space is unavailable. An explicit compaction request
follows the same worthwhile-shrink check but, unlike the automatic path, refuses outright
when scratch space is short rather than skipping silently. A source with no consumer keeps
its records until capacity refuses new writes. Reclamation
never changes an offset, a source position, a consumer checkpoint, a pending offer or a
delegation, and a rewrite that fails at any step leaves either the previous log or the
complete replacement; it never acknowledges a lost record. A consumer adopted after
reclamation starts at the retained horizon, so replay of history is best-effort within
retained capacity. Reclamation needs bounded temporary space for the replacement within the
host's free-space reserve; without it the host refuses as full rather than rewriting.

Exact retries hold inside bounded windows after reclamation. The reference host defaults to
keeping the latest 256 batch receipts per source, configurable from 16 through 65,536, and
the identities of the last 256 reclaimed events, configurable from 0 through 65,536: inside those
windows a retry of the same event returns its receipt or the original offsets, even when it
carries a fresh `occurredAt`, and conflicting content is refused; outside them a retry is appended as a new event. This is the
at-least-once boundary between a host receipt and an external effect. A positioned batch
whose exact receipt is still within the retained window replays that receipt even when its
expected position no longer matches the source's current position; a positioned batch is
refused for a stale expected position only once its identity falls outside that window.

## Credentials and databases

Credentials remain in owner-scoped host storage. Guests refer to approved operations and
sources; they do not receive token values, wallet key names or a general credential lookup.
The host must constrain credential use to the approved destination and operation and keep
secrets out of guest results, error messages and logs. Ambient process environment variables
are not authority for a governed Realm.

External SQL belongs behind bound Virtual Cypher, approved producers or typed operations.
Use `params` for query values, including lists and nested objects. Raw `gateway.sql` access
is not a portable guest capability. Owner database setup selects a host-configured target
and its digest before storing credentials; target approval alone does not make it queryable.
Upgrade and revocation require the current installation and revision. Replacement approval
invalidates old access before removing its credentials. Revocation requires no database
connection and remains available when the configured target has been removed.

The legacy `token-env` spelling, which names a wallet entry directly on a captured API
operation, is deprecated in favour of a declared credential the owner binds, and an entry
migrated to a declared credential appears in the declared list alongside the native kinds. The
wallet entry it names may be one a conventional Realm's key entry also stores; see
[keys and declared credentials](README.md#keys-and-declared-credentials). A
declared credential's id is read in either of the two spellings the wire carries, and an id the
host will not read a credential under is refused.

A private SQLite dependency serves the Realm's own computation or persistence. Its database,
WAL, snapshots and recovery overhead must fit that Realm's finite budget. It grants no access
to an external datasource. The host channel journal is a separate delivery facility.

## Captured API operations

A captured Realm may declare approved API operations in `apis/apis.yml` using vendored
OpenAPI documents. Each operation binds a fixed destination and a key from the owner's
wallet, unless its entry is declared `auth: none`. In the governed profile, `token-env`
identifies a wallet entry; it does not authorize an environment-variable fallback. The fallback a
conventional Realm may use in the local or first-party tier ([Auth](README.md#auth)) never
applies to a captured Realm. The guest supplies operation arguments, never credentials, headers,
server overrides or an alternative URL.

An entry declared `auth: none` reads a public API and sends no credential. It names no
`credential` and no `token-env`, lists no write operations, and its document declares no
security requirement on the selected operations and no credential placeholder in its server
URL; any of those refuses the Realm's API declarations. The owner still approves each of its
operations, and the host's allowed origins still decide where it may go. An approval names the
operation and its destination, so a capture that sends it elsewhere, or switches it between
`none` and a credential, needs approving again. A keyless call is held to the same argument,
transport and response limits as any other read. GraphQL sources do not take `none`.

Owner preview shows the captured digest, installation revision, operation destination and
required wallet key name, or that the operation needs none. Grant and revoke requests select
the displayed installation and revision. Granting a credentialed operation binds the current
wallet value. Changing or deleting that
value prevents its use while the value is absent or differs from the approved value.
A different value requires approval. That holds however the value changed, including a person
replacing a key entry that stores the same wallet entry. Restoring the identical approved value
resumes access; explicit operation or Realm revocation prevents that. Revocation remains available after
key deletion. These mutations advance the Realm installation revision, so
older retained invocations become stale.

The host checks the retained handler, consumer and operation grants and current credential
binding before network access and before returning data. API approval does not grant access
to another operation. Provider responses and errors must not expose the injected credential.
The provider itself is trusted with that credential: rejecting common echoes cannot prove
that a malicious provider has not transformed it into other response data. Revocation cannot
undo a request already accepted by the provider.

### Egress destinations and what an approval covers (proposed)

These rules hold for every outbound request a Realm causes: an API operation and an outbound
channel alike.

- **Names.** A destination is a DNS name of at least two labels. An address literal, a single
  label, and a name under a special-use suffix (`localhost`, `localdomain`, `local`,
  `internal`, `intranet`, `private`, `corp`, `home`, `lan`, `home.arpa`, `arpa`, `test`,
  `invalid`, `example`, `onion`, `alt`) refuse without any lookup.
- **Addresses, at connect time.** The host resolves the name when it connects and refuses the
  request unless every address the name resolves to is public. Refused for IPv4: this network
  (`0.0.0.0/8`), private (`10/8`, `172.16/12`, `192.168/16`), shared address space
  (`100.64/10`), loopback (`127/8`), link-local (`169.254/16`), the IETF protocol and
  documentation blocks (`192.0.0/24`, `192.0.2/24`, `198.51.100/24`, `203.0.113/24`), the 6to4
  relay (`192.88.99/24`), benchmarking (`198.18/15`), multicast (`224/4`) and reserved
  (`240/4`). For IPv6 only global unicast (`2000::/3`) is allowed, and within it the IETF
  protocol block (`2001::/23`, which holds Teredo and ORCHID), documentation (`2001:db8::/32`
  and `3fff::/20`) and 6to4 (`2002::/16`) refuse. One refused address refuses the name, even when
  others are public.
- **Pinning.** Every connection goes to an address checked for the declared name. A destination
  cannot change to an unchecked address between validation and connection. TLS verifies the
  declared host name.
- **What a refusal says.** A refused name or address refuses the API call as a refused origin,
  with a fixed reason that never names the host. A name that does not resolve is a network
  failure. A channel whose declared name is refused stops; a channel whose name resolves to a
  refused address backs off and tries again, since DNS can change.
- **What an approval covers.** The operation destination in an approval includes its scheme,
  host, port and base path. Moving any part of that destination requires approval again. The
  captured content and credential binding remain subject to the approval and revocation rules
  above, including resumption when the identical approved credential value is restored.
- **Channels need approval.** An outbound channel fetches nothing until the owner approves it.
  The approval covers the captured content, the channel, its URL as declared, with the
  credential placeholder unexpanded, and the bound value. A change to any of them pauses the
  channel until the owner approves again. A channel whose URL would place the credential in the
  scheme or the host never starts.
- **Fixed headers.** An API entry's fixed `X-...` headers go out on every call as declared, under
  the rules in [TypeScript Realms](TYPESCRIPT_REALMS.md); a set that breaks them refuses the call
  before anything is sent. The authentication row below governs `User-Agent`.
- **Logs and errors.** The key never appears in a log line, an error or a refusal: not under its
  parameter name as written or URL-encoded, and not as its value as written or encoded.

The reference profile below describes bodyless GET reads. The proposed captured `realm.ts`
[POST search rule and conformance examples](TYPESCRIPT_REALMS.md#post-searches-under-a-read-grant-proposed)
add author-declared JSON lookups under a read grant; they do not extend legacy `apis/apis.yml`.

| Declaration | Support |
| --- | --- |
| Specification | Vendored OpenAPI 3 JSON under `apis/`, or (proposed) the same document as one YAML 1.2 core-schema document, not named `apis.yml` or `apis.yaml`, with no anchor, alias, explicit tag, non-string key, repeated key or non-finite number; no remote documents or external references. |
| Destination | One fixed HTTPS origin per API, port 443, validated public addresses and verified TLS hostname; no redirects. |
| Operations | Explicit GET operation IDs for reads, at most 128 per Realm; `post`/`put`/`patch`/`delete` operation IDs for writes under the [write-operation profile](#write-operations), each under its own grant. |
| Arguments | At most 64 scalar path/query parameters and 64 KiB JSON; a read operation takes no request body and no caller headers beyond the fixed set below. Each string argument is checked for a path-safe alphabet or a nonempty, control-free string as its location requires, capped at 2,048 characters; `body` is a reserved argument name a read operation cannot use; an integer is bounded to a signed 64-bit value and a number must be finite. |
| Validation | Types, required fields, enum and string-length limits; numeric ranges and regex annotations remain provider validation. |
| Authentication | API key in a query parameter or header, HTTP bearer token, or `auth: none` for a public read API; optional fixed `X-` headers. The `User-Agent` that goes out is, in order: the admitted credential when the operation's API key travels in that header; else the fixed, capture-bound value the proposed profile permits (one, refused if it collides with the authentication header); else the host's own value, naming the host and the calling Realm. The reference host's guest egress path differs: it always sends its own `User-Agent`, a declaration cannot override it, and it refuses an API key scheme placed in that header. |
| Transport | The assembled request URI is bounded; a non-2xx provider status, unsupported content encoding, or a response exceeding the transport's own deadline all refuse the call. A small valid JSON payload alone does not guarantee acceptance. |
| Response | At most 1 MiB of strict UTF-8 JSON; common credential echoes and diagnostic exception text are refused. |

The initial implementation rejects unsupported auth schemes, parameter references, alternative
servers, a read operation carrying a mutation, and credential injection into HTTP
framing/control headers; the separate write-operation profile above is where a captured
Realm reaches `post`/`put`/`patch`/`delete` operations under their own grant. In captured
Worlds, live Realm API declarations do not create legacy tools or trigger credential
resolution. Approved operations are also available directly through the owner gateway and
its generated descriptors. An API-only Realm needs operation approval but no handler grant
or executable program. Previously discovered tools must refuse after an installation revision
change or revocation and while the wallet value differs from the approved value. Direct tools
retain the captured API contract even if source files change.

Captured API namespaces cannot shadow ordinary gateway tools or captured handlers. The
shared producer, enrichment, query-bound-operation and generic signal catalogs exclude
direct captured API tools until those callers carry retained authority. A legacy Realm
callback cannot use a direct owner tool to bypass its captured callback requirements.
Explicitly owner-authored World APIs keep their separate path. The API profile provides
neither a general credential lookup nor complete OpenAPI schema validation. Captured
handler producers can use the same approved API receiver. Graph-backed lens integration
remains open.

### Write operations

A captured `apis/apis.yml` entry may also declare `write-operation-ids`, naming OpenAPI
`post`, `put`, `patch` or `delete` operations with an optional JSON request body, alongside
its existing read `operation-ids`:

```yaml
write-operation-ids: [createReview]
```

A Realm declares at most 32 API entries. An entry's read `operation-ids` list must stay
nonempty even when it also declares writes, and at most 64 write ids are accepted per entry,
within the same 128-operations-per-Realm ceiling the read profile already enforces. A write id cannot also appear among the read
ids, and the write list is checked against the same vendored document, the same
destination, port and TLS rules as a read operation. A request body, when present, is
declared as an OpenAPI `requestBody` object holding only a `content` key (no `required` or
`description` alongside it), whose sole entry carries only `application/json` content, whose
own schema is either an inline object or a reference local to the vendored document's own
`#/components/`; the request body itself is bounded, at most 64 KiB.

The host refuses: a write id already listed as a read id, or vice versa; an unknown write
id; a `get` operation listed under `write-operation-ids`; a request body of any content
type other than `application/json`; a schema reference outside the document's own
components, including a reference to another server or document; and a destination,
redirect or authentication shape a read operation would also refuse.

A write operation now runs under its own owner grant, separate from the read grant for the
same key: approving a Realm's read operations does not approve any of its writes, and
revoking the write grant leaves reads untouched. Invoking an approved write sends the
request exactly once, carrying an idempotency key the host derives from the installation,
the operation and its arguments; the host never retries a write on its own. If the response
is lost once the request has gone out, the host refuses with a fixed message reporting the
effect as unknown, rather than guessing whether the destination received it. Revoking the
write grant between an owner's approval and the invocation that follows refuses the call.
The owner's approval view lists write operations distinctly from read operations, so
approving a Realm's reads is never mistaken for approving its writes.

The guest supplies the body under the operation argument named `body`. The host validates
it against the operation's own declared request schema (object shape, required
properties, the four scalar types, enum values and arrays) before it goes anywhere near
the network; an omitted or null `body` is accepted when the operation declares no request
schema, since a declared request body is not itself compulsory. This check is bounded
transitively by the 64 KiB argument cap above, since the body is a subset of that payload.

The [proposed TypeScript POST search profile](TYPESCRIPT_REALMS.md#post-searches-under-a-read-grant-proposed)
specifies a bounded HubSpot `after` continuation. General API pagination and an MCP transport
remain separate; GraphQL operations have their own [profile](#captured-graphql-operation-profile).

### Result admission

After a handler completes, the host rechecks its original retained target before returning
the result. Realm revocation, installation revision changes, lost consumer/source constraints
and interruption refuse a late result. The host does not replace stale authority with a
newer approval. Completed effects cannot be undone by this check.

## Backends and dependencies

The contract separates admission from backend selection. A host may implement Wasm, Docker
or another isolated backend while preserving retained identity, bounded I/O, mediated effects
and refusal behavior. A remote backend must preserve those checks and authenticate its
transport; backend placement does not grant access to credentials.

Captured execution of a Node bundle, on `native` (however the host runs it) or on `docker`, can
load bundled CommonJS and JSON artifacts from `dist/node_modules/`. The reference host verifies
at most 256 runtime entries totaling 8 MiB and resolves package main/index, subpaths, relative
modules and cycles inside the captured bundle.
Missing imports have no host fallback. Package exports maps, ESM and native module loading
are unsupported. Bundled code receives no additional authority or credentials.

A legacy Realm can declare exact package requirements in `dependencies/manifest.json`:

```json
{
  "version": 1,
  "runtime": "typescript",
  "dependencies": [
    { "ecosystem": "npm", "name": "formatters", "version": "1.2.3" }
  ]
}
```

The document is limited to 64 KiB and 128 unique ecosystem/name pairs. Nonempty
requirements need version 1. Unknown fields, duplicates, malformed values and version
ranges are refused. The optional runtime marker retains its existing language meaning.
An absent or empty dependency list requests no host packages.

The selected backend must admit every requirement before binding and execution. A backend
with no package support refuses nonempty requests. Requirements remain bound to captured
program content; editing source files does not change them. Declarations do not select a
sandbox, registry, command, path or credential.

The reference host's Node bundle executors, native Node and Docker, accept bundled npm packages with matching name and exact
semantic version in `dist/node_modules/<name>/package.json`. Metadata is strict JSON with
a 64 KiB limit. The entrypoint must exist within the package, using supported CommonJS/JSON
file or index resolution. Exports maps, ESM and `gypfile: true` are refused; native modules
remain unsupported. These declarations check required root packages; they do not limit
imports from other modules already included in the same bounded capture.

No download, installation or registry resolution occurs. Libraries compiled into a Wasm
program remain part of that artifact; the reference Wasm backend supplies no host packages.
Other ecosystems and runtime provisioning remain open. SQLite dependency persistence and
migrations follow [dependency state](TYPESCRIPT_REALMS.md#dependency-state).
There is not yet a portable `realm.ts` declaration for bundled npm requirements. It is
deferred; a host must not fill this gap by reading an adjacent legacy manifest when `realm.ts`
is present. This does not change legacy package loading.
Unsupported storage requirements must be rejected before handler execution. No VFS syntax
is introduced here.

## Python handlers

This section is **Python call profile 1**: what a host meets to claim Python handler support.
It claims no implementation. TypeScript, Node bundle and Wasm handlers are unchanged. The
captured profile still refuses `channels`, `sources` and `consumers` when `runtime` is not
`"typescript"` ([realm metadata](TYPESCRIPT_REALMS.md#realm-metadata)), so a Python realm declares
none. A change that would break a handler written for profile 1 gets a new profile number, and a
host names the profiles it supports in its [host support statement](#host-support-statements).

Three words keep one meaning here. The **runtime** is the realm's guest language (`runtime:
"python"`). `host` selects a **placement**: `wasm`, `native` or `docker`. `docker` requires a
container. `native` uses the host's chosen Python sandbox. The **executor** is the host component
that runs handlers for a placement. The Python executor selected for that placement reports the
package compatibility pair `(target, runtimeId)`, and the **target** is the first half of that
pair.

### Writing a Python handler

```typescript
// realm.ts
import { defineRealm } from "@embabel/realm-types";

export default defineRealm({
  name: "greeter",
  version: "0.1.0",
  host: "wasm", // published realm-types and the reference host accept "wasm"; the reference host places this on Wasm but binds no Python executor yet
  runtime: "python",
  execution: "captured",
  handlers: {
    greet: {
      namespace: "hello",
      input: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
      output: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    },
  },
});
```

```python
# wasm/handlers.py
def greet(input, ctx):
    ctx.log("greeting")
    return {"text": "hello " + input["name"]}
```

A handler is a module-level synchronous `def` in the entry file, named exactly as the handler's
verb and callable as `verb(input, ctx)`. The verb must be an ASCII Python identifier that is not a
keyword. A call and its two possible replies look like this:

```text
hello.greet  input   {"name": "Ada"}
             reply   {"result": {"text": "hello Ada"}}
             or      {"error": "..."}
```

The host writes the envelope, never the author. The `error` text is the host's fixed refusal: it
says the call failed and carries nothing the handler raised or returned.

**Placement.** For `runtime: "python"`, this table replaces the README
[placement](README.md#placement) rows. Every other runtime keeps that table. The host never
changes `host`.

| `host` | Placement for `runtime: "python"` |
| --- | --- |
| `"native"` | The host's own Python sandbox, run by an executor the host selects and provisions. Never Wasm or Node |
| `"docker"` | The host's own Python sandbox in a container. A host with no container runtime refuses binding |
| `"wasm"` | Wasm, through the host's Python Wasm executor |
| absent | Wasm, when `entry` is omitted or is `wasm/handlers.py` |

**Placement policy.** An installed realm runs every handler on the one placement its `host`
names, or on Wasm when `host` is absent. The same source may be written to run on more than one
placement, but the host never chooses between placements or falls back from one to another, so
moving a realm is an edit to `host` that the owner reviews like any other change.

The entry is `wasm/handlers.py` unless the realm declares another `entry`. The folder name does
not choose the placement: the file runs on whichever placement `host` names. A realm with handlers
refuses handler binding, and still loads its declarative content, when:

- the entry file does not exist. The reason names the file. A data-only realm, with no handlers,
  needs no entry.
- `host` is absent and `entry` is any other path. The reason asks for `host`. A TypeScript realm
  is placed by its built artifacts, as the README table says, but a Python source file says
  nothing about its target, so the author must name one.
- `dist/handlers.wasm` exists. The host never runs it in place of Python source, and never ignores
  it, so the reason names the stale file and says to remove it.

A host reports every one of these that applies at once, so the author can fix them together.
A realm never names or supplies an image, interpreter, command, registry or executor.

### Host rules

**Binding.** The verb binds the exact module-level name in the entry file. A missing name, a
non-function, an `async def`, a generator, or a function that cannot be called with exactly two
positional arguments refuses binding, naming the handler and the reason. A host may run the entry
to check this, under the same deadline, limits and isolation as a call, so nothing it leaves is
visible to a dispatch.
A handler with `className` or `onType` is refused for Python: type methods are not yet specified.

**Call.** The host calls `verb(input, ctx)` once per dispatch, in module state created for that
dispatch alone. A host may pool workers, but nothing a call leaves in module globals, caches,
scratch files or the environment is visible to a later dispatch. Persistence the host brokers,
such as [dependency state](TYPESCRIPT_REALMS.md#dependency-state), keeps its own rules. `input` is
a JSON object, checked by the [handler schema profile](README.md#captured-handler-schema-profile)
first, and decoded as Python's standard `json` module decodes it. Decode input recursively into
JSON-compatible Python values. A number in `input` that would decode to an infinite or NaN
`float`, such as `1e400`, ends the call as the fixed refusal before the handler runs. Nonstandard
`NaN`, `Infinity` and `-Infinity` tokens are rejected.

The return value must be a JSON value: built only from `dict` with `str` keys, `list`, `str`,
`int`, finite `float`, `bool` and `None`. The host never converts a value to make it pass. It then
checks the declared `output` (default `{"type": "object"}`) as [handlers](TYPESCRIPT_REALMS.md#handlers)
does.

**Failure.** A raised exception, a return that is not a JSON value, or an output the schema
rejects becomes the fixed refusal. The caller sees no exception class, message, traceback or
payload. Under [Observability](#observability) the host logs only the length and a fingerprint of
the handler's diagnostic text by default.

**Cancellation.** Every call has a deadline. At the deadline, or on cancellation, the call stops
authorizing new brokered calls and ends as the fixed refusal. A later reply is discarded, not
validated, delivered or stored. Effects already made are not undone.

**Context.** `ctx` is the admitted [handler context](TYPESCRIPT_REALMS.md#the-handler-context),
with the same approvals, refusals and audit as TypeScript, and no ambient socket, environment,
credential or file authority. Profile 1 specifies one member, `ctx.log(message)`: synchronous,
one string, returns `None`, and means what the TypeScript `ctx.log` means. Python spellings of
the other members are not yet specified. Calling one ends the call as the fixed refusal.

**Imports.** A handler can import only the standard library, the modules its executor's
[support statement](#host-support-statements) lists and the realm's own captured modules. Under
the proposed [package lock](#pinned-python-packages-proposed), it can also import the closure the
matching record admits. On Wasm, the executor's own modules include no package loader and no
distribution in the runtime's inventory, so such a distribution is importable only through a
provided entry in that closure, and the realm's own files must pass the file-admission policy that
the executor's pair names.

**Sibling modules.** The host loads the entry as a top-level module, not as part of a package, and
the directory that holds the entry file is the one import root for the realm's own captured
modules. The portable form for a sibling import is an absolute import by module name: with
`wasm/handlers.py` beside `wasm/helpers.py`, the entry writes `from helpers import format_name`.
For a custom `entry` such as `src/app/main.py`, the root is `src/app/`, so `src/app/util.py` is
`import util` and `src/app/lib/__init__.py` is `import lib`. A relative import in the entry, such
as `from .helpers import format_name`, fails, because the entry has no parent package; modules
inside a package under the root may import each other relatively. Captured files outside the
root are not importable. A realm module or package whose top-level name the standard library or
the executor supplies refuses handler binding, naming the module, so no host decides which copy
wins. Under a package lock, a realm module whose top-level name a selected provided distribution
or a wheel supplies is an ownership conflict, as [pinned Python packages](#pinned-python-packages-proposed)
says.

**Capture identity.** Admission captures the realm files, entry included. An approved capture
keeps running those captured bytes after the checkout is edited, until it is revoked or
superseded. The host records the executor's provenance with each dispatch. Changing the executor
widens no grant.

**Unavailable executor.** An absent, disabled or stopped handler executor leaves the functions
unavailable whether or not a lock exists. With an available executor, no lock requests no
third-party packages, and a present [package lock](#pinned-python-packages-proposed) (proposed)
without the executor's `(target, runtimeId)` record leaves the functions unavailable. Independent
lock-wide failures still refuse the candidate. The realm still loads its declarative content, and
each attempted dispatch on an unavailable function gets the recorded refusal the [placement](README.md#placement) notes give for a disabled Wasm
host. A missing Wasm runtime never affects natively placed handlers, nor the reverse. A portable
reason code that tells this refusal apart from a handler failure is not yet specified: it changes
the refusal envelope every runtime shares, so it needs its own spec change.

See [pinned Python packages](#pinned-python-packages-proposed) for the package format.

### Pinned Python packages (proposed)

This is a proposed contract. The reference host does not implement this package-lock profile,
and nothing here names a supported package or target. Python packages are their own ecosystem, independent of
[`requires`](TYPESCRIPT_REALMS.md#realm-metadata) and of the brokered
[module dependencies](TYPESCRIPT_REALMS.md#dependencies). Declaring one never satisfies or widens
another, and `dependencies/manifest.json` is not read for them.

**Declaration and bytes.** A realm with Python packages carries `python/lock.json` and the wheel
files it names at `python/wheels/<sha256 hex>.whl`. Both are realm files, so
[capture identity](#host-rules) covers them. A host never fetches, builds or substitutes a
package, and runs no `pip`, build step, install hook or script a wheel carries. An absent lock
requests no packages. What a handler can import follows the **Imports** rule in
[Host rules](#host-rules).

**Runtime inventory.** Each Python Wasm runtime publishes an inventory for its `runtimeId`. It
lists each distribution the runtime provides, with its exact version, its requirements and the
top-level import names it supplies, and the
canonical name of each distribution, provided or not, whose results on that runtime are known to
differ from 64-bit CPython. A name on that second list covers every version. Changing the inventory
needs a new `runtimeId`.

```json
{
  "lockVersion": 1,
  "direct": ["markdown-it-py", "pyyaml"],
  "targets": [
    {
      "target": "example-native-x86_64",
      "runtimeId": "example-cpython-3.12",
      "packages": [
        {"name": "markdown-it-py", "version": "3.0.0", "filename": "markdown_it_py-3.0.0-py3-none-any.whl", "tags": ["py3-none-any"], "digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111"},
        {"name": "mdurl", "version": "0.1.2", "filename": "mdurl-0.1.2-py3-none-any.whl", "tags": ["py3-none-any"], "digest": "sha256:2222222222222222222222222222222222222222222222222222222222222222"},
        {"name": "pyyaml", "version": "6.0.2", "filename": "PyYAML-6.0.2-cp312-cp312-manylinux_2_17_x86_64.manylinux2014_x86_64.whl", "tags": ["cp312-cp312-manylinux2014_x86_64", "cp312-cp312-manylinux_2_17_x86_64"], "digest": "sha256:3333333333333333333333333333333333333333333333333333333333333333"}
      ]
    },
    {
      "target": "example-wasm",
      "runtimeId": "example-wasm-cpython-3.12",
      "packages": [
        {"name": "markdown-it-py", "version": "3.0.0", "filename": "markdown_it_py-3.0.0-py3-none-any.whl", "tags": ["py3-none-any"], "digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111"},
        {"name": "mdurl", "version": "0.1.2", "filename": "mdurl-0.1.2-py3-none-any.whl", "tags": ["py3-none-any"], "digest": "sha256:2222222222222222222222222222222222222222222222222222222222222222"},
        {"name": "pyyaml", "version": "6.0.2", "provided": true}
      ]
    }
  ]
}
```

The digests and identifiers are illustrative. Each entry in `targets` is a lock record, named by a
`(target, runtimeId)` pair that a host publishes in its
[support statement](#host-support-statements). `markdown-it-py` and `mdurl` are pure Python, so the
same wheels serve both records. `pyyaml` has a native extension: the record for the native host
carries a `manylinux` wheel, and the Wasm record, which accepts only pure wheels, uses the copy its
runtime provides. The example runtime provides `pyyaml` but not `markdown-it-py` or `mdurl`, so the Wasm record
carries wheels for those two. `direct` names the distributions the author pins, not import names. `mdurl` is
transitive. Each record lists the whole closure built for it. A realm that needs a distribution its
Wasm runtime names under **Wasm numerics**, such as a numeric library, sets `host: "native"` or `"docker"`
and locks a record for that executor.

**Lock shape.** `lockVersion` is the integer `1`. The top level has exactly `lockVersion`,
`direct` and `targets`. `direct` is an array of canonical lowercase distribution names, none
repeated. `targets` is an array of lock records. Each has exactly `target` and `runtimeId`, both
strings, and `packages`, an array, all present. A lock lists a `(target, runtimeId)` pair at most
once, and a record lists a `name` at most once. A package entry is either a wheel entry, with
exactly `name`, `version`, `filename`, `tags` and `digest`, or a provided entry, with exactly
`name`, `version` and `provided: true`. `name` is a canonical distribution name, `version` one
exact version, `filename` the original wheel filename (metadata, never a path), `tags` the
filename's expanded compatibility tags, sorted, and `digest` `sha256:` and the wheel's lowercase
hex sha256. Ranges, URLs, paths, extras, source distributions, unknown fields and repeated JSON
keys are refused. `lock.json` is at most 256 KiB, with at most 16 records and 1,024 package
entries across them.

**Wheels.** A wheel entry's file must be a valid wheel per the binary distribution format, whose
name after normalization, version and tags agree with its entry and its filename. Anything
ambiguous, such as more than one top-level `.dist-info` directory or a repeated metadata member, is
refused. A wheel must not contain `__pycache__` directories, `.pyc` files, or a member path that is
absolute or has a `..` segment or a backslash.

**Lock-wide checks.** These run on every lock record, whether or not it is the matching record:

1. The lock is within its size limits, has no repeated JSON key and has the lock shape above.
2. Every wheel entry's file is present, within the host's archive limits, hashes to its `digest`,
   and passes **Wheels**.

A provided entry has no file, so only its shape is checked here.

**Matching record.** The realm's `host` picks the executor, as the
[placement](#writing-a-python-handler) table says. A host runs at most one executor for each
`host` value at a time, and that executor reports exactly one `(target, runtimeId)` pair, fixed for
its identity. The matching record is the lock record with that pair. A host with more than one
executor still matches only the pair reported by the executor the realm's `host` names, and never
tries another. For the matching record, the host also checks:

- **Closure.** Every requirement in a wheel's metadata, or in the runtime's inventory for a
  provided entry, is evaluated with the marker environment the matched pair fixes, never the host's
  own. That environment selects no extra, so extra-gated requirements are ignored. An applicable
  requirement must resolve to an entry whose exact version satisfies it. Extras, direct references
  and markers on variables the pair does not fix are refused. Every `direct` name has an entry, and
  entries unreachable from `direct` are refused.
- **Compatibility.** Each wheel has at least one tag the pair supports, and its `Requires-Python`,
  when present, admits the runtime's Python version. A wheel built for one operating system and
  CPU, whose platform tag is not `any` (for example `manylinux_2_17_x86_64`), is admitted only on
  a `native` or `docker` placement. A provided entry is admitted only
  on Wasm, and only when the runtime's inventory pins that exact name and version. On Wasm, a
  wheel entry for a distribution the runtime's inventory provides, at any version, is refused: the
  record names that distribution with a provided entry instead, so a pinned wheel never replaces or
  shadows the runtime's copy.
- **Wasm numerics.** A Python Wasm runtime is a 32-bit target, so a result that depends on the
  platform word size can differ from 64-bit CPython. On Wasm, an entry for a distribution the
  runtime's inventory names as differing, wheel or provided, is refused. The reason names the
  distribution, says its results on this runtime can differ from 64-bit CPython, and says that a
  `native` or `docker` executor whose support statement reports 64-bit CPython does not have this
  word-size difference. The
  check covers named distributions only. It does not cover the standard library, where `sys.maxsize`
  and similar values are still 32-bit, nor a copy under another name or vendored inside another
  wheel.
- **Wasm files.** On Wasm, a wheel must be pure (`Root-Is-Purelib: true`, every tag with ABI `none`
  and platform `any`), and every member must pass the fixed, versioned file-admission policy that
  the pair names. Changing that policy needs a new `runtimeId`. The policy admits no extension
  module or shared library: no `.so`, `.wasm`, `.pyd`, `.dylib` or `.dll` file, and no other file
  the runtime can load as native code. A wheel with a `platlib` or `scripts` data subtree, or a
  member the policy cannot classify, is refused.
- **Staging.** The host stages the closure into immutable host-owned storage, keyed by the captured
  files, the matched pair, the executor identity and, on Wasm, the inventory's digest. Paths are
  compared in one install tree after `.data` mapping, path normalization and case folding. Each
  staged file comes from exactly one archive member, so two members that map to the same file are
  refused even when one wheel holds both, for example `pkg/table.json` beside
  `<distribution>.data/purelib/pkg/table.json`. Each concrete importable module or regular package
  has exactly one owner: a wheel in the matching record, or a runtime-provided distribution that
  the record selects with a provided entry, whose names the inventory lists. Wheels and selected
  provided distributions are checked in the same import namespace, so a wheel that supplies `yaml`
  beside a provided `pyyaml` is refused. A selected provided distribution is checked against the
  realm's own captured modules too: one whose import names include a top-level name that a realm
  module or package supplies is refused, so a realm that ships `wasm/yaml.py` beside a provided
  `pyyaml` is refused and `import yaml` never depends on the host's import order. Runtime
  distributions the record does not select are not importable and own nothing.
  Wheels share a directory only as a namespace package directory, in which no wheel supplies an
  `__init__.py`; every file under it has one owning wheel. A file and directory collision or a
  duplicate concrete module is refused. A wheel's `.dist-info` directory belongs to
  that wheel alone. A `data` or `headers` subtree is refused on every target. No wheel may supply a
  link, a `.pth` file, an editable install marker, a `sitecustomize` or `usercustomize` module, or a
  top-level name that the standard library, the executor or the realm's own captured modules supply.
  The entry is still loaded from the captured realm files, never from a staged path. Nothing runs at
  verification or staging.

**Outcomes.** A failed check names the reason and runs no package code.

| Case | Outcome |
| --- | --- |
| A lock-wide check fails: missing wheel, wrong digest, malformed or oversized lock, oversized wheel, ambiguous wheel | The candidate is refused as a whole, even on a host with no matching record |
| No lock | Nothing to check for packages, and the realm gets no third-party packages. File admission and the ordinary handler-binding checks still apply |
| A present lock has no record with the pair the realm's executor reports, or that executor is missing or disabled | Not refused. Declarative content loads and the Python functions are unavailable, as **Unavailable executor** in [host rules](#host-rules) says. The matching-record checks run once the executor reports a pair, so a refusal such as **Wasm numerics** can come then rather than at install |
| The matching record fails a check: incomplete closure, incompatible wheel, unpinned provided entry, a Wasm wheel for a runtime-provided distribution, a distribution named under **Wasm numerics**, refused Wasm member, staging or ownership conflict | A new candidate is refused as a whole. An approved capture that fails at re-admission is handled as **Re-admission** says |

A refused candidate never replaces a realm's approved capture, and nothing falls back to partial
packages.

**Re-admission.** The host keeps the pair it matched, the executor identity staging used and, on
Wasm, the inventory's digest. When any of them changes, or a matching runtime appears for a realm
admitted without one, the host re-runs these checks on the same captured files before it binds or
dispatches again. That needs no new owner approval, because it widens no grant. Until it passes, the
functions are unavailable. A check that fails here names its reason exactly as a fresh admission
would, and the approved capture and its declarative content stay loaded. An inventory that changes
under the same `runtimeId` breaks **Runtime inventory**, and still triggers re-admission.

**What admission proves.** A host proves that the lock is well formed and that the matching
record's closure is complete, compatible and staged without conflicts. **Wasm numerics** catches
only the distributions the inventory names. That a lock rebuilds to
the same bytes is author-tool evidence the host does not check, and that the packages import and
run is later proof, not claimed by admission. A conformance suite checks these rules with fixtures
and must run without network access.

## Realm bundles

A realm bundle is one zip that carries a realm and the module bytes its dependencies name.
It removes the need to clone a repository or fetch included modules. Installation still
evaluates `realm.ts`, checks sources and may compile guest handler code. No bundle step
generates declaration files from `realm.ts`. The descriptor format below remains a proposal
for portable interchange; current bundle support does not establish every host's conformance.

**What the zip holds.** The entries sit directly under the zip's root, with no wrapping folder:

| Entry | Holds |
| --- | --- |
| the realm's files | `realm.ts`, its definition imports and referenced resources; or the unchanged files of a legacy YAML realm, including `dist/` and `dependencies/manifest.json` |
| `modules/<sha256 hex>.wasm` | one file for each module digest the dependencies declare, its bytes hashing to its name |
| `bundle.json` | optional; the descriptor below |

A host reads a zip as it reads the same files in a directory, and leaves out the same names:
`.git/` and `.claude/` anywhere, and `node_modules/` and `target/` at the root. `dist/node_modules/`
is part of a realm and stays.

**What refuses the zip.** A zip holds regular files and directories only. An entry that is a
symbolic link or another special file, an absolute path, a path with a `..` or empty name, a name
that repeats, a file where another entry needs a directory, or a size past the host's capture
ceilings refuses the zip as a whole: the realm loads nothing from it, and the host names the
reason.

**The descriptor.** `bundle.json` is one JSON object with exactly these fields:

```json
{"bundleFormat":1,"name":"places","version":"0.2.0","sourceCommit":"0123456789abcdef0123456789abcdef01234567","contentDigest":"sha256:<64 hex>"}
```

- `bundleFormat` is the number 1. `name` is the realm's kebab-case name and `version` a semantic
  version. `sourceCommit` is the 40 lowercase hex digit commit the files were taken from; forty
  zeros means they were taken from a working tree.
- `contentDigest` is `sha256:` and the sha256 of the text made of one line `<sha256 hex>  <path>`
  for each regular file the host captures from the bundle, except the `bundle.json` at the root,
  sorted by the path's UTF-8 bytes, each line ending in a newline. It covers what the files hold
  and where they sit, never the zip's compression, timestamps or entry order.
- A descriptor that is not that object, or whose `contentDigest` differs from the files, refuses
  the realm as a whole. A `name` or `version` that differs from the realm's own metadata is
  reported, and the metadata wins. A bundle with no `bundle.json` is not checked.

**Module files.** A bundled module is available only when a dependency declares its digest
and its bytes hash to the file's name. A file no dependency names is reported and ignored. A
file whose bytes do not match is reported and ignored; calls that need the missing module are
refused under the existing dependency admission rules. Carrying a module admits nothing: the
operator's allowlist decides which modules a realm may use, as
[dependencies](TYPESCRIPT_REALMS.md#dependencies) states, and a bundled module the allowlist lacks
is refused as any other.

**Writing one.** A bundle writer should give the same zip for the same input: entries sorted by
path bytes, one fixed timestamp, no comment or extra fields. Two writers can still compress
differently, so `contentDigest` is the identity a host and an author compare.

**Module sources.** A TypeScript realm declares each source only in its dependency's `from`
field. See [dependency sources](TYPESCRIPT_REALMS.md#dependency-sources). There is no module
lock file, no `pending` source and no separate source list for a bundle writer or fetch tool.
Those tools read the same `realm.ts` declaration. Source acquisition and dependency admission
are independent: acquiring verified bytes never authorizes execution.

A local source may use a human-readable filename. A bundle can carry that file at its declared
path and also offer verified bytes at `modules/<sha256>.wasm`; a writer must preserve every
path referenced by `from.local`. Digest-addressed transport copies do not become declarations.
Renaming or dropping a referenced source file changes the captured realm identity and cannot
be hidden as a packaging-only operation. A bundle descriptor is transport integrity metadata,
not another place to declare or edit realm capabilities or dependency sources.

The source contract leaves room for new `from` tags, a later `variants` list and registries
that resolve a module name plus exact version. Every such extension must preserve digest
verification and independent operator admission. A registry or host may require license and
provenance metadata as policy, even though the portable declaration makes them optional.

## Host support statements

Hosts must state which profile and capabilities they support. A host that supports
[Python handlers](#python-handlers) also names the Python call profile; the `(target, runtimeId)`
pairs it reports and, for each pair, the marker variables it fixes with their values, its supported
tags and its Python version; the modules each executor makes importable; each Wasm runtime's
inventory and file-admission policy; and its wheel archive limits: entries per archive and per-file
and total uncompressed bytes. Generated types describe an operation's contract; they do not grant
permission or prove receiver availability.

The reference host's own statement is in the non-normative
[appendix](#appendix-reference-host-status-non-normative).

## Unattended operation

A Realm's approved capabilities do not require a client to stay attached. Once the owner's
World is loaded, the host runs the capabilities its profile supports, under their own grants,
with no client attached and no owner session open:

- scheduled handlers, on their declared cron, and scheduled API-to-channel pollers;
- channel transports: a socket stays connected and reconnects, a polled endpoint keeps
  polling, an inbound webhook keeps being served, and each frame is dispatched;
- [journal replay](#replay) to every approved consumer, including triggers, and the retries an
  at-least-once delivery owes, resuming after a restart once the World loads;
- watches, on their schedule;
- the assistant call a granted consumer makes from a dispatch.

A handler is told nothing about whether a client is attached and cannot ask. What waits for
someone is only what needs a person: a browser app runs in a page the owner opens, a lens is
produced when the owner opens it, and a write proposal or an approval sits until the owner
decides. With no network, a channel or API call refuses as its transport rules say, and
approved work that does not need the network can still run. This does not add private
database support to a profile that does not offer it.

Every owner approval in this contract is an owner action, listed step by step in
[owner approval](TYPESCRIPT_REALMS.md#owner-approval-step-by-step) with the reference host's
routes. Nothing grants from inside a Realm, over a channel or from a configuration file. A host
with no console therefore needs an owner path of its own to those approvals. Each governed
capability stays unavailable until its own approval is granted. The shape of that path is the
host's; this contract says only that it exists and that it grants exactly what each step grants.

## Captured GraphQL operation profile

A captured Realm may declare `graphql/operations.yml` (version 1), naming one fixed HTTPS
endpoint and a fixed set of persisted query documents the Realm ships. There is no live
query text, fragment, operation name or endpoint override on the call path: every document,
its variable schema and the destination all come from the manifest, never from the caller:

```yaml
version: 1
name: catalog
endpoint: https://api.example.com/graphql
auth: bearer
credential: catalog-token
operations:
  - name: productById
    document: "query($id: ID!) { product(id: $id) { name price } }"
    variables:
      - {name: id, type: string, required: true, max-length: 64}
```

The endpoint is a single fixed HTTPS origin pinned in the manifest: host present, no user
info, port 443 or the default, no query string, fragment, percent-encoded path segment or
`.`/`..` traversal segment, and no `{`/`}` placeholder that could turn it into a template;
reaching it follows the same no-redirect rule an ordinary captured API destination already
follows. Authentication is a bearer token or an API key in a named `header`, plus up to 16
fixed `X-` headers. The source names a credential the Realm declares with `credential:`, and a
query sends the secret the owner bound to that credential and is refused while nothing is
bound. The legacy `token-env:` spelling, which names an owner wallet entry the way an ordinary
captured API operation's `token-env` does, is deprecated; a source may carry it alone or beside a
`credential:` naming the same secret. At most 32 operations are declared per Realm, each with at
most 32 variables; a variable is one of four scalar types (string, integer, number or boolean),
with an optional required flag, a length range for string-shaped values (default 0 to 2048,
capped at 2048), and an optional enumeration of up to 128 allowed values.

A guest calls an operation as `ctx.gateway.<name>.<operation>({variables})`. An operation whose
call name (`<name>.<operation>`, `<name>_<operation>`, or the two camel-cased and joined with
`_`) collides with a captured API operation's, or is a host call's own name such as
`channel_publish`, refuses every operation in the Realm.

The manifest is read from the single fixed path `graphql/operations.yml`; no other file
name is recognized, and the file itself is capped at 64 KiB. Each persisted document is
checked once, at load time, against its own declared variables: it must be exactly one
`query` operation (never a `mutation`, `subscription`, or `__schema`/`__type`
introspection), with no fragments, no second top-level operation and no variable default
value, and its variable signature (name, GraphQL scalar type and required-ness) must match
the declared list exactly, with nothing extra and nothing missing. This check only
recognizes scalar-typed variables (`$name: Type`); a variable declared with a list type (for
example `$xs: [String!]`) does not parse as one of the four scalars, so the document is
refused at load time; a document is never left to run with an unmatched variable silently
dropped from validation. A call then supplies only a `variables` object; a declared optional
variable may be omitted or null. The host validates each supplied value's type, length and
enumeration against the declaration (each value capped at 8 KiB on its own, an integer
bounded to a signed 64-bit value and a number required to be finite), fills in the fixed
document text untouched, and refuses if the assembled request body would exceed 64 KiB. The
document text itself never varies per call and is never built from a guest-supplied
fragment.

The host accepts up to 16 fixed `X-` headers, each bounded to printable ASCII, and a bearer
`Authorization` header. The host refuses: an endpoint outside the fixed HTTPS shape above;
more than 16 fixed headers, or a fixed header outside that shape; an API-key header whose
name collides with a fixed header or with a small set of reserved authentication header
names; more than 32 operations per
Realm or 32 variables per operation; duplicate operation or variable names; a document over
16 KiB, not valid UTF-8, or carrying disallowed control characters; a document containing a
mutation, subscription, introspection field, fragment or variable default, or more than one
top-level operation; a document whose variable signature does not exactly match its
declaration; and a call that supplies anything besides `variables`, an unknown variable
name, a missing required non-optional variable, a value of the wrong scalar type, or a
value outside its declared length or enumeration bound.

The response is parsed as JSON. It is refused unless the parsed value is a JSON object
carrying a `data` member, and refused if that object carries an `errors` member. An
object with neither is refused rather than treated as an empty success. On success, only
the response's `data` member is returned, unwrapped; the rest of the response is
discarded. Typing that returned data beyond this, pagination and an MCP transport remain a
separate contract.

## Captured graph-query profile



`ctx.gateway.cypher.query({cypher, params})` reads owned graph data and returns
`{rows, warnings, coverage}`. Pass values through `params`, as a JSON object or a JSON string.
The owner must approve `cypher_query` separately from the handler. List resources at
`GET /api/v1/realms/{realmName}/resource-approvals`; grant or revoke with
`POST /api/v1/realms/{realmName}/resource-approvals/cypher_query/{grant|revoke}` and
`{installationId, expectedRevision}`. Each change advances the installation revision.

Give every newly bound node a label and a name, and end the statement with a literal
`LIMIT` between 1 and 512. Every matched node must carry consistent ownership for the
caller. Shared-label exemptions, explicit sharing, anonymous or unlabelled nodes, named
paths, variable-length paths, collection construction, procedures and model-backed
functions are outside this profile. `params` cannot set `userId`, `worldId`,
`workspaceId` or any name starting with `__`; those stay host-derived. Supported
functions are a fixed set: `count`, `sum`, `avg`, `min`, `max`, `coalesce`, `size`,
`tolower`, `toupper`, `trim`, `tostring`, `tointeger`, `tofloat`, `toboolean`, `abs`,
`ceil`, `floor`, `round`, `date` and `datetime`; a call to any other function refuses.
Named host views, global source mirrors and diagnostic probes are not expanded or
invoked. Captured collections use the retained snapshot profile below.

Queries use the existing scoped Cypher executor and virtual join engine. Only
captured producers from the same installation can run. Their callbacks retain the
querying handler's admission and each API operation still needs its own approval.
Legacy SQL, model-backed producers and implicit identity enrichment are excluded.
Producer records have no shared query cache, and materialization is rolled back.

Requests are capped at 128 KiB, with 16 KiB statements and 128 parameters. The `rows`
array, at most 512 entries, is checked against a 1 MiB bound, and the host's outer 4 MiB
gateway response limit still applies. `warnings` carries the engine's warnings. `coverage` is
present and empty in this profile. A host that supports this profile limits a
query transaction to 15 seconds and buffers at most 4,096 rows or 4 MiB per statement.
These buffering limits apply after driver decoding; database memory limits remain deployment
configuration. Engines without bounded query execution refuse captured queries.

```typescript
const result = await ctx.gateway.cypher.query({
  cypher: "MATCH (b:Bill) WHERE b.status = $status RETURN b LIMIT 100",
  params: { status: "unpaid" },
});
```

A Node bundle handler using the legacy `(ctx, args)` form makes the same call as
`gateway.cypher.query`. A refusal rejects with one
fixed message, so the handler cannot learn which rule it broke. The rows come back as the
query projected them; return scalar properties (`b.id AS id`) when the handler needs plain
values.

A statement may cross into the Realm's own [captured producers](#captured-producer-paging-profile).
Each producer's join makes its target label reachable, and the host calls the producer's
handler as a nested call of the querying handler, so the producer runs only while that
handler's own grants hold. The ordinary Virtual Cypher rules apply: a producer's target label
must be reached along its declared join from a bound anchor, and a naked
`MATCH (i:Incident)` is refused. An anchor is bound by a pin or a predicate on a stored node
the owner holds. A producer's target may anchor another producer's join, so producers chain:

```typescript
// Service is stored; Incident and Postmortem come from two captured producers.
const result = await ctx.gateway.cypher.query({
  cypher: `MATCH (s:Service)-[:HAS_INCIDENT]->(i:Incident)-[:HAS_POSTMORTEM]->(p:Postmortem)
           WHERE s.team = $team AND i.impact IN ['critical', 'major']
           RETURN s.name AS service, i.incidentId AS incident, p.summary AS summary
           LIMIT 50`,
  params: { team: "payments" },
});
```

Fetched records are materialized for the statement and rolled back afterwards; nothing a
producer returns is kept in the graph.

### View references

A captured Realm may declare `queries/references.yml` (version 1), mapping a captured
alias to one of the owner's named views:

```yaml
version: 1
views:
  - {alias: recent, view: RecentPeople}
```

The file is capped at 8 KiB. At most 32 entries are allowed, each an `{alias, view}` pair;
`alias` uses `[a-z][a-z0-9_]{0,63}` and `view` uses `[A-Za-z][A-Za-z0-9_]{0,63}`, naming one
of the owner's own declared views. Aliases and view names are each unique within the file;
unknown fields refuse, and an absent file means no references. Each declared alias becomes
its own owner-approved resource, listed and granted or revoked the same way as the
graph-query resource itself, with a description naming the view it exposes.

A captured Cypher statement may name an approved alias as a node label. The host inlines
that alias's view body in its place, once, then validates the whole expanded statement
under the same bounds an ordinary query already meets: size, a terminal `LIMIT`,
parameters, and the function and procedure restrictions above.

The host refuses: a view body that itself references another view or alias, so nesting is
excluded; a materialized view; a view that takes parameters, since the guest cannot supply
them; a view whose current body cannot be inlined for reasons beyond those named exclusions;
and any alias without its own current grant, so a revoked alias refuses the next query. An
approval does not guarantee the aliased view stays expandable; a view an owner later edits
into an unsupported shape refuses at the next query even though the alias grant itself is
unchanged. Naming the owner's view by its real name, rather than the alias, never returns
the alias's data. Identity bridges, resolve chains, node-view composition and lens
combinations remain unsupported.

## Captured goal profile

A captured Realm may declare planner goals under `goals/` as version-1 data:

```yaml
version: 1
goal: summarize-notes
handler: notes.summarize
input: NoteRequest
output: NoteSummary
description: Summarize the owner's notes
```

`goal` uses `[a-z][a-z0-9-]{0,63}`. `handler` names a captured `namespace.function` of the
same installation. `input` and `output` are simple type names resolved against the whole
World's declared types, not only ones the declaring Realm itself supplies; the handler
locality check above is the binding restriction, and type names carry no equivalent
per-Realm restriction of their own. `input` may also be `UserInput`, the host's request
type, delivered to the handler as `{"content": text}`. `description` is optional, at most
512 characters. Names with package or path separators, any other field, and legacy owner
goal shapes are refused. A Realm's goal declarations count against the same limits as
commands: 32 flat YAML files, 8 KiB per file, 64 KiB combined.

The host deploys each current goal as one handler-backed planner action plus one exported
goal named `<goal>_goal`, callable from chat as a goal tool. The action passes the input's
fields to the handler as one JSON object and binds the handler's object result as the
output type; the handler's input and output schemas apply. Every selection and run retains
the owner, World, installation revision, capture digest and handler approval, rechecked
before dispatch, on host callbacks and before the result is released. Binding the output
also walks the output type's own ancestry, each parent once; a handler that otherwise
succeeds still leaves the output unbound if that walk exceeds 64 distinct labels. A refused
or failed run, or an output that fails to bind this way, is reported to the conversation
and leaves the output unbound; the process is not aborted. Goals that name undeclared types, reuse an owner action or goal name, or duplicate
another Realm's goal are excluded with a loading problem. The owner may switch a goal off by
name. Owner-authored planner steps keep their own trust boundary and are the way a chat
request becomes a Realm input type; Realm `actions/` are not loaded, and a captured Realm that
ships them gets one loading problem saying so.

## Captured trigger profile

A captured Realm may declare trigger bindings under `triggers/` as version-1 data. A
trigger binds one declared channel source to one declared consumer with an explicit
delivery mode and a bounded selection of the event fields the consumer receives:

```yaml
version: 1
trigger: on-change
source: changes
consumer: apply-change
mode: observe
input: [eventId, payload]
description: React to a changed note
```

`trigger` uses `[a-z][a-z0-9-]{0,63}`. `source` and `consumer` name declarations in the
Realm's own `data-pipes.yml`; a trigger is exposed only when both exist there, for the same
installation the trigger was captured with. `mode` is exactly `observe` or `apply`. `input`,
when present, is a subset of the seven fields a consumer receives (`offset`, `eventId`,
`streamId`, `type`, `occurredAt`, `gap`, `payload`), with no duplicates; an absent `input`
carries all seven. `description` is optional, at most 512 characters. A Realm's trigger
declarations count against the same limits as its other flat manifests: 32 files, 8 KiB per
file, 64 KiB combined.

Unknown fields, an unrecognized `mode`, a duplicate `input` entry, a field outside the
seven, an uppercase or path-shaped `trigger` name, and any legacy handler-style field all
refuse without reflecting the offending value. A trigger naming a source or consumer the
Realm has not declared, a foreign owner or World, and a stale capture digest all refuse the
same way.

Loading trigger bindings now feeds real delivery. A bound trigger narrows what its consumer
receives to exactly the fields `input` names (all seven when absent); the handler never sees
more of the record than that selection carries. A consumer with no matching trigger is
unaffected: a trigger only narrows what the untriggered wiring would already deliver, never
widens it.

That guarantee assumes the installation's trigger manifest resolves cleanly. Today, a
manifest with even one trigger naming a source, consumer or handler that does not exist fails
to resolve at all, and delivery stops for every consumer of that installation, not just the
consumer the bad trigger names, and regardless of whether the affected consumer is bound to a
Realm-declared source or a host-provided one such as Discord, Slack or Telegram, until the
manifest is corrected. A source with no declared name of its own, like those host-provided
channels, matches a trigger by consumer name alone; if more than one declared trigger matches
the same consumer this way, that is itself refused as ambiguous, even when the triggers'
own names differ.

In `observe` mode the handler receives its narrowed record and runs with every host call that
would publish an event (`gateway.channel.publish`, `gateway.channel.publishBatch`), propose
a write (`write_propose`), wake an agent (`agent_wake`), or invoke any approved write-effect API
operation refused for the whole invocation; an otherwise-approved API write is refused the same
as an unapproved one. Reads stay available except for [author-declared POST searches](TYPESCRIPT_REALMS.md#post-searches-under-a-read-grant-proposed):
`observe` refuses `postReadOperationIds` before network access, even if the owner approved the read.
That refusal is fixed on the
retained target at bind time, so it reaches everything the handler goes on to start as well
(a query that fetches a producer, or a sibling handler reached through the host), not just the
handler's own frame. The handler's own returned result is discarded by the delivery path
today rather than recorded. `apply` mode has no destination policy yet, so the host refuses
it at bind time, before any event ever reaches the handler.

None of this changes the durability contract every consumer already has: delivery stays at
least once, so a duplicate or replayed event is not filtered out here, and a binding revoked
before its record is delivered is refused and left for retry rather than silently dropped.
The offer stays durable, but none of this promises the handler's own effects ran exactly once.

Pending: diagnostics that name which dependency a trigger was refused for (missing source,
consumer or handler wiring, versus a stale capture digest) are not yet specified beyond that
shared refusal. Any reply path a trigger might carry also remains a separate later contract.

## Captured write proposal profile

A captured handler may build a typed, bounded write proposal describing an intended graph
write before any confirmation. A proposal is one of two kinds: a `method-write-back`, which
names a method to call, or a `decoration`, which sets fields directly:

```json
{"version":1,"kind":"method-write-back","target":{"label":"Note","key":"n1"},
 "method":"archive","fields":{"archived":true},"expectedRevision":3,
 "effect":"private-storage"}
```

`target.label` names a label the operator has opened to proposals (see the owner decision
below). Declaring the type in the Realm is neither needed nor enough: a label outside the
operator's list is refused however the Realm declares it. `target.key` is text, at most 2048 bytes. `method` is required for a `method-write-back` proposal and refused for a
`decoration`. `fields` is a nonempty map; the 64-entry limit and the 4-level nesting bound
apply to every nested object or array in the tree, not only the top level, so a guest
cannot dodge the entry cap by nesting extra keys one level down. A key reserved for host
identity or bookkeeping (`userId`, `worldId`, `workspaceId`, `visibleTo`, `owner`,
`ownerId`, `labels`, or any key beginning with an underscore) refuses the whole proposal
wherever in the tree it appears. An integer outside the signed 64-bit range, or a
non-finite decimal, also refuses. `expectedRevision`, when present, is a non-negative whole
number. `effect` is exactly `private-storage` or `external`, naming where the write is
understood to land.

The host refuses: the whole document over 65,536 bytes or carrying duplicate keys; an
unknown top-level field; a malformed target; `fields` absent, empty, over the entry or
depth limit, or holding a reserved key; a negative or fractional `expectedRevision`; and an
`effect` outside the two named values. No refusal reflects the value that triggered it.

A Wasm handler submits a proposal with `ctx.writePropose(proposal)`, which is the
`write_propose` host call under a fixed name. It resolves to `{proposalId}` once the proposal
is filed, and a refusal rejects with one fixed message that names nothing. The handler never
learns how, or whether, the owner decides:

```typescript
export async function archiveNote(input, ctx) {
  const { proposalId } = await ctx.writePropose({
    version: 1,
    kind: "method-write-back",
    target: { label: "Note", key: input.noteId },
    method: "archive",
    fields: { archived: true },
    effect: "private-storage",
  });
  return { proposalId };
}
```

Before filing, the host checks that the owner has approved write proposals for this
installation and that the target is exactly one private record the calling handler's own
owner already holds under that label and key. A proposal for a record the owner does not
have, or one that someone else can see, is refused. Each installation holds at most 32
pending proposals at once; a submission beyond that cap is refused. Pending proposals live
in host memory, so a restart discards them. Revoking or upgrading the installation makes its
pending proposals unusable; they are cleared the next time that installation submits or the
owner lists them. Submitting needs its own approval, distinct from `cypher_query`: the owner
grants it through the same admission preview, adopt and upgrade flow as other resources, and
it is listed separately from graph-query approval, so approving a Realm's reads never also
approves its write proposals. A trigger in `observe` mode refuses `write_propose` for the
whole invocation.

### The owner decision

Nothing is written until the owner accepts. The owner lists a Realm's pending proposals and
decides each one:

```http
GET /api/v1/realms/{realmName}/proposals
POST /api/v1/realms/{realmName}/proposals/{proposalId}/decision
Content-Type: application/json

{"decision":"accept"}
```

The list is a JSON array of `{proposalId, kind, target, method, fields, effect,
expectedRevision}`. The decision body is exactly `{"decision":"accept"}` or
`{"decision":"reject"}`, at most 256 bytes, with no query string. A decision takes the
proposal out of the list whatever its outcome, so each proposal is decided once. The answer
is `{"outcome": ...}`:

| Outcome | Status | Meaning |
| --- | --- | --- |
| `APPLIED` | 200 | The write committed. |
| `REJECTED` | 200 | The owner said no. Nothing was written. |
| `REFUSED` | 400 | The proposal fails its checks at decision time: the installation was revoked or moved to a new revision, the approval was withdrawn, or the operator's policy does not allow this write. |
| `CONFLICT` | 409 | The proposal is not pending (already decided or unknown), or `expectedRevision` does not match the record's current revision. |
| `UNKNOWN` | 503 | The host cannot say whether the write landed. Read the record before proposing again. |

The operator decides what an accepted proposal may do, and a Realm cannot add to it. For
each label the operator opens, it names the property that identifies a record, optionally a
revision property, the properties a `decoration` may set, and the methods a
`method-write-back` may call. A method maps each of its argument names to the property the
value lands on, and a proposal must supply exactly those arguments. On accept the host also
requires:

- `effect: "private-storage"`. An `external` proposal is filed and shown, and accepting it is
  refused.
- flat `fields`: each value a string of at most 8 KiB, a number, a boolean or null. Nested
  objects and arrays pass submission and are refused on accept.
- an `expectedRevision` only where the operator named a revision property. When it did, the
  proposal's revision must equal the record's, and an applied write moves the record's
  revision on by one.
- the record is still exactly one private record of the owner's, checked again under a lock
  inside the write.

Authority is checked before the write, inside it and just before it commits. A revoke that
lands mid-write rolls the whole write back. An applied write leaves a private receipt
recording the proposal, the installation and the kind of write, and changes nothing else.

## Agent wake profile

A captured handler may ask the host to run one function routine of one of its own realm's
agents now. It calls `ctx.call("agent_wake", { agent, routine, reason })`, which is the
`agent_wake` host call under a fixed name. A realm may not declare an API operation whose call
name is `agent_wake`; such a realm fails to load. A host that answers `agent_wake` names the
capability `agent-wake` in its [support statement](#host-support-statements) and lists
`"agent-wake/1"` in `ctx.host.capabilities`. A realm checks for it before calling, as
[agent sessions](AGENT_SESSIONS.md#2-is-the-host-ready) describes, and never calls the name to see
what happens. The request carries the agent, the routine and
a reason, and nothing else:

```json
{"agent":"planner","routine":"check-requests","reason":"A new request was filed"}
```

`agent` names an agent the calling realm declares in its `realm.ts` `agents` field. Another realm's
or another installation's agent, or an agent of the world itself, reads as not declared. `routine`
names a routine with `spec.kind: function` and a `schedule` in that agent's signed version. An
inline TypeScript routine, a routine with a signal `match` and no `schedule`, a routine that exists
only in an unsigned change, and any routine of an agent that was never signed all read as not
declared. `reason` is text of 1 to 200 characters, passed unchanged to the run. A missing, empty or
extra field, or a longer reason, is a request the host cannot read, and it is refused with no code.

The answer names the run:

```json
{"run":"run_0f8d6c1e-3a7b-4f2e-9c55-2d1e8b7a4c90","state":"queued","observing":false}
```

`run` is the run's id. `state` is `queued` when the host admitted a new run, which starts after the
calling invocation ends, whether it returned or failed. A host restart does not drop an admitted
wake. It is `already_running` when a run of that agent routine is already queued or open; `run` is
then that run's id, and nothing new is queued. `observing` reports the stage of the agent and
routine at the time of the call: it is true when the agent or the routine is on duty observing, so
the run gets a read-only gateway. A run reads its stage when it starts, so that stage may differ
from what `observing` said.

The run is made as the agent, under the same rules as a scheduled run of the routine, as
[routines that call a Realm Function](README.md#routines-that-call-a-realm-function-and-dispatch-scoped-replies)
describes. Its input is `{trigger: "wake", wokenAt, reason}`. The run record names the trigger
`wake` and the installation that asked for it. Before any guest code runs, the host checks
every gate again (the signature and the function's revision, a bound signed agent, a sponsor, the
stage, the halt and the budget) against the signed version in force when the run starts. A run
that fails any of them, or whose routine that version no longer has, is recorded under the same
run id and runs nothing, and the caller is not told. No model prompt is assembled for the run.

A wake is not an [agent session](AGENT_SESSIONS.md). It opens no transcript, workspace or
subject, and the realm hears nothing about the run beyond the call's own answer. The wake is a
host effect that stays when the calling invocation fails, so a woken routine reads what the realm
has committed when it runs and never assumes the caller's changes were saved. A realm that wants
an agent to work on one of its items, and to hear how that went, asks through agent sessions,
whose intents take effect only once committed.

The host stamps every invocation with who caused it, its caller kind: `realm` for a handler the
host dispatches as the realm itself, such as a schedule, a watch on its schedule or the
[event handler](AGENT_SESSIONS.md#8-lifecycle-delivery-and-the-turn-receipt) of agent sessions,
`page` for realm code in the owner's page, `person` for a handler call the owner confirmed or a
request the owner makes with a session or the owner's password, a watch check the owner starts on
demand included, `agent` for a tool call from an agent, a request made with an agent's own key or
an agent's own run, and `other` for every other starting point: a key or token the owner issued,
an automation, a channel callback, which a message from outside the host starts, and every
consumer, whatever source it reads, since what reaches a source does not say who sent it.
A nested call, such as a sibling handler call or a producer a graph query reaches, keeps the caller kind of the invocation that started it.

A host that tells a handler its caller kind answers `ctx.call("invocation_caller")` with
`{ kind }`, adding the agent's `name` and signed `version` for kind `agent`. It names the
capability `invocation-caller` in its [support statement](#host-support-statements) and lists
`"invocation-caller/1"` in `ctx.host.capabilities`. On every host, a realm may not declare an API
operation whose call name is `invocation_caller`, on the same terms as `agent_wake`.

Only an invocation of kind `realm` may wake an agent. An invocation of any other kind is refused
with `AGENT_WAKE_CALLER`, an on-demand watch check, a channel callback, a consumer and an agent's
own run (a woken run included) among them, so a run cannot wake an agent directly. A woken run can
still change what a watch sees and so lead to another wake; that is bounded only by the hourly limit and the agent's
budget. A trigger in `observe` mode refuses `agent_wake` for the whole
invocation, nested calls included, as it refuses `write_propose`, and this refusal carries no code.

`agent_wake` needs no approval of its own. The owner's adoption of the agent and the sponsor's
signature on it are the consent.

Each agent routine has at most one queued or open run at a time. A scheduled occurrence that falls
due while a run of that routine is queued or open is skipped and recorded as skipped; it does not
queue. An agent takes at most 30 wakes in any 60 minutes, and every wake the host answers counts
toward that, `already_running` included. A wake that arrives after the earlier run has closed is
a new run, so a routine a watch wakes should tolerate running again for something it already
handled.

An admission refusal is thrown as an error whose `code` is one of the six below; the code is never
part of the message. A call made after the invocation minted an
[agent sessions](AGENT_SESSIONS.md#5-the-commit-boundary) ticket is refused with that contract's
`TICKET_HELD`, before any other check. After that, a request the host cannot read and an
observe-mode refusal come next; both carry no code and come before every code below.
When more than one applies, the first in table order wins. A refused call queues
nothing. A wake that passes every check answers `already_running` when a run of that routine is
already queued or open.

| Code | When |
| --- | --- |
| `AGENT_WAKE_CALLER` | The invocation's caller kind is not `realm`. |
| `AGENT_WAKE_NOT_DECLARED` | The calling realm does not declare the agent, or the agent's signed version has no function routine of that name. |
| `AGENT_WAKE_STOOD_DOWN` | The agent or the routine is off duty, or the agent has no sponsor. |
| `AGENT_WAKE_HALTED` | The world is halted. |
| `AGENT_WAKE_BUDGET` | The agent's budget is spent. |
| `AGENT_WAKE_LIMIT` | The agent has already taken 30 wakes in the last 60 minutes. |

## Captured producer paging profile

A captured producer may declare a paging profile alongside its key argument:

```yaml
page:
  argument: cursor
  maxPages: 4
```

`argument` matches `[a-z][A-Za-z0-9]{0,63}` (so `nextCursor` is accepted and `next_cursor` is
refused) and must differ from the producer's own key argument. `maxPages` is a whole number
from 1 to 16. If the handler's own input schema closes its properties (an explicit
`additionalProperties: false`) without listing the page argument among them, the whole
declaration is refused at bind time rather than left to fail opaquely on the second page. On
the first call the host omits the page argument; on each later call it passes the cursor the
handler returned. The handler answers with an object holding exactly `rows` and `next`: a
next cursor, or a null `next` to stop; the host repeats the call until the handler stops or
the declared page cap is reached, and the rows gathered across the whole fetch stay within
the same cap an unpaged fetch already enforces, checked cumulatively page over page. A
producer with no `page` declaration behaves exactly as it did before this profile existed.

The host refuses: a page argument equal to the key argument; a `maxPages` outside 1 to 16; a
result that is not an object holding exactly `rows` and `next`; a next cursor that is not
text or null, is empty, or carries a control character or invalid Unicode; a next cursor over
2048 bytes; a next cursor repeating one already seen in the same fetch; a non-null next cursor
on the final permitted page; more pages than declared; and a cumulative row count or byte total
over the cap, never a silently truncated result.
Authority is rechecked before every page and after the last; a revocation partway through
refuses the whole fetch, never a partial one.

A refused producer fetch carries one reason code. The query error reads
`Captured producer refused (<CODE>)` and never includes the handler's own words.

| Code | Meaning |
|---|---|
| `NOT_CURRENT` | The owner's grants or the producer's binding are gone. |
| `WRONG_OWNER` | Someone other than the owner, or another World, asked. |
| `CANCELLED` | The query was cancelled before the fetch finished. |
| `KEY_BOUND` | Too many keys, or a key too long or not encodable. |
| `HANDLER_FAILED` | The handler threw, or the call to it was refused. |
| `RESULT_NOT_JSON` | The handler's answer was not JSON. |
| `RESULT_NOT_OBJECT` | The handler's answer was not a list of objects. |
| `ROW_BOUND` | More rows than one fetch may carry. |
| `RESERVED_FIELD` | A row used a field name the host keeps for itself. |
| `PAGE_SHAPE` | A page was not `{rows, next}`, or its cursor was not usable text. |
| `PAGE_BOUND` | More pages than declared, or a next cursor on the last permitted page. |
| `CURSOR_REPEAT` | A next cursor repeated one already seen in the same fetch. |
| `ARGUMENT_BYTES` | The encoded arguments were over the limit. |
| `RESULT_BYTES` | The answer, or all pages together, were over the byte limit. |

## Captured producer pushdown profile

A captured producer may name query filters its handler applies itself:

```yaml
pushdown:
  - property: verdict
    argument: verdict
```

When a query pins `property` on the producer's target label with `=` or `IN`, the handler
receives `argument` as a list of the string values the query allows, next to the key
argument. `m.verdict = 'blunder'` arrives as `"verdict": ["blunder"]`, and
`m.verdict IN ['mistake', 'blunder']` as `"verdict": ["mistake", "blunder"]`. Two filters on
the same property pass only the values both allow, which can be an empty list. A property the
query does not filter on, or filters another way (`>`, `CONTAINS`, a function over the value),
passes nothing, and the handler receives the argument only when there is something to pass.

Pushdown changes what the handler fetches, never what the query returns: the graph applies
every filter to the returned rows again. A handler that ignores the argument returns the same
answer after fetching more.

`property` is an identifier and `argument` matches `[a-z][A-Za-z0-9]{0,63}`. A producer declares
at most 16 rules. The host refuses an argument equal to the key argument or the page argument,
the same argument named twice, and, at bind time, an argument the handler's input schema closes
out with `additionalProperties: false`. With paging declared, the pushed arguments go with every
page. The query diagnostics name the pushed arguments on each call.

SQL, vector, generative and aggregate producer profiles and partition changes remain a
separate contract.

## Authenticated source ingress

An authenticated owner can append an external event to an approved captured source:

```http
POST /api/v1/channels/sources/{realmName}/{sourceName}/events
Content-Type: application/json
```

```json
{"installationId":"<approved installation>","sourceRevision":1,"event":{"eventId":"provider-event-42","streamId":"room-7","occurredAt":"2026-09-09T00:00:00Z","payload":{"text":"hello"}}}
```

Read installation and source revision from the source approval endpoint. Source revisions
survive unrelated handler approval changes; revoking and granting the source creates a new
revision. The owner and selected World come from authentication, and the stream and event
type come from the verified declaration. Payload fields cannot override that authority.
The request is strict JSON, at most 64 KiB, with the journal's existing event limits.

HTTP 200 returns `{receiptId, offset, replayed}` after durable append. Retry the same event
ID, stream and payload after an uncertain response; a restart returns the same receipt. A
retry stamped with a later `occurredAt` is still the same event and keeps the first time.
Changed payload or stream for an existing event ID returns 409. Capacity returns 429 and storage failure 503.
Admission is checked again during the write. Acknowledgment confirms storage, not successful
consumer execution. World load restores approved source bindings and replays pending offers.

This route uses the host's owner authentication. It does not mint an ingress-only token or
verify provider-specific webhook signatures. Providers that require their own signature or
reply protocol need a host adapter. Source IDs and payload fields are not credentials.

### Legacy executable migration

A captured host does not load Realm `actions/`, `goals/` or `mcp/` files as host StepSpecs or
subprocess registrations. Owner configuration retains those host features. Compile
Realm code into captured manifest handlers and bind commands, function schedules,
producer handlers, lenses, data-pipe consumers or captured goals. A legacy
`stepType: goal` file inside a captured Realm is reported and never parsed; declare
goals with the [captured goal profile](#captured-goal-profile) instead. MCP/GraphQL
transports require dedicated profiles; host declarations do not grant those capabilities.

## Approved SQL callers

Production SQL reads and introspection go through one owner-scoped connection path. It
resolves the current authenticated owner and selected World, then retains the exact datasource
approval, configured PostgreSQL target digest and scoped wallet credential. A legacy datasource YAML
entry cannot choose a production connection or credential. Discovery lists current owner
approvals. There is no environment or generic wallet-key fallback on this connection path.

Connections use the configured certificate policy and driver timeouts. Reads run in a
read-only transaction with 15-second statement and three-second lock limits, then roll back.
The receiver rechecks owner/World, approval and credential before use and after projection.
The facade accepts a single SELECT and binds values with prepared statements. Results are
limited to 1,024 rows, 128 columns and 1 MiB of encoded row data; overflow is unavailable rather than a partial
success. These limits apply after driver value decoding. Database permissions and server
memory limits remain deployment policy.

The current approval profile is read-only. Updates and stored procedures are unavailable,
and writable procedure tools are not exposed. Reads, metadata discovery and learning require
an authenticated owner context; a supplied user ID alone is insufficient. Connection failures
return fixed messages without JDBC URLs, driver errors or credentials.

Migrate old owner datasource files by selecting and approving a configured target through
Connect, then reference its target ID in Virtual Cypher producers or typed operations.
Raw SQL remains excluded from captured guest operations. Private SQLite remains a separate
bounded dependency use case. Production has no legacy connection fallback.

## Captured browser apps

A browser app needs its own explicit approval for an exact captured entry point. Handler
approval alone does not approve an app. Its HTML and handler allowlist belong to the same
World, installation and digest as that approval.

The reference browser profile accepts `apps/<name>.html` (or `.htm`) with a matching
`apps/<name>.html.app.json` declaration:

```json
{"version":1,"handlers":["notes.list"]}
```

`version`, `handlers` and the optional `resources` field described below are the only
fields accepted. Handler names are unique and must appear in the same captured handler
manifest. An empty `handlers` list is allowed, for a page that calls nothing back. The
reference host allows 32 apps per capture, 32 handlers per app and 8 KiB per declaration.
Unknown fields, duplicate JSON keys and unsupported versions are refused.

Everything an app needs travels inside the page, because the frame has no network. An app
that carries its own engine, fonts or data set needs room for it, so the size limits are the
operator's to set. The defaults are:

| Limit | Default |
| --- | --- |
| The HTML entry point | 10 MiB |
| Declared resources per app | 16 |
| Any one resource | 10 MiB |
| All of an app's resources together | 10 MiB |

An app over any of these is refused when it is opened. The host does not trim it to fit. Check
the host's published limits before shipping an app near the defaults. Authoring checks should use
those limits too (see
[app limits and profiles](TYPESCRIPT_REALMS.md#app-limits-and-profiles)).

The browser receives a `realm.call(handler, arguments)` function. It returns a promise for
the handler's JSON result, or rejects when the operation is refused or unavailable. Arguments
must be a JSON object and default to `{}`. The selected handler must be declared by the app
and independently approved. Its API, query and channel capabilities retain their separate
grants. A request cannot select an owner, World, capture or installation through its
arguments.

One call runs at a time. A second `realm.call` made while the first is still waiting
rejects straight away with "A Realm call is already running", so an app that fires several
reads chains them (`await` one before starting the next). A call gives up after the app call
deadline, which the host sets and documents; the reference host's is about two minutes. Every refusal, whatever its cause, rejects with the same message, "Realm call
refused or unavailable", so an app cannot tell a revoked grant from a failed handler and
should show one plain error for both. The encoded request is capped at 1 MiB and the handler
name at 256 characters.

```html
<script>
  async function load() {
    try {
      const notes = await realm.call("notes.list", { limit: 20 });
      const tags = await realm.call("notes.tags"); // after the first one settles
      render(notes, tags);
    } catch (e) {
      showError("Could not load your notes.");
    }
  }
  load();
</script>
```

Realm HTML runs in a frame sandboxed to scripts only, with an opaque origin. It cannot read
the owner page's storage, cookies or DOM, call arbitrary owner APIs, open popups, navigate
the top page or submit forms. The page's content policy blocks every network request
(`fetch`, `XMLHttpRequest`, WebSocket, remote scripts, styles, images and fonts). Scripts
may be inline and may use `eval`, so an app can carry a bundled engine. Images and fonts
work only as `data:` or `blob:` URLs. Bundle external code and styles during authoring. If
the app reloads or navigates its own frame, the bridge stops answering until the owner
reopens the app. Realm JavaScript and templates cannot be imported into owner-origin pages through
app-serving URLs. Owner-authored workspace apps and trusted World-template apps retain
the host's owner app runtime.

The host mediates calls through a document-bound message channel and a retained session.
App and handler approval, installation revision and expiry remain attached to nested calls,
host callbacks and final result release. Revocation or any installation revision change
invalidates the session. Every page load opens a session. The reference host permits one
active call, up to 256 calls and a 15-minute lifetime per session, with at most 256 sessions
per host. An owner holds at most 16; opening a 17th ends that owner's oldest session, so a
reload never locks the owner out, and the page that lost its session sees its next call
refused. Restart discards sessions. Opening a new session requires current approval. The bridge does not retry
effects automatically; a refused response cannot undo an effect that already completed.

In the reference owner API, `GET /api/v1/realm-browser/{realm}/approvals` lists the current
installation, revision, digest, app names, declared handlers and approval state.
`POST /api/v1/realm-browser/{realm}/approvals/{name}/grant` and `/revoke` take exactly
`installationId` and `expectedRevision`. A stale revision returns 409. Open an approved app
at `/apps/{realm}/{name}`. Existing flat links retain name-resolution precedence.

### Declared resources

A captured browser app may also declare stylesheet and script resources drawn from its own
asset directory, alongside its existing handler allowlist:

```json
{"version":1,"handlers":["notes.list"],"resources":["apps/notes.html.assets/app.css"]}
```

Each resource path has the shape `apps/<the entry point's own filename, extension
included>.assets/<file>.css` or `.js`; an entry point saved as `notes.htm` takes resources
from `apps/notes.htm.assets/`, not `apps/notes.html.assets/`. The count and size limits are
the operator's, with the defaults in the table above. A path listed twice is refused. The
host inlines every declared stylesheet inside its own `<style>` block and every script inside
its own `<script>` block, in declaration order, ahead of the app's HTML and inside the same
sandboxed guest document described above. An app that declares no resources is served as
its HTML alone.

Both the entry point's own filename and each resource's own file name are bounded basenames
(up to 120 characters of letters, digits, `_`, `.` and `-` before the extension, the first
of them a letter or digit), not arbitrary text; a name outside that shape refuses. The host refuses: a path outside the
declaring app's own asset directory (another app's directory, `..`, an absolute path, a
URL, or an extension other than `.css`/`.js`); more resources, or a larger resource, than
the count and size limits allow; and a resource whose
text contains the closing tag of its own wrapper (`</style` or `</script`, in any letter
case), refused when the resource is read, never escaped into the page. A resource's own
content is otherwise inlined verbatim; it carries no separate sandbox or origin of its own,
since it becomes part of the same guest document that requested it.

Image and font files, resources drawn from another origin, component imports and the
owner's own app runtime remain outside this profile. Embed an image or font as a `data:` URL
inside a stylesheet or script instead.

## Delegated source ingress

A host may issue an append-only bearer credential for one approved captured source. The
credential MUST retain the owner World, installation identity, capture digest and exact
source revision. Possession authorizes only source append, never owner authentication,
approval changes, reads or unrelated routes. Source removal/reapproval, capture change and
reinstall invalidate the old binding. Unrelated approval changes may preserve source
revision. Provider webhook signatures require a separate profile.

Only a cryptographic verifier of a high-entropy secret may persist. The host returns the
secret once at issue/rotation and does not expose it in metadata listings. Credentials
travel in the Authorization header, not event payloads or query parameters. Carrying that
header over a secure transport is a deployment responsibility; the receiver itself checks
bearer syntax and request shape and does not require or verify TLS on this route. The host
derives attribution and limits independently of untrusted event data.

Append MUST commit event, attribution, receipt and quota consumption atomically. A
response-loss retry of the same event returns the same receipt without spending quota again,
and a fresh `occurredAt` on the retry does not make it a new event. Rotation MUST
invalidate the old verifier while preserving delegation identity, expiry, quota and retry
identity. Expiry and revocation deny new appends and receipt replay; a recorded event does
not restore authority. A different delegation cannot reuse another submitter's event ID to
claim its receipt. Consumers require their own current source/consumer admission.

### Delegated-ingress profile

Owner endpoints are `/api/v1/channels/sources/{realmName}/{sourceName}/delegations` (GET
metadata, POST issue), with `/{id}/rotate` and `/{id}/revoke` POST operations. These owner
mutation request bodies are capped at 8,192 bytes. Issue fields are exactly `installationId`,
`sourceRevision`, `label`, `expiresInSeconds`, `maxEvents`, with `label` nonblank, free of
control characters and at most 128 UTF-8 bytes. Rotation/revocation require exactly
`installationId`, `sourceRevision`, `expectedGeneration`. Issue and rotation return
`{delegation, token}` with no-store caching; metadata includes ID, label, expiry, quota,
accepted-event count, generation and revocation status.

`POST /api/v1/channel-ingress/delegated/{id}/events` accepts the bearer and exactly
`eventId`, `streamId`, `occurredAt`, `payload`, with an event body capped at 64 KiB; this
route refuses any request that carries a query string at all, not only one carrying
credentials: `?trace=1` on an otherwise valid request refuses the same way a query-string
bearer token would. The receiver supplies declared event type and
host attribution. It returns `{receiptId, offset, replayed}` after durable storage. Quota
exhaustion returns 429; changed event content or conflicting generation returns 409. Failed
authority or storage checks return refusal, never an unverified success receipt. A response
refusal can follow a completed append if authority changes during durable IO.

The secret contains 256 random bits; the private journal stores a SHA-256 verifier. The
profile allows a lifetime of one second through 30 days, up to
10,000 accepted events, one event/request of at most 64 KiB, 32 indexed delegations/source,
4,096/host and 32 concurrent token requests/service. Rotation does not renew expiry or quota.
Expired/revoked indexes can be pruned at issuance; retained frames remain charged to the
journal's finite byte budget. New grants, rotation and append use data capacity, preserving
control reserve for revocation. Legacy records without attribution remain readable.



## Captured collection snapshots

A host may support version-1 `sources.yml` containing at most 16 sources in 64 KiB.
Each entry binds `name`, `producer`, `label`, `identityProperty`, `partitionProperty`,
`visibility`, `sync` and `completeness` to verified capture bytes. The producer must be
a captured same-installation handler binding whose joins target that label and partition
field. The identity must agree with the captured query type identity. Supported sync is
`{strategy: mirror, refresh: full_rewalk, trigger: on_first_use}`; completeness is exactly
`{declaredTotal: '$.total', aggregatesRequireComplete: true}`. Unknown fields and policies
are refused. Organization sources and explicit anchors are outside this profile.

The owner separately approves `cypher_query`, `source.read.<name>` and
`source.mirror.<name>` through the resource approval API, in addition to both querying
and producer handlers and any API operations. Every acquisition, read, refresh, write,
coverage read and final result retains owner, World, installation, capture digest,
revision, producer and source/storage grants. Revocation or changed retained authority
refuses warm reads as well as new acquisition. A public declaration additionally needs
an exact host-configured public source policy for its producer, label, identity,
partition, sync and completeness. It does not authorize shared publication. Existing
host public-dataset publication remains a separate explicit host decision.

An unpaged producer receives one partition key and returns `{records,total}` itself; the
total must match the distinct record count, and a missing total refuses before persistence.
A producer that instead declares the paging profile above returns `{rows,next}` per page as
usual, and the host synthesizes `{records,total}` from the gathered pages, with `total` set
to the row count it collected; the producer never supplies a declared total of its own on
this path. Either way, partial results, duplicate IDs, wrong partitions and reserved
ownership/sharing/internal properties refuse before persistence. Collection source names,
producer names and labels must each be unique across the manifest; two differently named
sources sharing one label refuses the whole manifest at load.
Empty complete partitions use an empty array and total zero. Each snapshot is at most
512 rows / 1 MiB; each row has at most 64 scalar properties, and text values are at most
65,536 characters. Identity and partition strings are bounded. A query fetch accepts
at most 16 partition keys and 1,024 rows; a result includes at most 64 coverage entries.
Only complete snapshots may reach query materialization or aggregate evaluation.

Records and measured coverage are one atomically committed, privately addressed value.
The address includes the entire retained authority, source and partition. It cannot be
selected by guest-supplied owner or storage identifiers. No private cache node is visible
to ordinary guest queries, and no source row merges into preexisting application nodes.
Queries materialize owner- and run-specific virtual nodes and roll them back, including
when a foreign, public or unowned node shares a record ID. The returned `coverage` list
contains source, partition, held count, declared total, `COMPLETE` status and acquisition
time. Global source registries supply no snapshot records or measured coverage of their own to
this receiver, but the host's global public-source policy is still consulted when checking
a public declaration, since that policy is where the exact producer, label, identity,
partition, sync and completeness match against a public declaration is defined.

A host supporting this profile permits 16 concurrent acquisitions, 32 retained partitions
per source revision and 256 partitions / 16 MiB of record payload per host. It refuses
competing or recursive acquisition of the same partition. Snapshots expire after 15
minutes; callers can request full refresh of accessed sources with
`refreshSources: ["source-name"]` on `cypher_query`. Writes reclaim expired entries and
superseded revisions of that installation/source. Otherwise a full store refuses.
These limits cover retained application payload and finite metadata; graph-engine logs
and physical overhead are host infrastructure concerns. Graph operations have a 15-second
server deadline. Hosts unable to provide bounded atomic storage refuse this profile rather
than falling back to the legacy mirror writer.

The Docker adapter permits two active invocations per installation within the configured
global container cap (default four), allowing a querying handler to call its captured
producer. Further nesting and exhausted global capacity refuse immediately. Container teardown
always releases its capacity reservation and invocation slot once removal has been asked
for and waited on, whether or not that removal could be confirmed; an unconfirmed
container is not held to protect anything, since no invocation slot is kept for it either
way. The isolation profile is unchanged.

## Observability

A host tracks every dispatch and every host call it accepts on a Realm's behalf after it
passes the host's up-front shape and size validation, along with every admission decision it
makes about one, and an operator can see that activity as
metrics, trace spans and log lines. What the host records about one of those crossings is
identifiers and outcomes: who owns the Realm, which World and installation it is installed
in, which Realm and handler ran, a per-call identifier, whether the crossing succeeded,
failed or was refused, how long it took, and, for a dispatch, how many bytes crossed in
each direction. The content of what ran is not part of that record: no argument value, no
result value, no script and no message a Realm produced becomes a metric tag, a trace
attribute or a trace event.

Text a Realm wrote that would otherwise reach a host log line, a message it sent, a script
it ran, the text of an error it threw, a name it declared that is not a plain identifier,
goes through one redaction step first, and the operator picks between two behaviours. The
default is confidential: the line carries how long the text was and a short fingerprint of
it, and no fragment of the text itself, so an operator can tell two failures apart across
log lines without either one reading as the Realm's own words. The alternative is an
operator opt-in meant for local debugging, and it does put a bounded excerpt of what the
Realm actually wrote into the log, so Realm words appear there. That excerpt is sanitized
first: line endings, tabs and quotes are escaped, any other control character is replaced
with a visible marker, the excerpt is bounded by a byte count rather than a character
count, and it is never cut through the middle of a character. So no Realm can forge a log
field or start what reads like a second, host-authored record under either behaviour, but
only the default keeps a Realm's own words out of the host's logs altogether.

A host call whose name a Realm addresses never shows up as typed if the call is refused
before the host has matched it to one of the operations it actually granted, or if the name
never matches a granted operation at all. An operator's dashboard shows the same fixed
placeholder value for every such call, whatever the Realm sent, and that holds even where
the identical check would have passed moments later. Once a host call does match a granted
operation, the operator sees that operation's own name for the rest of that call, including
when something inside the call fails or is refused afterwards. A crossing the host turns away
for sheer size, a name longer than it accepts or a payload larger than it accepts, is refused
before any of that tracking begins, so it leaves no trace at all in the operator's telemetry:
no record of its own, and no placeholder value either. The Realm still gets its refusal.

An operator can turn distributed tracing on for the platform without any change to a
Realm's own declaration or code. It is a setting the operator applies, not something a
Realm requests or is told about, and it is off until they apply it. With it on, a dispatch
that failed is legible as a failure from its trace span alone, through an error status and a
fixed outcome value the host chooses, so failures can be alerted on without anyone reading
what a Realm wrote.

A guest failure's own words do not reach an exported trace span's status description, name,
attributes or events. A handler name no grant admits is represented by the host's fixed
unresolved marker, including when the legacy handler route receives that name. These limits
apply to the default confidential mode. An operator who enables the bounded excerpt mode
chooses to retain escaped guest text in host logs.

## Appendix: reference host status (non-normative)

This appendix records what one implementation, the reference host, supports at the time of
writing. It is not part of the contract: a host conforms by the sections above, and states its
own support as [host support statements](#host-support-statements) requires. The reference
host's support is narrower than some trusted-host examples in the main specification.

| Capability | State |
| --- | --- |
| Captured Wasm and Node bundle handlers (on native Node or in a container with `host` absent, in a container with `host: docker`), type methods and schedules | Retained approval checks. The bounded handler schema profile validates inputs before dispatch and outputs before final admission. |
| [Captured command aliases](README.md#commands) | Not dispatched. A valid captured command file, such as `commands/read-notes.yml`, is validated and then binds no alias, so its slash name does nothing in chat. A realm command file in the owner-managed `actionName` form is refused as a realm declaration. Chat commands dispatch `actionName` mappings only from the owner's own command configuration, a separate surface. |
| Approved provider lifecycle and durable journal delivery | Implemented for Discord, Slack and Telegram. |
| Captured source/consumer approval and publication | Implemented with World-load source discovery. |
| Scheduled API-to-channel handlers | Adopted captured manifest handlers fire under the routine gate; API calls, batch positions and consumer replay have separate checks. Poller cursors persist through `gateway.channel.position`/`publishBatch`. |
| Captured callback to an approved sibling | Implemented within the same installation. |
| Captured API operations and wallet bindings | Implemented for the read (GET) and write (`post`/`put`/`patch`/`delete`) profiles. Installation authorizes a declared API operation without an additional positive grant; explicit revocation is enforced. |
| Captured handler lenses | Versioned same-installation bindings; bounded JSON results, original-target refresh and prepared background runs. Completion and response checks retain admission; revocation clears stored data. Active work and settled storage are capped. Cache reuse is disabled. Opt-in content results hydrate owned focus under retained graph approval and select compatible built-in views; executable presentations are excluded. |
| Legacy Realm lenses | Excluded in captured Worlds, including previously loaded definitions and retained views. Owner lenses remain available; cached results are isolated by owner. Versioned handler bindings use the captured route. |
| Captured handler producers | Version-1 same-installation bindings, JSON batch keys and bounded record arrays. Owner precedence, retained World/approval checks, cancellation and call budgets apply. No result cache. `=`/`IN` filter pushdown through declared handler arguments; paging only through a declared cursor argument under a bounded page count, re-verified before every page. Reachable from a captured graph query along a declared join from a bound anchor; producers chain. Graph materialization preserves owner boundaries and host metadata. |
| Collection sources and mirrors | Captured complete-snapshot receiver with separate read/storage grants, atomic private records and coverage, authority-partitioned caches and finite capacity. Public declarations need matching host policy and never publish shared nodes. |
| Captured Virtual Cypher | Implemented owned reads and same-installation captured producers/collections with retained resource grants and rollback materialization. |
| Owner database target approval | Owner database connections use the learning and connection APIs. No direct captured `DATA_SOURCE` receiver exists. |
| Captured CommonJS dependencies in Node bundles (native Node or Docker) | Implemented for bounded, verified bundles; no runtime package installation. |
| Additional dependency ecosystems and VFS | Not implemented on this path. SQLite dependency persistence is separately specified. |
| Firecracker, generalized remote backends and resumable arbitrary computation | Not implemented. |
| [Python handlers](#python-handlers) | Not implemented. The reference host runs Python code-mode scripts but binds no executor to installed Python handlers. It places `wasm/handlers.py` on Wasm and leaves it unbound, which it reports as `EXECUTOR_UNBOUND`, a reference-host name rather than a portable code. It refuses handler binding for `host: "native"` with any runtime and for `host: "docker"` with `runtime: "python"`. A `realm.yml` realm with `wasm/handlers.py`, `host: docker` and no `runtime` is placed as a Node bundle realm, and its Python source never runs. |
| Function routines of realm.ts agents, [agent wake](#agent-wake-profile) and `invocation_caller` | Not implemented. The reference host does not yet run a function routine of a realm.ts agent or answer `agent_wake` or `invocation_caller`. |
