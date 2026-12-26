# Virtual Cypher — User Guide

**How to use Virtual Cypher**, by example. The normative reference is
[`VIRTUAL_CYPHER.md`](VIRTUAL_CYPHER.md); a one-page summary is
[`VIRTUAL_CYPHER_CHEATSHEET.html`](VIRTUAL_CYPHER_CHEATSHEET.html). Where the two disagree, the
spec wins — this guide teaches, it does not define.

Read the examples in order: later ones build on earlier.

---

## The idea in one paragraph

Your graph holds what you own. Everything else — a CRM contact, a GitHub issue, a paper, a clinical
trial — lives in somebody else's system. Virtual Cypher lets you **traverse into it as though it
were already in the graph**: you write one Cypher query, and the engine fetches the far side on
demand, materializes it for the life of the query, and rolls it back. Nothing is mirrored, so
nothing goes stale.

### The mental model

Think of a virtual label as a **view over an external system that materializes only the rows a
query touches**. The closest analogues:

- A SQL **foreign data wrapper** / external table — but reached through *graph traversal*, so the
  *anchor* you start from decides which external rows are fetched.
- A LOTUS / Cortex **semantic operator** — but expressed inside Cypher, so structure (who emailed
  whom) and meaning (which threads are *about* X) compose in one query (see §6, vector edges).

You never call Virtual Cypher directly. You **declare** the pieces and the engine plans and runs
the fetch.

---

---

## 3. Worked examples

Each example shows the **query**, what the user **means**, and **how it executes** conceptually,
then points at **what you declare** to enable it. Read these in order; later ones build on earlier.

### 3.1 The simplest join — id-match (Person → HubSpot contact by email)

```cypher
MATCH (p:Person {name:'Ada Lovelace'})-[:HAS_HUBSPOT_CONTACT]->(c:HubSpotContact)
RETURN c.company, c.jobtitle
```

**Means:** "What does HubSpot say about Ada?"

**How it executes:**

- **Probe** — bind `p`: find the persisted `Person` named Ada (scoped to you), read her
  `primaryEmail` — say `ada@example.com`. That email is the **key**.
- **Fetch** — call the `contactsByEmail` producer once with `['ada@example.com']`. It returns
  Ada's HubSpot contact record `{ email, company, jobtitle, … }`.
- **Materialize** — make a transient `(:HubSpotContact:Virtual { … })` and an edge
  `(ada)-[:HAS_HUBSPOT_CONTACT]->(c)`, because the record's `email` (`recordKeyField`) equals
  Ada's `primaryEmail` (`keyField`).
- **Run** — your `RETURN c.company, c.jobtitle` reads the transient node. Done.
- **Roll back** — the contact node disappears.

**Declared:** a `HubSpotContact` type with one `virtualJoins` entry
`{ anchorLabel: Person, relationship: HAS_HUBSPOT_CONTACT, keyField: primaryEmail, recordKeyField: email, producer: contactsByEmail }`,
and a `producers/` entry `contactsByEmail` (`kind: remote`).

> This is the **id-match** shape: the anchor is a real domain node and the join links by a shared
> value (email). Contrast with the **bridge** shape (§3.2), where the anchor is itself an external
> identity node.

---

### 3.2 A bridge plus a downstream hop (Person → GitHub identity → issues)

```cypher
MATCH (p:Person {name:'Grace Hopper'})-[:HAS_GITHUB]->(g:GitHubIdentity)-[:RAISED]->(i:GitHubIssue)
RETURN i.title, i.html_url
```

**Means:** "What GitHub issues has Grace raised?" — but the graph holds no GitHub data at all.
Two virtual hops: first resolve *which GitHub account is Grace*, then fetch *that account's
issues*.

**How it executes:**

- **Probe** — bind `p` (Grace), read her email.
- **Resolve the bridge** (`HAS_GITHUB` is an identity bridge — §5.2). Run Grace's `resolve:`
  chain: is there already a `GitHubIdentity` linked to her (`existingBridge`)? a learned
  `githubLogin` on her node (`learnedHandle`)? otherwise look her email up via the
  `githubUsersByEmail` producer (`canonicalEmail`). Say it resolves to login `devone`. The
  bridge `(p)-[:HAS_GITHUB]->(:GitHubIdentity {login:'devone'})` is **persisted**
  (write-through) so the next query skips this step.
- **Now `g` is a real, bound node.** Its key is `login = 'devone'`.
- **Fetch** the downstream join — call the `issuesByAuthor` producer with `['devone']`. It
  searches GitHub for `author:devone`, returns the issue records.
- **Materialize** each as `(:GitHubIssue:Virtual)` linked `(g)-[:RAISED]->(i)`.
- **Run / roll back** — `RETURN` reads the issues; the issues roll back (the *bridge* stays, as a
  warm cache).

**Declared:** `GitHubIdentity` with a `resolve:` bridge join from `Person`; `GitHubIssue` with a
plain `virtualJoins` entry `{ anchorLabel: GitHubIdentity, relationship: RAISED, keyField: login, producer: issuesByAuthor }`.

> **Why two declarations, not one.** The bridge (who-is-Grace) and the data (her issues) have
> different lifecycles — the identity is stable and worth persisting; the issues are volatile and
> roll back. Splitting them lets the engine cache the expensive identity resolution and re-fetch
> only the cheap, changing part.

---

### 3.3 A literal-seeded anchor — fetch *anyone's* data through your credentials

```cypher
MATCH (g:GitHubIdentity {login:'octocat'})-[:RAISED]->(i:GitHubIssue)
RETURN i.title
```

**Means:** "What has `octocat` raised?" — `octocat` is **not** someone in your graph; you just
named a GitHub login directly.

**How it executes:**

- **Probe** — try to bind `g` as a real node. There is no `GitHubIdentity {login:'octocat'}` in
  the graph, so the engine **seeds** a transient anchor from the literal: a virtual
  `GitHubIdentity` whose `login` is `octocat`.
- **Fetch / materialize / run** — exactly as §3.2 from the resolved-identity step onward, keyed on
  `octocat`, fetched with **your** GitHub credentials.
- **Roll back** — the seeded identity and its issues all vanish.

**Declared:** nothing extra — the same `GitHubIssue` join. Seeding falls out of the rule that a
pinned literal (inline `{login:'…'}` **or** `WHERE g.login = '…'`) can stand in for a missing real
anchor.

> **Why this matters.** It turns the connecting user's API access into a *query surface over the
> whole external system*, not just their own row. "Issues `octocat` raised", "contacts at
> `acme.com`", "the movie with imdb id `tt0133093`" are all literal-seeded fetches. Multiple
> seeded joins compose and intersect:
> `MATCH (me)-[:RAISED]->(i)<-[:ASSIGNED]-(:GitHubIdentity {login:'octocat'})` materializes both
> sides and keeps only issues you raised that octocat is assigned.

---

### 3.4 Predicate pushdown — scope the fetch at the source

```cypher
MATCH (p:Person {name:'Grace Hopper'})-[:HAS_GITHUB]->(g)-[:RAISED]->(i:GitHubIssue)
WHERE i.html_url CONTAINS 'acme/app'
RETURN i.title
```

**Means:** "Grace's issues **in the `acme/app` repo**."

**How it executes (with pushdown):**

- Probe + resolve the bridge as before → `g.login = 'devone'`.
- **Fetch — pushed down.** Instead of fetching *all* of devone's issues and discarding the ones
  not in `acme/app`, the engine renders the `WHERE i.html_url CONTAINS 'acme/app'` predicate
  into the source's native filter: the GitHub search becomes `is:issue author:devone repo:acme/app`.
  One scoped search returns only the matching issues.
- Materialize / run / roll back as usual. The same `WHERE` still runs in the graph too, so
  **correctness never depends on pushdown** — it only changes cost and coverage.

**How it executes *without* a pushdown rule declared:** the engine fetches devone's issues
broadly (paged, capped) and the graph-side `WHERE` drops non-matches. Correct, but wasteful, and
it can hit the source's result cap before your matches (see §3.5).

**Declared:** a `pushdown:` rule on the `issuesByAuthor` producer mapping the `html_url` predicate
to a `repo:{value}` qualifier (with a `valuePattern` regex to extract `owner/repo` from a URL).

**Never fix the filter in the producer's `args` instead.** With `state:open` written into the request,
every query over the edge is about open issues, the `WHERE` does not say so, and "how many issues" is
answered with the open ones. Fetch all of them, declare `state` as a property with a rule, and let each
query write `WHERE i.state = 'open'`: the source gets the same request, and the query says what it
left out ([the rule](VIRTUAL_CYPHER.md#9-caps-cost-and-diagnostics)).

**A captured realm's handler producer** declares pushdown as `property` and `argument` pairs.
The handler receives every value an `=` or `IN` allows as a list of strings under that
argument, and applies it however its source spells a filter. The graph still runs the `WHERE`,
so the guarantee above holds unchanged
([hosted profile](HOSTED_EXECUTION.md#captured-producer-pushdown-profile)).

**If your source's query is JSON, not text** — an Odoo domain, an Elasticsearch `bool.filter`, a
GraphQL `where:` — declare `argPath` + `clause` instead of `qualifier`. The clause is placed in the
producer's own `args`, addressed the way `keyArg` is, with a trailing `-` meaning "append here":

```yaml
pushdown:
  - property: status
    op: IN
    argPath: domain.-
    clause: ["status", "in", "{values}"]
```

`"{values}"` becomes the real member list, so the source gets JSON rather than text shaped like it.
Appending is what keeps an existing `keyArg: "domain.0.2"` pointing at the triple it always did.

**Why it is worth declaring, beyond saving a page.** What the source absorbs decides what else the
engine may do. With every predicate on the target absorbed, a `LIMIT` can stop the page walk (n rows
fetched are n rows answered; `SKIP s LIMIT n` stops it at s + n, since the skipped rows must be read
to be skipped), and a `count()` can be asked of the source instead of fetched — one call for the
whole question rather than one per anchor. Neither is safe while the graph still has filtering left
to do, so an undeclared filter costs more than its own page.

**A read is reused for the narrower questions inside it.** Within a producer's cache window, the
engine does not re-read the source for a question that a cached complete read for the same key
already contains: the unfiltered read of an account's cases serves `WHERE c.status = 'open'` over
the same account, and a `LIMIT 50` read serves `LIMIT 10` in the same declared order, each with no
call and reported as cached. It never works the other way — the filtered read does not serve the
unfiltered one, and a truncated read serves nothing but itself — so in a family of views, run the
broadest first (VIRTUAL_CYPHER §5.13).

**When there is nothing to declare, say so: `pushdown: []`.** A thread endpoint that returns the
whole conversation, a list keyed by status and nothing else — some sources apply no filter at all,
and every `WHERE` on their target is the graph's by construction. An absent `pushdown:` key cannot
express that; it reads as "not declared yet", so the realm is warned at load and every read past a
handful of records carries advice to declare a rule that cannot exist. A declared empty list is the
author's statement that the source filters nothing: the load warning goes, the read's cost note
says the source applies no filters, and `EXPLAIN` names the residual without telling you to declare
it. The note itself stays, because it is what marks the read as complete and its empty as exact.

---

### 3.5 Pagination, batching, and the starvation trap (`batchSafe`)

```cypher
MATCH (me:AssistantUser)-[:EMAILED]->(p:Person)-[:HAS_GITHUB]->(g)-[:RAISED]->(i:GitHubIssue)
RETURN p.name, i.title
```

**Means:** "Issues raised by everyone I email." This binds **many** anchors (every person you
email), each resolving to a GitHub login.

**How it executes:**

- Probe binds *all* the emailed people; the bridge resolves each to a login →
  `['devone', 'devtwo', 'devthree', …]`.
- **Fetch — the subtlety.** Could the engine pass all logins to GitHub's issue search in one call,
  `author:devone author:devtwo …`? It **must not**, and this is why `batchSafe: false` exists
  on that producer: GitHub issue search returns **one globally-ranked, capped list** (most-recently
  updated first). A prolific author fills the cap; a low-volume colleague's issues fall off the end
  — so you'd see them for one question and find nothing for the next. With `batchSafe: false` the
  engine fetches **one author per call**, giving each their own budget.
- **Pagination.** Each per-author search **walks pages** (`paging: { style: page, size: 100, maxPages: 10 }`)
  and accumulates, so an author with 250 issues yields all 250 (3 pages), not just the first 100.
  Page numbering starts at 1 by default. For a zero-based source, declare
  `paging: { style: page, startPage: 0, size: 200, maxPages: 2 }`; that fetches pages 0 and 1.
  `maxPages` counts calls, not absolute page numbers.
- Materialize / run / roll back.

**The cost levers, conceptually:**

- **`maxKeysPerCall`** — how many keys go in one call (the endpoint's `IN`/`OR` cap). Keeps a wide
  traversal from becoming N+1.
- **`batchSafe: false`** — a *capability*, not a number: "one call is not complete per key." Forces
  one key per call regardless of `maxKeysPerCall`, so a realm can't reintroduce starvation by
  tuning.
- **`paging:`** — capture beyond the first page; `startPage` matches the source's page-number origin,
  while `maxPages` bounds how many pages are fetched.
- If pagination hits `maxPages` with a still-full last page, the source **has more than was
  fetched** → the result carries a `PARTIAL_RESULT` truncation note (§9) — never a silent
  "that's everything."

---

### 3.6 Brought sub-graph — parent and children in one fetch

```cypher
MATCH (p:Person {name:'Ada Lovelace'})-[:HAS_HUBSPOT_CONTACT]->(c:HubSpotContact)-[:HAS_COMMENT]->(note:HubSpotComment)
RETURN c.company, note.text
```

**Means:** "Ada's HubSpot contact **and the notes on it**."

**How it executes:**

- Probe + fetch Ada's contact as in §3.1 — but the contact record *already embeds* its comments
  (`{ email, company, comments: [ {id, text}, … ] }`).
- **Materialize the brought sub-graph.** The engine extracts the embedded `comments[*]`, makes a
  transient `(:HubSpotComment:Virtual)` per comment, and links `(c)-[:HAS_COMMENT]->(note)` — all
  from the **single** fetch. No second call.
- Run / roll back.

**Declared:** a `brings:` entry on the contact join naming the child type, edge, the JSONPath to
the embedded list (`$.comments[*]`), and the child's identity property.

> **Why `brings` not a second join.** When the source already returns the children inline (an
> `expand`/`include`/sideload param), declaring them as `brings:` fetches the whole sub-graph in
> one call. A separate join would re-probe and re-fetch — slower, and it would need the children's
> own anchor key. Pair `brings` with the endpoint's sideload params so the children arrive together.

---

### 3.7 Filtered anchors — fetch only what survives the filter

```cypher
MATCH (p:Person)-[:HAS_GITHUB]->(g)-[:RAISED]->(i:GitHubIssue)
WHERE toLower(p.name) CONTAINS 'governor'
RETURN i.title
```

**Means:** "Issues by people named *Hopper*" — not the whole address book.

**How it executes:**

- **Probe applies your `WHERE`.** The probe binds only people whose name contains "governor", so
  the bridge resolves *those* people's logins only, and the fetch is for *those* logins only.

The key point: **the query's own filter scopes the fan-out**. `WHERE p.name CONTAINS 'governor'`
is not just a post-filter — it decides *who gets resolved and fetched* in the first place, so a
filtered query over millions of people costs a handful of fetches, not millions.

---

### 3.8 Existence and intersection across sources (`EXISTS` / `NOT EXISTS` / `OR`)

```cypher
MATCH (me:AssistantUser)-[:EMAILED]->(p:Person)
WHERE EXISTS { (p)-[:HAS_GITHUB]->(:GitHubIdentity) }
  AND EXISTS { (p)-[:HAS_HUBSPOT_CONTACT]->(:HubSpotContact) }
RETURN p.name
```

**Means:** "People I email who are **both** on GitHub **and** in HubSpot."

**How it executes:**

- The engine sees the two virtual labels **inside the `EXISTS` subqueries** and materializes both,
  anchored on each emailed person `p`. (The edges inside `EXISTS`/`NOT EXISTS`/`OPTIONAL`/`COUNT`/
  `COLLECT` are treated as *non-required* — they do not narrow which anchors get probed, but their
  targets *are* materialized so the existence test can be evaluated.)
- After materialization, `EXISTS { … }` is a normal Cypher test: keep only people who got **both**
  a `GitHubIdentity` and a `HubSpotContact` materialized.
- **What it costs.** An existence test needs one record per key, so the fetch behind it is capped
  at one. Whether that is one call per key depends on the source: one that **pages** is asked one
  key at a time, because a batched page walk would stop at page one and read the keys not on it as
  empty; one that does not page answers a batch completely under the cap, so its keys go in batches
  of `maxKeysPerCall` (three hundred anchors, six calls of fifty). `batchSafe: false` keeps one key
  per call either way (§3.5).

The same mechanism powers `NOT EXISTS` ("in HubSpot but **not** on GitHub"), `OR` ("on GitHub **or**
in HubSpot"), and `COUNT { … }`. Express existence with `EXISTS { }`, not an `OPTIONAL MATCH … WHERE
x IS NOT NULL` (which does not filter) and not a self-referential round-trip `(p)-[:R]->(x)<-[:R]-(p)`
(which matches nothing under Cypher's relationship-uniqueness rule).

---

### 3.9 Fan-out aggregate — count over fetched data

```cypher
MATCH (me:AssistantUser)-[:EMAILED]->(p:Person)-[:HAS_GITHUB]->(g)
WITH p, COUNT { (g)-[:RAISED]->(:GitHubIssue) } AS issues
ORDER BY issues DESC LIMIT 1
RETURN p.name, issues
```

**Means:** "Which person I email has raised the most GitHub issues?"

**How it executes:**

- Probe + resolve bridges for all emailed people.
- For the `COUNT { (g)-[:RAISED]->(:GitHubIssue) }`, the engine materializes each identity's issues
  — but because the issues are only **counted**, not returned, it can fetch an **existence/count**
  shape (a one-page semijoin per author) rather than every issue's full body.
- Run the aggregate over the materialized counts, order, take the top.

Aggregates (`COUNT`, `sum`, `collect`, `max`) work over virtual nodes exactly as over real ones;
the engine's job is to materialize *enough* to answer them within the caps.

---

### 3.10 Vector edge — similarity is the join (`RELEVANT_TO` + `r.score`)

```cypher
MATCH (p:Person {name:'Ada Lovelace'})-[r:RELEVANT_TO]->(t:RelevantEmailThread)
RETURN t.subject, t.snippet, r.score
ORDER BY r.score DESC
```

**Means:** "Email threads **about / related to** Ada" — by *meaning*, not by a recorded fact.

**How it executes:**

- **Probe** — bind `p` (Ada). The **key here is not an id — it is embeddable text**: Ada's *name*.
- **Fetch — a similarity search, not a keyed lookup.** The `relatedThreads` producer (`kind:
  vector`) embeds the anchor text ("Ada Lovelace") and runs a **top-k** vector search over your
  email-thread summaries, returning the `k` nearest threads, each with a **similarity score**.
- **Materialize — the score lands on the *edge*.** Each hit becomes a transient
  `(:RelevantEmailThread:Virtual)`, linked `(ada)-[r:RELEVANT_TO {score: 0.83}]->(t)`. The
  similarity is a property of the *relationship* — "how relevant is this thread *to Ada*" — not of
  the thread itself (the same thread can be more relevant to one anchor than another).
- **Run** — `ORDER BY r.score DESC` ranks the threads by relevance; `RETURN r.score` exposes it.
- **Roll back.**

**Declared:** a `RelevantEmailThread` type whose `virtualJoins` anchor on `Person` /
`Organization` / `Meeting` via `RELEVANT_TO`, with `keyField` = the embeddable text (`name` /
`subject`) and `recordKeyField: matchedFor`; and a `producers/` entry `relatedThreads`
(`kind: vector`, `index: email_threads`, `k`, `minScore`). See §6 for the full vector-edge model.

---

### 3.11 A bridge reachable only *through* another virtual node (staged re-planning)

```cypher
MATCH (o:HubSpotOwner)-[:OWNS_CONTACT]->(c:HubSpotContact)<-[:HAS_HUBSPOT_CONTACT]-(p:Person)-[:HAS_GITHUB]->(g:GitHubIdentity)-[:RAISED]->(i:GitHubIssue)
WHERE o.email = 'me@example.com'
RETURN p.name, i.title
```

**Means:** "For the contacts I *own* in HubSpot, which of those people are on GitHub, and what
issues did they raise?" The GitHub anchor `p` is reachable **only through** a virtual node (`c`),
which doesn't exist until HubSpot is fetched.

**How it executes — in waves:**

- **Wave 1.** Only `o` is bound (by the literal email). Materialize `c` (the owned contacts) from
  `o`. Now `c` is *real for this transaction*.
- **Wave 2.** With `c` real, the closure extends through it to `p` (the canonical Person behind
  each contact) — `p` is now bound. Resolve the `HAS_GITHUB` bridge for those people → materialize
  `g`.
- **Wave 3.** With `g` real, materialize `i` (their issues).
- **Run / roll back** over the fully-assembled graph.

The engine **re-plans after each wave**, treating everything materialized so far as real, until no
new virtual node becomes reachable (a fixpoint, bounded by a stage cap). You write one query; the
engine discovers the dependency order.

---

### 3.12 Convergence — the same node reached two ways

```cypher
MATCH (p1:Person {name:'Ada Lovelace'})-[:HAS_HUBSPOT_CONTACT]->(c:HubSpotContact)<-[:HAS_HUBSPOT_CONTACT]-(p2:Person {name:'Ada L.'})
RETURN c.company
```

**Means:** two graph aliases for the same person both resolve to the *same* HubSpot contact.

**How it executes:** both anchors fetch, but because `HubSpotContact` declares an **identity**
property (its `email`/`id`), the two fetched records **MERGE into one transient node** with two
incoming edges — not two duplicate contacts. Any join that can fan in this way **requires** an
identity property so convergent paths dedupe.

### 3.13 One anchor, many keys — joining on a list-valued property

A property that holds several values is several keys, not one. If a trial lists three collaborators,
each is looked up in its own right:

```cypher
MATCH (t:ClinicalTrial)-[:COLLABORATES_WITH]->(c:CorporateEntity)
WHERE t.nctId = 'NCT01234567'
RETURN c.name, c.ultimateOwner
```

The join declares `keyField: collaborators`, and that property is a list. Blank and duplicate entries
are dropped, so a name shared by two trials is fetched once — and because `CorporateEntity` declares an
identity, both trials end up pointing at the *same* node. That is what makes counting possible: the
question "which company appears across the most trials" only has an answer if one company is one node.

### 3.14 Narrowing at the source — membership pushdown

```cypher
MATCH (s:DiseaseScope {registryQuery: 'Long COVID'})-[:HAS_TRIAL_SEARCH]->(r:TrialSearchRun)
MATCH (r)-[:RETURNED]->(t:ClinicalTrial)
WHERE t.overallStatus = 'RECRUITING' AND 'OLDER_ADULT' IN t.ageGroups
RETURN t.nctId, t.title
```

Both conditions can reach the registry, so the fetch returns the trials that match instead of every
trial for the disease. Nothing about the *result* depends on that: if the source could not apply
either filter, the same rows would come back after filtering the materialized graph, and only the
number of records fetched would differ.

Note the direction of the membership test. `'OLDER_ADULT' IN t.ageGroups` asks whether the record's
list contains a value; `t.overallStatus IN ['RECRUITING', 'COMPLETED']` asks whether the record's
value is in a list *you* wrote. They are different questions, and only the first describes a
list-valued property.

The second question has two spellings, and they push alike. `t.overallStatus = 'RECRUITING' OR
t.overallStatus = 'COMPLETED'` is the set `IN ['RECRUITING', 'COMPLETED']` written out, and it
reaches a producer declaring an `IN` rule exactly as the list does. An `OR` that mixes properties
(`t.overallStatus = 'RECRUITING' OR t.phase = 'PHASE3'`), reaches across variables, or has a
non-equality arm pushes nothing and is applied in the graph: the rows are the same, the fetch is
broad.

---

### 3.15 Attributed reporting — prose that arrives with its receipts

A realm that resolves a name against outside sources eventually wants to *say* what it found, in
prose. The moment it does, it inherits a problem no query has: a fluent sentence about who someone is
looks the same whether a source said it or the model did.

The shape that survives that is one call returning both:

```cypher
MATCH (f:PartyFamilyQuery {name: $familyName})-[:HAS_BACKER]->(b:FamilyBacker)
WITH b ORDER BY b.total DESC LIMIT $limit
OPTIONAL MATCH (c:CoverageQuery {phrase: b.donor_name})-[:HAS_READ_RESULT]->(h:SourceHit)
WITH b, collect({kind: …, title: h.title, url: h.url, text: left(h.excerpt, 700)})[0..3] AS srcs
WITH b.donor_name AS subject, srcs,
     b.donor_name + ' disclosed $' + toString(b.total) + '.' +
     reduce(acc = '', s IN srcs |
       acc + ' SOURCE, ' + s.kind + ' — ' + s.title + ' <' + s.url + '>: ' + s.text) AS line
RETURN subject,
       render(line, 'Report the facts, then who this is according to its SOURCE lines, naming each
                     source. Never assert a connection yourself; a source says it.') AS prose,
       head(collect(srcs)) AS attributions
```

Four things in that query are doing work, and each was learned by getting it wrong first.

**The evidence travels in the same row as the prose.** `render(...)` and `collect(...)` are two
aggregations over one group, so a caller cannot quote the sentence without the citations that support
it. Fetching citations in a second query looks equivalent and is not: the two can be separated, and
then every subjective statement in the prose is unsupported by construction.

**One composition per subject, not one per report.** Returning `subject` beside the aggregation makes
the reduction run once per subject. That is a correctness choice. Composing eight subjects in one
pass drifts — a synonym here, a connection there — and a single bad sentence condemns the whole
output; composing one subject at a time keeps each paragraph's world small, and a paragraph that
fails can be composed again while the others stand. It also makes coverage structural: N subjects in,
N rows out, and a missing subject is a missing row rather than a silently shorter paragraph.

**The quote is bounded.** A page excerpt can be thousands of characters; three of those per subject
exceeds what one composition call holds, and the reduction then folds its own partials and quietly
drops subjects. Cut the quote to the sentence that identifies the subject.

**The source's KIND is a value, not a footnote.** A substantial-holder notice lodged under law, a
government register and a masthead are different grades of evidence, and a reader must be able to
tell which they are being shown without opening anything. Rank by that grade before slicing, so what
survives is the strongest evidence rather than whatever the search engine ranked first.

#### Checking it

Return the same joined rows *unaggregated* from a sibling view. An aggregation consumes its input, so
that sibling is the only way to see what the composer actually read — and with it, every word of the
prose can be held against the sources for that subject: a word appearing in none of them is how a
fabrication reads. Judging per subject is stricter than judging a whole report, because a sentence
about one subject cannot then be "supported" by a page fetched for another.

What to do with a word that traces to nothing is a publishing decision, not a query one. Reporting it
beside the paragraph is honest; quietly smoothing it away is the failure the whole pattern exists to
prevent.

---

### 3.16 Statistics over a cross-section — `correlate` and `regress`

```cypher
MATCH (u:UkDistricts {set:'england-and-wales'})-[:LISTS_CRIME]->(c:DistrictCrime)
WHERE c.districtCode =~ '^[EW]0.*'
MATCH (u)-[:HAS_PAY]->(i:DistrictIncome)
WHERE i.districtCode = c.districtCode
RETURN correlate(toFloat(i.annualPay), toFloat(c.totalRate)) AS payVsCrime,
       regress([toFloat(i.annualPay), toFloat(c.population)],
               toFloat(c.totalRate), c.district) AS model
```

**Means:** "Does income track crime across every district — and which districts have more crime
than their income and population explain?"

Unlike the prose reductions, these two are **arithmetic**: no model call, and the same rows always
yield the same result. `correlate` answers "do X and Y move together" with
`{r, n, dropped, ci, detectable}` — and `detectable` is the field to honour: r = 0.23 on 8 rows
and r = 0.42 on 138 print alike, but only one is a finding, and when `detectable` is false the
honest sentence is "no detectable relationship on this sample", never the bare r.
`regress` fits the outcome against a **list** of predictors and returns the whole statistical
answer in one cell: fit quality (`r2`, `adjustedR2`), one **standardised beta per predictor** —
named readably (`imdbRating`, not `toFloat(m.imdbRating)`), ordered strongest first, so "which
matters most" reads straight off the list — and two residual lists, `abovePrediction` and
`belowPrediction`: the rows furthest above and furthest below the fit, labelled by the third
argument. The residual lists are usually the story: a fit with r² = 0.09 says income barely
explains crime and the lists name the places that break the pattern — and when one side is empty,
the divergence itself runs one way, which is a finding of its own.

Three habits keep it honest:

- **Feed it rates, not raw counts**, wherever population varies across the group — a raw count
  regression rediscovers "big places have more of everything".
- **Group for free**: `RETURN d.region, regress(…)` fits one model per region, exactly as
  `count()` would group. Small groups refuse with null rather than overfit — a fit needs
  max(k+2, 5·k) usable rows for k predictors.
- **Say "associates with", never "predicts causally"** — the fit is a description of the
  cross-section, and rows with missing operands are dropped and counted in `dropped`, so a thin
  join cannot masquerade as a strong signal.

### 3.17 Text into the graph, and one query as a pipeline — `ai.fromText`

```cypher
CALL ai.fromText($notes,
  '(t:Attendee)-[:RAISED]->(i:Issue), (t)-[:WORKS_FOR]->(a:CustomerAccount)')
  YIELD t, i, a
WITH DISTINCT i, a
MATCH (a)-[:HAS_CASE]->(c:SupportCase) WHERE c.status IN ['open', 'pending']
WITH i, relevant(c, 'the same problem as: ' + i.summary) AS tracked
UNWIND tracked AS tc
CREATE (i)-[:TRACKED_BY]->(tc)
WITH count(*) AS linked
MATCH (t2:Attendee)-[:RAISED]->(untracked:Issue)
WHERE NOT EXISTS { (untracked)-[:TRACKED_BY]->() }
RETURN untracked.summary, untracked.severity, t2.name, t2.role
```

**Means:** "From these meeting notes, what did the customer raise that we have no open ticket for?"

Four things happen in one ordinary query:

- **The notes become a graph.** `ai.fromText` reads the text into the pattern's shape. `Attendee` and
  `Issue` are realm types marked `projected: true` — nothing fetches or stores them — and their
  descriptions are what the model is shown, so "a problem, not a request or a wish" keeps "they want
  annual billing" out of `Issue`. `CustomerAccount` is a world type, so it is **resolved** through its
  spine, never created: a company the books do not know comes back as a warning, not a fake account.
- **The model judges nodes, per group.** `relevant(c, …)` keeps the cases that are the same problem as
  *this* issue — the criterion reads the grouping key — and what it keeps are the group's own nodes.
- **The query writes, and nothing is stored.** `CREATE` of a projected relationship lands in the run's
  scratch: the rest of the query sees it, no other run does, and it is gone when the run ends.
- **The label is the isolation.** `MATCH (untracked:Issue)` reads exactly what this run projected,
  because `Issue` has no stored instances.

Habits: use fresh names across stages (`tc`, `t2`, `untracked`); write only projected types; and read
the warnings — a declined personal address or an unresolved company is said, never silently empty.
See [§7.8 and §7.9 of the spec](VIRTUAL_CYPHER.md).

### 3.18 Asking the spine for a key — `canonicalize`

```cypher
MATCH (b:LagoBooks {scope:'all'})-[:HAS_INVOICE]->(i:LagoInvoice)
MATCH (a:CustomerAccount {accountKey: canonicalize(i.customerUrl, 'CustomerAccount')})
RETURN a.name, sum(i.amountDueCents) / 100.0 AS owed
```

**Means:** "What does each customer owe?", joining invoices to accounts by the customer's website.

A spine's `normalize` is the single definition of "the same account". Normalising by hand —
`split(i.customerUrl, '//')[1]` — strips the scheme and nothing else, so `https://www.Acme.com/` joins
nothing while the same company's customer record, keyed through `hub:`, joins fine: the invoices just
vanish. `canonicalize` applies the spine's own rules, the same ones `hub:` uses, so the two cannot
disagree. `canonicalize(n)` reads a node's `hub:` property; `canonicalization(v, 'Spine')` says *why*
a value is not a key (`excluded` for a freemail address, `invalid` for one with no domain). It reads
nothing: it says what the key would be, and the `MATCH` decides whether that account exists. See
[§5.4.4](VIRTUAL_CYPHER.md).

### 3.19 Ask for the result, not the steps — a goal view, then English

3.17 wrote the whole pipeline by hand. A realm that ships its stages as views lets a caller write only the
last part. The two steps, as the realm ships them:

```yaml
# views/email-steps.yml
- name: ProjectEmail
  description: The people, issues and customer accounts a customer's email states.
  params:
    email: { type: string, description: "The email, as text." }
  cypher: |
    CALL ai.fromText($email,
      '(t:Attendee)-[:RAISED]->(i:Issue), (t)-[:WORKS_FOR]->(a:CustomerAccount)')
      YIELD t
    RETURN count(t) AS projected

- name: LinkTrackedIssues
  description: Links each issue a customer raised to the open support cases that are the same problem.
  cypher: |
    MATCH (li:Issue)<-[:RAISED]-(raiser:Attendee)-[:WORKS_FOR]->(acct:CustomerAccount)-[:HAS_CASE]->(c:SupportCase)
    WHERE c.status IN ['open', 'pending']
    WITH li, relevant(c, 'the same problem as: ' + li.summary) AS tracked
    UNWIND tracked AS tc
    CREATE (li)-[:TRACKED_BY]->(tc)
    RETURN count(*) AS linked
```

with `TRACKED_BY: { to: SupportCase, many: true, description: "An open case already about this issue." }`
declared on the projected `Issue` (§7.8). Nobody declares what either view needs or makes; it is read off the
Cypher. `ProjectEmail` needs text and makes `Attendee`, `Issue`, `RAISED` and `WORKS_FOR`;
`LinkTrackedIssues` needs those and makes `TRACKED_BY`.

**The answer, as a goal view:**

```yaml
# views/untracked-issues.yml
- name: UntrackedFromEmail
  description: Issues a customer's email raises that no open support case already tracks.
  params:
    email: { type: string, description: "The customer's email, as text." }
  goal: |
    MATCH (raisedBy:Attendee)-[:RAISED]->(untracked:Issue)
    WHERE NOT EXISTS { (untracked)-[:TRACKED_BY]->() }
    RETURN untracked.summary AS issue, untracked.severity AS severity, raisedBy.name AS person
```

**Means:** "From this email, what did the customer raise that we have no open ticket for?" — and nothing
about how. The goal reads `Attendee`, `Issue`, `RAISED` and `TRACKED_BY`; the planner finds that
`TRACKED_BY` needs `LinkTrackedIssues`, which needs what `ProjectEmail` makes from the `email` text, and
compiles the two into unit `CALL {}` subqueries ahead of the goal — the query 3.17 wrote by hand. The world
pins that compiled statement beside the view, and every run executes it without planning again.

Four things to notice:

- **`NOT EXISTS` is a need.** The goal reads `TRACKED_BY` only to test its absence, and that is enough to put
  `LinkTrackedIssues` in the plan. Without it every issue would be "untracked", because nothing made the edge.
- **The cheapest route wins, and a tie is said.** Each step is costed by what it reaches — a stored read,
  an API, a model — and the planner takes the route whose costs sum least; two equally cheap routes are
  reported as a tie, never picked between.
- **The names are distinct across the plan** — `t`, `li`, `raiser`, `acct`, `tc`, `raisedBy`, `untracked` —
  because the compiled statement is one query, and the compiler refuses a clash rather than rename it.
- **The realm ships the goal alone.** `compiled:` and `plan:` are written by each world that installs the
  realm, over the steps that world has. Shipping them is a validation error. If a step changes later, the view
  is refused as stale, naming the step, until someone replans it.

**The same answer, asked in English** — over MCP, before anything runs:

```
plan({question: "what did this customer raise that has no ticket?",
      inputs: {email: {type: "text", value: "Hi — since the upgrade, exports time out…"}}})
→ {"outcome": "planned", "question": "…", "worldOnly": false,
   "goal": "MATCH (raisedBy:Attendee)-[:RAISED]->(untracked:Issue) WHERE NOT EXISTS { … } RETURN …",
   "steps": [{"from": "ProjectEmail", "adds": ["node:Attendee", "node:Issue", …], …},
             {"from": "LinkTrackedIssues", "adds": ["edge:Issue-TRACKED_BY->SupportCase"], …}],
   "compiled": "CALL { … } CALL { … } MATCH (raisedBy:Attendee)…",
   "quote": {…, "unpriced": ["ProjectEmail"]}}
```

The question costs one model call — the one that writes the goal — and the answer shows all three layers:
the English, the goal written from it, and the plan. Nothing has run. Read the steps and the quote, then run
exactly what you were shown by passing the returned `goal` as `goal` with `run: true`. Asked with no `email`,
the same question answers `needsInput` — `{type: "text", why: …}` — rather than a guess; asked "which open cases
does Acme have?", it answers from what the world holds, `worldOnly: true`, with no steps at all.

Habits: give every step a description, since English mode picks facts by them; name variables for what they
hold; and save an answer worth keeping as a goal view, so it is pinned rather than written afresh. See
[§16 of the spec](VIRTUAL_CYPHER.md#16-planning-ask-for-the-result-not-the-steps).

### 3.20 When the person's words are not the data's — `ai.terms`

```cypher
MATCH (s:DiseaseSearch {query: $q})-[r:MATCHES]->(h:DiseaseHit)
RETURN h.id AS id, h.name AS name, null AS suggestedBy
UNION
CALL ai.terms($q, 'disease names, synonyms and abbreviations', {ai: {confidence: 0.6, maxTerms: 5}})
  YIELD term
MATCH (s2:DiseaseSearch {query: term})-[:MATCHES]->(h2:DiseaseHit)
RETURN h2.id AS id, h2.name AS name, term AS suggestedBy
```

**Means:** "Find the disease someone typed as *HSV 2 vaccine*." The search index has no "HSV-2"; a model
knows it is herpes simplex virus 2, which the vocabulary files under genital herpes.

- **The model suggests, the data decides.** `ai.terms` yields words — a term, its kind, how sure the model
  is — never a disease. Each term is looked up like a typed one; a suggestion the index does not know finds
  nothing and is simply not a row. Counts are over what the lookup found.
- **Say where a row came from.** `suggestedBy` carries the term that reached it, so an app can show
  "suggested by a model: HSV-2 → genital herpes" — and the result's `AI_TERMS` note names the role,
  the input and every term, so nothing a model said passes as the data's own words.
- **The same question, the same terms.** Answers are kept per input and steering; `{ai: {fresh: true}}`
  asks again. A model that cannot be reached gives no suggestions and a `TERMS_UNAVAILABLE` warning; the
  index's own rows still answer.

Habits: put the deterministic search first and the suggestions beside it; set a `confidence` floor so
long-shot terms are never looked up; hand the call a `null` input when the search was already strong,
and it asks nothing. See [§7.10 of the spec](VIRTUAL_CYPHER.md).

---

### 3.21 Reading inside JSON text — `embabel.json.get`

Some properties hold JSON as text: a payload a source returned whole, or the arguments of a recorded tool call
([§17](VIRTUAL_CYPHER.md#17-the-activity-log--what-was-called-and-what-it-cost)). A query can read into it.

Which statements were run, and how often:

```cypher
MATCH (c:ToolCall)
WITH embabel.json.get(c.arguments, '$.cypher') AS statement, count(c) AS calls
WHERE statement IS NOT NULL
RETURN statement, calls ORDER BY calls DESC
```

**What to notice.**

- The path starts at `$` and steps by `.key`, `[0]` and `['any key']`. It names one value; there are no wildcards.
  To take one field from every item of a list, read the list and finish in Cypher:
  `[x IN embabel.json.get(t, '$.items') | x.id]`.
- **Bad text is `null`, not an error.** Stored text is often cut at a size cap, and a cut document is not JSON.
  Such a row reads `null` and the rest of the query still answers, which is why the example filters on
  `IS NOT NULL`: without it the unreadable rows are counted together under `null`.
- **Read the text once.** Each call reads its text again. When several fields are wanted, read the whole document
  into a map and step into it:

  ```cypher
  MATCH (c:ToolCall)
  WITH c, embabel.json.get(c.arguments, '$') AS args
  RETURN c.tool AS tool, args.cypher AS statement, args.params AS params
  ```

- A path the function cannot read is refused with the path to write instead: `'cypher'` is answered with
  `'$.cypher'`.

The full contract is [§18 of the spec](VIRTUAL_CYPHER.md#18-reading-json-text--embabeljsongettext-path).

### 3.22 A view that takes a set of values — list params

A view that looks up several ids, or filters by several tags, declares a list: the item type followed by `[]`.

```yaml
# views/issues-by-id.yml
- name: IssuesById
  description: The issues with the given ids, in the given states.
  params:
    ids:    { type: "string[]", description: "Issue ids." }
    states: { type: "string[]", default: [open], choices: [open, closed] }
  cypher: |
    MATCH (i:Issue)
    WHERE i.id IN $ids AND i.state IN $states
    RETURN i.id AS id, i.title AS title
```

**Means:** "Which of these issues are open, and what are they called?" The caller passes an array:

```
view_run({name: "IssuesById", params: {ids: ["A-1", "A-2"]}})
```

- **Do not take a comma-separated `string` and `split` it.** Every value is then text, a value with a comma in
  it breaks, and each caller has to know the convention.
- **To answer once per value**, start from the list: `UNWIND $years AS year MATCH (d:Doc) WHERE d.year = year
  RETURN year, count(d) AS docs`.
- A form field that can only send text sends `A-1, A-2` or `["A-1", "A-2"]`, and the view reads the same list.

The full contract is [§8.1 of the spec](VIRTUAL_CYPHER.md#81-no-new-grammar--usage-is-a-label-definition-is-metadata).

## Where to go next

- Something you wrote was rejected? [§4 of the spec](VIRTUAL_CYPHER.md#4-what-is-not-possible--and-why)
  lists every plan-time refusal and the reason for it.
- Declaring a producer or a join? [§5 The join surface](VIRTUAL_CYPHER.md#5-the-join-surface-reference).
- Asking a model to judge, group or summarise rows?
  [§7 LLM query primitives](VIRTUAL_CYPHER.md#7-llm-query-primitives--filter-rerank-and-steer-with-the-ai-namespace).
- Want the steps chosen for you, or a realm's views to be chosen as steps?
  [§16 Planning](VIRTUAL_CYPHER.md#16-planning-ask-for-the-result-not-the-steps).
