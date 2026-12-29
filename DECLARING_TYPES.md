# Declaring Types

**Spec version: 0.1.1**

Normative. New realms declare types in the `types` record of `realm.ts`. Definition fragments
may be imported and merged; see [Composing a realm](REALM_COMPOSITION.md). The host reads
the evaluated record directly, without YAML or decorator generation.

YAML and decorator declarations below describe existing legacy realms. They remain readable
under the capability-specific migration rules and receive no new YAML features. In a realm
with `realm.ts`, those legacy declarations are ignored under the [source selection rules](TYPESCRIPT_REALMS.md#source-selection-and-legacy-compatibility).
The static class-reference guarantees below apply to legacy decorators, not string references
in a `realm.ts` object. The host checks those references after evaluation.

See [Labels and composition](LABELS_AND_COMPOSITION.md) for what a label means once declared.

## TypeScript object declarations

```ts
import type { Realm } from '@embabel/realm-types'

export default {
  name: 'movie-ratings',
  version: '1.0.0',
  types: {
    MovieRating: {
      visibility: 'public',
      properties: {
        imdbId: { identity: true, description: 'The rated film id.' },
        rating: { type: 'int', validation: [{ rule: 'range', min: 1, max: 10 }] },
      },
    },
  },
} satisfies Realm
```

The record key is the label. `properties` is a record keyed by property name. A string value
is shorthand for a property's description; an object can declare `description`, `type`
(any of [the types](TYPES.md)), `identity`, `required`, `cardinality`, `validation`,
`values`, `metadata`, `annotatable`, `annotationVersion`, `unit`, `currency` and `format`
(see [Property measures](#property-measures--unit-currency-format)). `parents` names ancestor labels.
`visibility: 'internal'` corresponds to legacy `internal: true`; absent visibility is public.
Internal types are kept off the repository tool — a user does not browse or write them as entries —
and are still part of the schema and still queryable; they are not exempt from authorization.

A third value, `infrastructure`, marks a type as the realm's own working data, which is not listed for
an ordinary caller and is refused to one who names it
([VIRTUAL_CYPHER.md §15.6](VIRTUAL_CYPHER.md)). Today it is declared in a YAML type file
(`types/*.yml`); a TypeScript declaration takes `'public'` or `'internal'`.

`cardinality` names `OPTIONAL`, `ONE`, `LIST` or `SET`. It describes value multiplicity;
it does not grant write access. Complete precedence with `required` and `identity`, and
the portable `values` enumeration protocol, are not yet specified here.

### Property validation

`validation` is part of the declared property, for example
`validation: ["nonEmpty", { rule: "range", min: 1, max: 10 }]`.
A string names a rule; an object names it in `rule` and supplies its parameters. These are
property rules, separate from handler input/output JSON Schema. The host retains them with
the type declaration. Extraction enforces `oneOf` on a target property:
a record violating the declared vocabulary is dropped before persistence, as described in
[extraction](VIRTUAL_CYPHER.md#56-typed-extraction--kind-extract-lazy-entities).
Records a producer fetches are checked against these rules and `required`, and a record that breaks one is
kept and reported (§3.4c).
The complete rule vocabulary, `nonEmpty` and `range` parameter/default semantics, unknown-rule
behavior and enforcement across other write paths are not yet specified. Declaring a rule must not be presented as proof that every
write path enforces it. Authors needing a guaranteed handler boundary must also use the
[handler schema profile](README.md#captured-handler-schema-profile).

### Property measures — `unit`, `currency`, `format`

What a property's value is measured in, stated where every model that reads the property sees it.
`amountCents` and `int` do not say whether to divide by a hundred, nor which currency the cents are
in, and money in one world routinely arrives in several currencies.

```ts
properties: {
  amountCents:  { type: 'int', unit: 'cents', currency: 'currencyCode', description: 'Total incl. tax.' },
  currencyCode: { type: 'string', description: 'ISO 4217 code of the amount.' },
  vatGbp:       { type: 'decimal', currency: 'GBP' },
  issuedOn:     { type: 'string', format: 'yyyy-MM-dd' },
  energy:       { type: 'number', unit: 'kWh' },
}
```

- **`unit`** — free text naming one unit of the value: `cents`, `pence`, `kWh`, `seconds`, `percent`.
- **`currency`** — the currency of a money property, in one of two forms:
  - **per row** (the common case): the name of another property of the same type, or of a type it
    extends, that holds each row's ISO 4217 code. `currency: currencyCode`. A leading dot is allowed
    (`.currencyCode`).
  - **fixed**: a three-letter ISO 4217 code, when every row of the type is in that one currency.
    `currency: GBP`.

  The value is read as per-row when it names a property, and as a fixed code otherwise. A value that
  is neither a property nor three upper-case letters is shown to models as written, and validation
  warns about it.
- **`format`** — free text naming the textual shape of the value: `yyyy-MM-dd`, `E.164`,
  `ISO 8601 duration`.

**Requirement — never sum across currencies.** A per-row `currency` is a declaration that the
property's values are not comparable across rows with different codes. A query that totals such a
property groups by the currency property first. The host keeps the currency property in every schema
it shows beside the amount, so the grouping is always writable.

**Where a model sees them.** The query guide and the generator's schema show each declared measure on
the line under its type, whether or not the question names the property:

```
(:Invoice {invoiceId, amountCents, currencyCode, vatGbp, issuedOn})
  .amountCents (int, cents; currency in .currencyCode)
  .vatGbp (decimal, GBP)
  .issuedOn (string; format yyyy-MM-dd)
```

The declared type leads, because a unit only means something against the kind of value it qualifies.
When the question names the property, its description follows the measure on the same line. The
schema endpoints carry the same facts as `unit`, `currency` (a fixed code), `currencyProperty` (the
per-row property) and `format`, and a typed entity's TypeScript interface states them in the
property's doc comment.

These fields are also read from a legacy YAML property object, since both forms declare the same
property record, and from the legacy `metadata:` map. A first-class key wins over `metadata`.

**Keys on a property that are not read.** Validation warns about any key on a type, a property, a
producer or a view that the host does not read, with the nearest key it does read as a suggestion.
Four property-level keys realms have written were considered and are deliberately not read:

| Key | Why not | Write instead |
|-----|---------|---------------|
| `valuePattern` | It gates what a producer sends to its source, which is a producer's concern. | `valuePattern` on the producer's `pushdown` rule; `format` for the shape a model should see. |
| `default` | A record without the value reads null, which is the truth about it. A default would invent data. | `metadata: { default: … }` on an identity property, for a door's default key. |
| `examples` | Example values for an open set are prose; a closed set already has a home. | `values:` for a closed set; sample values in the description; a worked question in the type's `examples:`. |
| `dimension` | Marking an axis does not tell a model what to do with it. | Say in the description that the property is an axis to filter on, and never to sum across. |

### Periods — `validTime` and `systemTime`

*A host reads `validTime` and `systemTime` conditions. It does not yet read only the current records of a type with
`systemTime` when a query says nothing: such a query reads every version, and validation says so.*

When a record is true in the business, and when the source held it, are two different times. Two columns
do not say which they are, nor whether the end date counts.

```ts
periods: {
  validTime: { start: 'valid_from', end: 'valid_until', endIs: 'included' },
}
```

A type MAY declare periods with the meaning SQL:2011 gives them. A period includes its start and excludes
its end, and an empty end means it is still open. Where a source's end date is itself included, the type
says so (`endIs: 'included'`), and the host converts it when reading. The source's own columns keep their values.

**Valid time** is queried with ordinary conditions or the standard's period predicates:

```cypher
MATCH (p:PartyRecord) WHERE p.validTime CONTAINS date($asOf)
```

Both columns declare the same kind of moment: `type: date` for days, asked with `date(…)`, or `type: datetime` for
instants, asked with `datetime(…)`. Text written as `yyyy-MM-dd` may say `format: yyyy-MM-dd` instead. Anything else
asked of a period is refused with the form to write, never answered as a test on text. Say `required: true` on an end
the source always fills in: the host then sends the source both bounds, where an end that may be empty is tested after
the fetch. A child type inherits its nearest ancestor's periods. A rule body does not read them; compare the columns there.

**System time** needs both a start and an end. A query reads the current records unless it is run as of an
earlier moment, and the result names that moment. A source that keeps only when a record was entered has no
system time: that is an ordinary column, with an ordinary condition.

**Validation** reports a view that reads a type with a valid-time period and puts no condition on it.

**What follows the standard, and what cannot.** GQL (ISO/IEC 39075:2024) has dates, times and durations and no
periods, so SQL:2011 is the standard followed. Its `FOR SYSTEM_TIME AS OF` is a clause Cypher does not have, so
the moment is set on the view or the request. `CONTAINS` is already a Cypher operator; the other period predicates,
such as `OVERLAPS`, are functions. How the moment and those functions are written is not yet specified. The source
keeps system time, and the host reads it as given.

## Legacy declarations

The rest of this document describes the supported legacy type forms.

## 1. The two forms

Identical declarations.

```yaml
# types/movies.yml
- name: MovieRating
  properties:
    imdbId:
      identity: true
      description: "The rated film's IMDb id."
    rating:
      type: int
      description: "1–10."
```

```ts
// src/api/movies.ts
import { Entity } from "@embabel/runtime-types";
import { Id, Node, Property } from "@embabel/runtime-types/decorators";

@Node()
export class MovieRating extends Entity {
  /** The rated film's IMDb id. */
  @Id() declare imdbId: string;

  /** 1–10. */
  @Property({ type: "int" }) declare rating: number;
}
```

**Guarantee — the forms are equivalent.** A type declared either way is the same type: same
label, same identity key, same properties, same behaviour at query and dispatch time. A
realm may use both, for different types. Nothing about a consuming query or a calling model
can tell which was used.

**Guarantee — declarations do not execute.** The decorators are read when the realm is
built and are gone before any realm code runs. A decorator argument must be a literal; you
cannot compute one, and you must not rely on side effects from one.

---

## 2. Vocabulary

The decorator names are deliberately those of established object-relational mapping —
Jakarta Persistence and Spring Data Neo4j — so that an author who has mapped an object model
before does not have to learn new words for the same ideas.

| Decorator | Familiar as | Declares |
|---|---|---|
| `@Node({...})` | SDN `@Node` | the class is a node label |
| `@Id()` | JPA `@Id` | the identity key the store merges on |
| `@Property({...})` | SDN `@Property` | metadata the language cannot carry |
| `@Relationship({...})` | JPA `@ManyToOne` + `@JoinColumn` | an edge, on the side holding the key |
| `@Retrieval({...})` | — | the operation whose result binds as this type |

`@Retrieval` has no mapping-framework equivalent, because no such framework has to answer
"a model just looked this up — put it in scope so the next question can refer to it".

---

## 3. What each form expresses

### 3.1 The label

The class name is the label. `@Node()` marks the class as a declared type.

```ts
@Node({ description: "A film, keyed by IMDb id.", userAnchor: false, partial: false })
export class Movie extends Entity { /* Other members omitted. */ }
```

`description`, `userAnchor`, `partial` and `internal` mean exactly what the YAML keys of the
same name mean. Omitting `userAnchor` takes the framework default; see
`LABELS_AND_COMPOSITION.md` §2.

### 3.2 Ancestors and carried labels

Ancestors are `extends`. Capability labels are the declaration-merged interface:

```ts
@Node()
export class Trust extends Organisation { /* Other members omitted. */ }
export interface Trust extends Watchable {}
```

**Guarantee — neither is restated.** A type does not name its own parents in `@Node`; the
class hierarchy and the merged interface are the declaration. The YAML equivalent is
`parents: [Organisation]` plus carrying `Watchable`.

### 3.3 Properties

A `declare`d property is a declared property. `declare` because the value comes from the
graph, not from a constructor.

`@Property` supplies what TypeScript cannot:

```ts
@Property({ type: "int" }) declare year: number;
```

**Requirement — declare `int` where you mean `int`.** TypeScript has one numeric type; the
graph distinguishes integers from reals, and a source that returns `"1994"` is coerced
according to what you declared. A number property with no `@Property({ type })` is treated
as a real.

JSDoc on the property is its description.

**Requirement — a reference carries the name people use.** A property that holds another
record's id (`stage_id`, `user_id`, `partnerKey`) is declared together with that record's
readable name (`stageName`, `ownerName`, `partnerName`), or the type declares the edge to the
record that has it. A planner answers in the words of the question: given only `user_id: 9`
it answers "user 9" when the question wants a salesperson's name, and given a null key it
reports the stage as unknown.

**Requirement — money in the units people read, beside the units the source stores.** A
property holding an amount in minor units (`amountCents`) is declared together with the same
amount in major units (`amount`) and its `currency`, and both descriptions name the unit.
Models confuse the two in both directions: dividing a dollar figure by 100 again, or reading
cents as dollars. A pair whose names and descriptions say which is which is the cheapest
prevention.

### 3.3a Lifecycle — `lifecycle:` holds every node of a label to a curation rule

A type may declare which values of its `status` property a read admits, and which are never
returned:

```yaml
- name: Memory
  lifecycle:
    active: [ACTIVE]          # what a plain read returns — the default
    never:  [CONTRADICTED]    # known-false: not returned even when asked for by name — the default
```

**Guarantee — the rule is written into every read.** `MATCH (m:Memory)` reads only ACTIVE
memories. `MATCH (m:Memory) WHERE m.status = 'SUPERSEDED'`, or `(m:Memory {status: 'STALE'})`,
relaxes the read to anything but a `never` value: the constraint has to be on the node, in the
same clause. `WHERE m.status = 'CONTRADICTED'` answers nothing. This is the rule the platform's
`Proposition` has always been held to; a declared lifecycle holds your label the same way,
whichever source fetched the node and whether it is stored or transient.

**Guarantee — a child inherits it.** A type whose `parents:` chain reaches a type with a
lifecycle is held to the nearest one; a child that declares its own overrides it. So `DiceMemory`
under `Memory` is curated without restating anything, and so is a realm's `ZepMemory`.

**Guarantee — the declaration is the world's own.** It holds in the world whose types declare
it, and in no other; a platform-curated label (`Proposition`) keeps the platform's lifecycle and
a declaration naming it is refused and reported.

**Requirement — the property is `status`, and the node carries it.** A lifecycle is a shared
vocabulary, so there is one spelling of it; a node of a curated label with no `status` answers
nothing. `active` must name at least one value; a value may not be both `active` and `never`;
either breaks the declaration at load, naming the type.

### 3.4 Edges

An edge is declared as a **field on the side that holds the key**:

```ts
@Node()
export class MovieRating extends Entity {
  @Id() declare imdbId: string;

  /** The film this rating is OF. */
  @Relationship({ type: "OF", producer: "movieByImdbId",
                  keyField: "imdbId", recordKeyField: "imdbId" })
  declare movie: Movie;

  /** Films like this one. */
  @Relationship({ type: "SIMILAR_TO", producer: "similarMovies",
                  keyField: "title", recordKeyField: "similarTo" })
  declare similar: Movie[];
}
```

- `keyField` — the property **on this node** whose value is the fetch key.
- `recordKeyField` — the property the fetched record echoes it back in, so the edge links.
- `producer` — what fetches the target when a traversal crosses the edge.

**Guarantee — the key is one the anchor's records carry.** `keyField` must be a property the
anchor type declares, or a field one of the anchor type's own joins names as its
`recordKeyField` — a column its records are already said to carry, such as a foreign key a
type keeps out of its properties so queries follow the edge instead of returning the id. Any
other `keyField` is reported as a load problem against the declaring realm.

**Guarantee — the target is the field's type.** `Movie`, not the string `"Movie"`.

**Guarantee — cardinality is the field's arity.** `Movie` is one; `Movie[]` is many. The
YAML form says it under `relationships:` (§3.4a).

**Guarantee — the direction of declaration does not change the graph.** The YAML declares a
join under the TARGET type naming its anchor; TypeScript declares it on the ANCHOR naming
its target. Both produce the same traversable edge. Write it where it reads better.

### 3.4a Relationships — what connects to what, and how many

A join says how an edge is **fetched**. `relationships:` says what the edge **is**: its two ends, how many
an instance has, and what the type calls the other end. A type may declare one before anything supplies it.

```yaml
- name: Order
  description: A purchase.
  properties:
    id: { identity: true, description: "The order number." }
  relationships:
    PLACED:   { from: Customer, property: customer, many: false, required: true, description: "Who placed it." }
    CONTAINS: { to: OrderLine, property: lines, description: "What was bought." }
    REFERS_TO:
      - { to: Order, description: "An order this one replaces." }
      - { to: Quote, description: "The quote it came from." }
```

| Key | Meaning | Default |
|---|---|---|
| `to` / `from` | the other end. `to` when this type is the source of the edge, `from` when it is the target. Exactly one | — |
| `many` | `false`: an instance of this type has at most one | `true` |
| `required` | `true`: every instance of this type has at least one | `false` |
| `property` | what this type calls the other end; the lazily read name in a script (`await order.customer`) | none |
| `untyped` | the property of this type that holds how many of its ends the source gives no type: `0`, `1`, or `2` for more (§3.4c) | none |
| `description` | what the relationship means | must be given |

The value is one declaration, or a list where the type has the same relationship to several types. In
`realm.ts` the keys are the same.

**Guarantee — counts are read from the type that declares them.** `Order` above says an order has one
customer. It says nothing of how many orders a customer has; `Customer` may declare its own side of the same
edge, with its own count. (On a projected type `many: false` is one target per source, whichever end declares
it: VIRTUAL_CYPHER.md §7.8.)

**Guarantee — a relationship and a join never disagree in silence.** Where both describe one edge, the
declaration is refused, naming both, when the join draws the edge the other way round or gives it another
`property`. A `property` declared here names the join that supplies the edge when the join names none.

**Guarantee — unsupplied is not empty.** A relationship no join, rule or stored edge supplies loads without
complaint. A query that names it is refused, saying it is declared and that nothing supplies it. It is never
answered with no rows, which would say there are none.

**Guarantee — `many: false` is read as one.** Awaiting such a relationship in a script gives the entity or
null. If the source holds several, the read is refused with the number found; none is picked.

**All three are checked** when a query follows the edge: the type at the other end, `many: false` and `required` (§3.4c).
A break is reported and changes no row.

**Requirements**, each an error against the declaring realm. The relationship is left out and its type
still loads:

- exactly one of `to` and `from`, and a description;
- a relationship type and a `property` that are plain identifiers;
- a `property` the type does not already use for a property, a method or another relationship, and not one
  every entity answers itself (`save`, `refresh`, `discard`, `changes`, `then`, `constructor`);
- an `untyped` that names a whole-number property of the type or one above it;
- one declaration of each end of an edge;
- not a projected type at the other end: that type declares the edge, with `from:`.

A relationship to a type nothing in the world declares is left out with a warning, since the realm that
declares it may not be installed.

### 3.4b Projected types — local types `ai.fromText` creates

`projected: true` marks a type as local: created only by `ai.fromText`, never stored, backed by nothing.
Its `relationships:` are the edges `ai.fromText` may write. The YAML form and its rules are in
VIRTUAL_CYPHER.md §7.8.

### 3.4c Invariants — rules a record must keep, and what fetched records are held to

`validation` rules one property. `invariants:` names rules over several, each a function of the realm's
`functions/*.clj` that takes one record and answers true or false.

```yaml
- name: Order
  properties:
    id:        { identity: true, description: "The order number." }
    status:    { description: "Where it has got to." }
    shippedAt: { description: "When it left." }
    total:     { type: number, required: true, validation: [{ rule: range, min: 0 }], description: "What it comes to." }
  invariants:
    - { holds: shipped-has-date, message: "A shipped order has a shipping date", severity: warning }
```

```clojure
(defn shipped-has-date "A shipped order has a shipping date" [order]
  (or (not= (:status order) "shipped") (some? (:shippedAt order))))
```

| Key | Meaning | Default |
|---|---|---|
| `holds` | the function; `namespace/name` for another realm's | — |
| `message` | what the rule says, for whoever reads that a record broke it | the function's own description |
| `severity` | `violation`, `warning` or `info`. It changes how a break is described, nothing else | `violation` |
| `blocks` | whether a write that would break the rule is refused before it is sent ([below](#a-rule-that-blocks-a-write)) | `false` |
| `trial` | with `blocks`, whether it only records what it would have refused ([below](#a-rule-on-trial)) | `false` |
| `asked` | the words of the person the rule was written for, kept beside it | — |
| `implements` | the ids of the realm's [requirements](#what-a-rule-was-written-for) it was written for | none |

A bare name is short for `{ holds: name }`. A type also keeps its parents' invariants.

**Requirements**, each an error at validation: the function exists, takes one parameter, answers a boolean, and
reads only properties the type declares. It cannot follow a relationship; a rule that does is written as below.

**What is checked.** Every record a producer fetches for the type, on every run, cached or not: `required`,
each property's `type`, `cardinality` and `validation`, and the invariants. The first 10,000 records of a fetch are checked, and the
note says so when there were more.

**Guarantee — a bad record is reported, never dropped or repaired.** The query answers the same rows it would
without the rules. Its warnings carry `RULE_VIOLATED`, with each rule, how many records broke it and the first
few by identity.

**Guarantee — unknown is not broken.** Where no record of a fetch carries a property, nothing is said to break a
rule that reads it: the source may not send it. An invariant that could not be judged is reported as
`RULE_UNCHECKED`. Where some records carry the property, one that lacks it is missing it.

**An absent value breaks only `required`.** A `validation` rule holds of a property with no value, and is applied to
each element of a list.

**A reference must lead to its declared type.** Where a relationship is declared, and a query follows it through a
join from a property of one record (`keyField`) to the identity of another (`recordKeyField`), each value of that property must be the
identity of a record of the declared type. One the source has no record for is a `RULE_VIOLATED` against
the record that holds it, and the warning names the value. Its row is answered as it would be anyway.

- **It asks no source anything.** A relationship the query does not follow is not checked.
- **It is `RULE_UNCHECKED`, saying why,** when the source did not answer for every key, the request carried the
  query's own filter or a limit, the producer leaves records out (`RESTRICTED_AT_SOURCE`), another type or join could hold the
  record, or the edge was linked to records already read.
- **The producer decides what counts as the type.** The engine takes a record it returns as one of the type it was asked for. A
  source that answers any id, whatever the thing is, must be asked for that type alone (`?x a foaf:Agent`).
- **A shared identity is not a reference.** A person and a contact with one email address are not checked, nor is
  a join from a record's own identity.

**A `type` is judged after the value is read as one.** Reading is lenient (`"175 min"` is a whole number), so what breaks
the rule is a value that could not be read: `"lots"` for an `int`, `soon` for a `date`, a day alone for a `datetime`. A number
with a fraction breaks `int`. Text accepts any value, and a blank one counts as left out. A property that declares no
`type` is not judged.

**A `cardinality` of `ONE` or `OPTIONAL` is checked where it is written**, and an absent one is not. A property breaks it with two
different values in one record, or in two records of a fetch with one identity.

**How many a relationship has is checked** when a query follows it, against the records the query fetched. A relationship the
query does not follow is not mentioned, and no source is asked anything for the check.

- **`many: false` is broken by two** records of one type at the other end, however little was read. Two of different types are
  `RULE_UNCHECKED`, as two sources may each describe one thing.
- **`required: true` is broken by none**, once everything that supplies the edge from this type was asked for the record and answered
  in full. A record with nothing in the property the edge is followed by, where others of its fetch have it, is broken too.
- **It is `RULE_UNCHECKED`** when the query filtered or limited the read, a source did not answer for every key, no record of
  the fetch has the property the edge is followed by, a record came back that belongs to none of those asked for, the producer
  searches or generates, a rule of the realm concludes the edge, the edge also leads to another type and this record's does,
  or another source holds the edge from its other end.
- **A record that names one other by its identity has at most one, and is not said to lack it.** Whether that one exists is the
  reference check above.
- **Read from the other end, an edge can only show two.** A query from couriers to orders reports an order with two couriers, and
  says nothing of the rest.
- **Only records of the declared type count.** An edge the source leads to something of another type, or of none, does not
  arrive. `required` then reports the record as having none of the declared type.
- **An end of no type is not known to be of another**, and `untyped` lets the source say there is one. The rule is then
  `RULE_UNCHECKED` for the records that end would decide: `required` where no end of the declared type was found, `many: false`
  where the ends found and the ones of no type come to more than one. One customer and one node of no type keeps `required`, and
  two customers break `many: false`, whatever else there is. A record that comes without a value there is taken to have
  several. Without `untyped`, nothing tells such an end from one of another type.

```yaml
- name: Order
  properties:
    iri:       { identity: true, description: "Its IRI." }
    byUntyped: { type: int, description: "How many of its customers the source gives no type: 0, 1, or 2 for more." }
  relationships:
    BY: { to: Customer, required: true, untyped: byUntyped, description: "Who placed it." }
```

- **A shared identity counts.** A person required to have a contact, matched by email, is broken when no contact has that email.
- **An edge the world stores counts as one.** An edge only stored or concluded, which no producer supplies, is not checked.
- **A type keeps what the types above it declare**, unless it declares the same edge itself.
- **Records already stored are not checked**, only those fetched.

**Not checked against fetched records:** `values`, and a `LIST` or `SET`.

#### A rule over linked records

A rule that needs more than one record is Prolog, in the realm's `functions/*.pl`. It finds the records that **break** it,
so the type names it under `breaks`:

```yaml
  invariants:
    - breaks: overloaded
      message: "A depot holds at most four pallets"
      reads: ["(Depot)-[:HOLDS]->(Pallet)"]
```

```prolog
%! A depot holds at most four pallets
overloaded(D) :- depot(D), aggregate_all(count, holds(D, _), N), N > 4.

depot(X) :- cypher("MATCH (x:Depot) RETURN x.id", [X]).
holds(X, Y) :- cypher("MATCH (x:Depot)-[:HOLDS]->(y:Pallet) RETURN x.id, y.id", [X, Y]).
```

| Key | Meaning |
|---|---|
| `breaks` | a predicate of one argument, true of the identity of each record that breaks the rule |
| `reads` | every edge and property the rule needs, as `(Depot)-[:HOLDS]->(Pallet)`, `(Depot)<-[:STORED_AT]-(Stock)` or `Pallet.weight` |

An invariant has `holds` or `breaks`, never both, and `reads` goes with `breaks` and is required there. `message` and
`severity` are as above.

**Requirements**, each an error at validation: the file parses, the predicate exists, what it calls exists, every entry of
`reads` is in one of those forms and names a type there is, `reads` leaves out no edge or property the rule's facts are read
from (a type's identity need not be listed), and the rule changes nothing.

**A fact is read by a plain query**: `MATCH (x:Type)` or `MATCH (x:Type)-[:EDGE]->(y:Other)` (either direction), an optional
`UNWIND x.property AS v`, then `RETURN` and properties. A `WHERE`, a function or a longer pattern is an error at validation:
test and compute in the rule.

**When it is checked.** Once, after a query has fetched everything it fetches, over what it fetched.

- **It asks no source anything**, and the query answers the same rows it would without the rule.
- **A break is `RULE_VIOLATED` with the facts it rests on**: `because depot("d1"), holds("d1", "p1"), …`, for the first record named.
- **A record is judged only when everything the rule needs was read in full**, from it and from each record it leads to.
  Otherwise the rule is `RULE_UNCHECKED` for that record: the query filtered or limited what was fetched, or asked only whether
  there is any; a source did not answer for every key, or could not compute a property; the query followed only some of the
  edges, or only to a narrower type; or no record carried a property. A rule that follows one edge
  repeatedly needs every record on the way read to its last. The warning says what was not read.
- **An edge may be read from either end.** A rule on `Payment` that reads `(Payment)-[:FROM]->(Account)` is also asked by a query that
  goes from accounts to their payments. It is judged there when `Account` declares the join from a payment by a property that holds the account's identity
  (`keyField: account`, `recordKeyField: id`), as a payment then has that account and no other. Without that join it is `RULE_UNCHECKED`:
  an account's payments do not say what else a payment is paid from.
- **A rule that cannot run, or fails, never costs the query its answer.** Its records are `RULE_UNCHECKED`.
- **A rule none of whose edges the query followed, from either end, is not mentioned.** Reading depots alone says nothing about their pallets.
- **An edge leads only to records of its declared type.** A value the source gives no type, or another, is not counted.

**A script may ask the same rules.** Where a deployment offers Prolog in code mode, which it does only when it names
`prolog` among its code mode languages, a script uses the rules of every installed realm by name: `?- overloaded(D).`

- **A `%!` comment is what a script's author is shown**, with the rule it stands above: `overloaded(D): A depot holds at most four pallets`.
  A comment that already begins with a rule of the file, as in `%! overloaded(Depot): …`, is shown as written. A rule with no such comment works, and is not listed.
- **A script may add facts to a realm's rules, and no rules.** A rule of its own needs another name.
- **Two realms may define one name.** The engine runs each realm's rules apart. A script that rests on that name is refused, naming both realms.
- **It reads what its queries read**, over sources as any query is, so it may ask of records no other query has fetched.

#### A rule that blocks a write

A rule marked `blocks: true` is judged before a write is sent, over the record as the write would leave it. The type says
which of the realm's operations write it:

```yaml
- name: Payment
  properties:
    id:      { identity: true, description: "The payment's number." }
    account: { description: "The account it is paid from." }
    amount:  { type: number, description: "How much." }
  invariants:
    - breaks: too_large
      message: "No payment may be over 20% of its account's balance"
      reads: ["(Payment)-[:FROM]->(Account)", "Payment.amount", "Account.balance"]
      blocks: true
  persist:
    create:
      operation: bank.createPayment
      fields: { account: body.account, amount: body.amount }
    update:
      operation: bank.updatePayment
      identity: { paymentId: $id }
      fields: { amount: body.amount }
```

```prolog
too_large(P) :- paid_from(P, A), amount(P, X), balance(A, B), X > 0.2 * B.

paid_from(P, A) :- cypher("MATCH (p:Payment)-[:FROM]->(a:Account) RETURN p.id, a.id", [P, A]).
amount(P, X) :- cypher("MATCH (p:Payment) RETURN p.id, p.amount", [P, X]).
balance(A, B) :- cypher("MATCH (a:Account) RETURN a.id, a.balance", [A, B]).
```

A payment of 3,000 from an account holding 10,000 is answered:

```
Not sent: this change would break a rule of this world. Nothing was changed.
A new Payment, setting account 'a1' (argument `body.account`); amount 3000 (argument `body.amount`):
- Broken: No payment may be over 20% of its account's balance. Decided by: paid_from("(new)", a1), amount("(new)", 3000), balance(a1, 10000).
The same call will be refused again until one of these changes: Account.balance, Payment.amount. Approval does not lift a rule.
```

Every rule that stands against the call is named, and for an update each value the call replaces, where judging read it.

| Key under `persist` | Meaning |
|---|---|
| `create.operation`, `update.operation` | `<api>.<operationId>`, a write operation the realm declares |
| `create.fields`, `update.fields` | each property the operation sets, and the argument its value is sent in |
| `update.identity` | the argument that says which record changes, as `$property`. `create` has none |

- **Nothing is sent**, and the answer goes to whoever made the call: a model, a script, an app or a person. Nobody is asked to approve it.
- **It holds for every caller**, and no caller and no approval can lift it. Only the world's own settings can ([below](#whether-rules-are-run)). Where a write also needs a person's approval, the rule
  is judged first, and again when the approved write is sent.
- **What the rule reads is read from its source at that moment**, never from a cache. A stored record is judged with the call's
  values in place of its own.
- **A rule that cannot be judged refuses the write**, and says what could not be read: a source did not answer in full, a value the
  rule reads is missing, the record, or one it names by identity, cannot be found, it reaches more than 1,000 records, the rule cannot run, or it gave no answer in the time
  rules have. One rule that cannot be judged does not keep another from being judged and reported. A function over one
  record is given a missing value and decides for itself.
- **An update is judged by the rules that read something it changes.** Correcting the note on a payment that is already too large is allowed.
- **A realm's handler** gets an error whose `code` is `RULE_BROKEN` or `RULE_UNCHECKED`. Its message carries the rule and what
  the call set, and not the facts or the values it would replace. A consumer that lets `RULE_UNCHECKED` reach the host is handed the event again later.
- **A fetched record that breaks the rule is reported** as above, whether or not the rule blocks.

**What the source must offer.** A record that is updated must be readable by its identity: a join to its type with
`materializedKeyField`. A new record's links are found from the property each join is made by.

**What it costs.** Each write it judges waits for its reads: one for each edge the rule follows, however many records that leads
to, and one for the stored record on an update. A write no rule judges reads nothing.

**What it does not cover.** A rule belongs to the type it is written on: moving a pallet is not judged by a rule on `Depot`, so write that one
on `Pallet`, or as [a rule over a total](#a-rule-over-a-total), which is judged for both. A property the mapping leaves out is not judged, nor is an operation no type maps, nor a change made in the source
itself. Two writes sent at once are each judged without the other, so a limit the source must never pass is the source's to enforce.

#### A rule over a total

What an account's payments come to together is a question about every one of them, and an account may have a million. A rule
like that is written in Cypher, on the type that owns the group, and its source is asked for the total and not for the records:

```yaml
- name: Account
  properties:
    id:      { identity: true, description: "The account's number." }
    balance: { type: number, description: "What it holds." }
  virtualJoins:
    - { anchorLabel: AccountQuery, relationship: FOUND, keyField: id, recordKeyField: id, materializedKeyField: id, producer: accounts }
  invariants:
    - name: overdrawn
      cypher: |
        MATCH (a:Account)<-[:FROM]-(p:Payment)
        WHERE p.status = 'posted'
        WITH a, sum(p.amount) AS paid
        WHERE paid > a.balance
        RETURN a.id
      message: "An account cannot pay out more than it holds"
      blocks: true
```

The query finds the accounts that **break** the rule. A payment that would is answered:

```
- Broken: An account cannot pay out more than it holds. Decided by: Account a1 would have paid 11500, up from 8500; balance 10000.
```

| Key | Meaning | Default |
|---|---|---|
| `cypher` | the query | — |
| `name` | what the rule is called. Required with `cypher` | — |
| `blocks` | must be `true` | — |
| `atMost` | how many records may be read to total them, 1 to 1,000, where the source cannot total | none: such a source is refused |

**The query has one form**: one relationship between the type and the records counted; optionally a `WHERE` that compares those records' properties
with literals (`=`, `<>`, `<`, `<=`, `>`, `>=`, `IN`), joined by `AND`; a `WITH` that carries the type and one or more
`sum(p.property)` or `count(p)`; a `WHERE` over those totals and the type's own properties, with arithmetic, `AND`, `OR` and `NOT`; and a
`RETURN` of the type's identity. `max`, `min` and longer paths are refused. For an average, hold a sum against a count.

**When it is judged.** On a write that makes one of the records counted, or changes a property the rule reads or the one that says whose it is;
and on a write to the owner that changes a property the rule reads, such as a lowered `balance`. A payment moved from one account to
another is judged for both.

It is not run over what a query fetches, which is seldom all of a group.

**Guarantee — the total is the one the write would leave.** The source is asked for the total as it is at that moment, never from
a cache. What the stored record contributed is taken out and what the new one would contribute is put in, each only if the `WHERE` keeps it.

- **An owner with none of the records has a total of zero.**
- **It is `RULE_UNCHECKED`** when a value it sums or compares is missing or no number, when the owner the record names cannot be found, when there
  are more than `atMost` records, or when the source gives no total for an owner the stored record is counted in.
- **Two writes sent at once** are each judged without the other, as with any rule.

**What the source must offer**, each an error at validation that says what to declare:

| Need | Declaration |
|---|---|
| the total | an entry in the producer's [`aggregates:`](VIRTUAL_CYPHER.md) for each `sum` and `count`. `sql`, `remote` and `api` producers may have them; for an API the entry names the operation that answers it |
| the filter | each property in the first `WHERE` in the producer's `pushdown:` |
| the owner, if the rule reads a property of it | a join that looks it up by the key its records hold, with `materializedKeyField` |

Without the first two every record would be read to total them on each write, so the rule is refused unless it says with `atMost` how many that
may be. Use `atMost` only where no owner has many. For a source that cannot total and owners that have many, save the query as a view and hold it
with an agent's `duties:`, which looks for broken records on a schedule and blocks nothing.

**What it costs**: a write waits for one read for each total, up to two that look the owner up, and on an update one for the stored record. That is
the same however many records are counted.

**Which language for which rule.** One record: `holds:`. A few linked records: `breaks:`. A total or count over a group that can grow: `cypher:`.

#### Rules on a type another realm declares

A realm may add rules to a type it does not own. An entry with only the type's `name` and `invariants:` (and a `description`, if you like) does that and
nothing else, so a realm may hold nothing but rules:

```
bank-policy/
├── realm.yml
├── types/rules.yml
└── functions/checks.pl
```

```yaml
# types/rules.yml: Payment is the bank realm's
- name: Payment
  invariants:
    - breaks: too_large
      message: "No payment may be over 20% of its account's balance"
      reads: ["(Payment)-[:FROM]->(Account)", "Payment.amount", "Account.balance"]
      blocks: true
      trial: true
```

The functions a rule names are its own realm's, in `functions/`. A person's own rules go the same way, in a realm kept in their world.

- **Rules add up.** A type keeps every rule written on it, whoever wrote it, and each is judged. A realm cannot remove or loosen another's.
- **Nothing else of the type changes**: not its properties, its visibility, how it is saved or which realm owns it.
- **Each rule is its own realm's.** Two realms may each have a `too_large` on `Payment`. A refusal names the rule and the realm it is from, and so do
  `ConfigRule` and `RuleCheck`.
- **It blocks writes made through any realm of the world**, and of no other world.
- **It needs what any rule needs.** To block, the type's own realm must say how it is saved, with `persist`; for a rule over a total, its producer must be able to total.

**Requirement**: the type is declared by a realm of the world, or by the world. If not, it is an error at validation, and a loading problem of the realm that
wrote the rule; no type is made of it. Say which realm yours needs with `requires:` in `realm.yml`.

#### A rule on trial

`trial: true` beside `blocks: true` tries a rule on real writes before it can refuse one:

- **Every write it judges is sent**, and what it found is a `RuleCheck` whose `mode` is `trial`. A break has the `action` `observed`.
- **It cannot get in the way of a rule that is not on trial.** It is judged after those, in what is left of the time rules have, so one that hangs, fails or
  cannot be judged refuses nothing. A write another rule refuses is not put to it.
- **The write does wait for it**, within that same time.
- **Over fetched records it is like any other rule**: a break is in the answer's warnings.

What it would have refused:

```cypher
MATCH (c:RuleCheck) WHERE c.mode = 'trial' AND c.outcome <> 'held'
RETURN c.realm AS realm, c.rule AS rule, c.outcome AS outcome, c.change AS change, c.because AS because ORDER BY c.at DESC
```

**The world's owner decides**, whatever the realm declares, and without editing it: `PUT /api/v1/config/rules/trial` with `{ "rule": "<key>", "trial": false }` lets
the rule refuse, `true` puts it on trial, and `null` goes back to what its realm declares. The `key` is the one `ConfigRule` gives. It takes effect on the next write.

#### Trying a rule

`rule_check` runs one rule of a realm, a draft or an installed one, on records you make up. Take what each example should decide from the words of whoever
wants the rule, not from the rule:

```json
[
  { "name": "just over a fifth", "breaks": ["p1"],
    "records": { "Account": [{ "id": "a1", "balance": 10000 }], "Payment": [{ "id": "p1", "account": "a1", "amount": 2001 }] } },
  { "name": "exactly a fifth", "breaks": [],
    "records": { "Account": [{ "id": "a1", "balance": 10000 }], "Payment": [{ "id": "p1", "account": "a1", "amount": 2000 }] } }
]
```

Records are linked wherever the two properties a join names hold one value, as `Payment.account` and `Account.id` do here. Add any other link as `"links": ["(p1)-[:FROM]->(a1)"]`.

It answers, for each example, the records that break the rule, why, and whether those are the ones in `breaks`. It is `ok` only when:

- the realm validates, so nothing would stop the rule being run, or a rule that `blocks` being enforced;
- every example came out as expected;
- some record breaks the rule and some record keeps it; and
- a rule that follows a relationship has an example linked by it.

Once it is `ok` it also says how many of the world's own records break the rule, and names a few. For a rule about one record that is of the first 1,000. Where they cannot be read in full it
says so and gives no number. It changes nothing.

#### Asking what rules there are

Every rule of the world's realms is a `ConfigRule`, whatever it is written in, and anyone may ask for their own world's:

```cypher
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(r:ConfigRule)
RETURN r.realm, r.type, r.name, r.language, r.says, r.blocks, r.trial
```

| Property | What it holds |
|---|---|
| `key` | what tells it from every other rule, such as `prolog:bank-policy/Payment/too_large` |
| `name`, `realm` | the function, predicate, rule set or `name:`, and the realm that declares it (`world` for the world's own) |
| `language` | `lisp` (a `holds:`), `prolog` (a `breaks:`) or `cypher` (a rule over a total, or a rule set in `rules/`). More may be added: do not take these for all there will be |
| `kind` | `check`, or `derivation` for a rule set |
| `type`, `types` | the type whose records it checks, and with it those below it, or the label or relationship it derives (`types` is then empty) |
| `asked` | the words of the person it was written for, where they were kept |
| `implements` | the keys of the [requirements](#what-a-rule-was-written-for) it was written for |
| `says`, `severity`, `blocks`, `trial` | its words, how much a break matters, whether it blocks a write, and whether it is on [trial](#a-rule-on-trial), by the world's own setting where there is one |
| `reads` | what it reads: properties and relationships for a check, labels for a rule set |
| `code`, `file`, `line` | its text, and where that is. `file` and `line` are absent for a rule set. `source` is the same as `code` |
| `status`, `problem` | `ready`, or `refused` with why it cannot run |

A rule that touches a type withheld from the caller has no row. What the rules found when they ran is `RuleCheck`
([the activity log](VIRTUAL_CYPHER.md#17-the-activity-log--what-was-called-and-what-it-cost)).

#### What a rule was written for

A requirement is one thing somebody asked for, in the words they asked in. A realm lists its requirements in the YAML files of
`requirements/`, and a rule names those it was written for under `implements`:

```yaml
# requirements/policy.yml
- id: payment-limit
  text: No payment may be over 20% of the balance of the account it is from
  kind: constraint
  source: { document: ontology/source/policy.ttl, ref: "2.1" }
```

```yaml
invariants:
  - { breaks: too_large, reads: ["(Payment)-[:FROM]->(Account)", Payment.amount, Account.balance], implements: [payment-limit] }
```

| Key | Meaning | Default |
|---|---|---|
| `id` | what tells it from the realm's others. Where the source has an id of its own, use it, so that reading the source again finds the same requirement | required |
| `text` | what was asked for, as it was said | required |
| `kind` | `constraint`, something that must hold of the data; `statement`, something that must be so, as it was said and not yet sorted; `outcome`, a result to be measured; or `question`, something left open | `constraint` |
| `source` | `document`, where it was stated; `ref`, how that document names it: an IRI, a number or a heading; and `section`, the id of the section it is in (below) | absent for one that was only said |
| `issues` | the issues and pull requests it is [worked on in](#where-it-is-worked-on) | none |
| `needs` | the kinds of part it takes to carry it out, of `rule`, `view`, `action`, `app`, `type`, `verb` and `skill` | any one will do |

One requirement may need several rules, and one rule may serve several requirements. A requirement nothing names is kept: it was asked for, and
nothing carries it out yet. An `implements` that names no requirement of the rule's own realm is an error at validation. An entry that
cannot be read, or that repeats an id, is left out and reported; the rest of its file is read.

A Spec Kit or OpenSpec specification can be [imported](OPEN_STANDARDS.md#8-requirements-documents-spec-kit-openspec-kiro-and-decision-records) as requirements.

A rule with `asked` and no `implements` needs no file: its words are a requirement of their own, under the rule's key.

These are not the realms a realm needs, which are its [`requires`](REALM_REQUIREMENTS.md).

##### What the rest of a realm was made for

Views, actions, apps, types, verbs and skills say what they were made for in the YAML files of `requirements/traces/`:

```yaml
# requirements/traces/billing.yml
- { view: overdue-invoices, implements: [billing/FR-004] }
- { action: chase-late-payers, implements: [billing/FR-005@3f0c91aa] }
- { action: rotate-logs, because: "The disk fills without it" }
```

An entry names **one** part, by the name its declaration gives it, under `view`, `action`, `app`, `type`, `verb` or `skill`. It says what the
part was made for (`implements`, requirements of the same realm), or why it is there although nobody asked for it (`because`), or both. A
scheduled job is its action. A rule keeps its own `implements` and is not named here.

**A link may be pinned to the words it was made against**, in a trace or on a rule: `<id>@<wording>`, where the wording is the requirement's
`wording` in a query. When the requirement's text changes, other than in its spacing, so does its wording, and every link pinned to the old one is **out of date** until
somebody has checked the part and pinned it again. Validation warns of each, with the new text and the pin to write. A link with no wording
is never known to be out of date.

A link to a requirement the realm does not have is an error at validation. A trace of a view or a type that is not declared is a warning.

##### The document, section by section

The YAML files of `requirements/sections/` hold the documents themselves, divided at their headings, whether or not a section asks for
anything. An [import](OPEN_STANDARDS.md#8-requirements-documents-spec-kit-openspec-kiro-and-decision-records) writes them:

```yaml
- { id: billing, title: Billing, level: 0, document: requirements/source/billing.md }
- { id: billing/late-payment, title: Late payment, level: 2, parent: billing, document: requirements/source/billing.md, text: "…" }
```

`level` 0 is the document; `text` is a section's own words, without those of the sections in it.

##### How a requirement is met, what there is to do, and what is proposed

Three more folders of `requirements/` hold what a specification says around its requirements. Each file is a list, and an importer writes
them ([open standards](OPEN_STANDARDS.md#8-requirements-documents-spec-kit-openspec-kiro-and-decision-records)); they may be written by hand too.

```yaml
# requirements/criteria/billing.yml: what must be seen for a requirement to be met
- { id: refund-window/late, requirement: refund-window, title: Late, text: "WHEN a refund is asked for on day 31 THEN it is refused" }

# requirements/tasks/billing.yml: what there is to do for one
- { id: refunds/task-1, title: Check the date, done: true, implements: [refund-window], files: [src/refunds.ts] }
- { id: refunds/task-1.1, title: Test day 31, parent: refunds/task-1, checks: [refund-window/late] }

# requirements/changes/billing.yml: what somebody would have changed, and is not in force
- id: longer-refunds
  why: Customers in the country get their parcels late
  proposes:
    - { modify: refund-window, text: Refunds are asked for within 45 days }
    - { add: refund-notice, text: The window is printed on the receipt }
```

A proposal is one of `add`, `modify`, `remove` or `rename` (with `to:`). `optional: true` marks a task its plan can do without, and `change:`
the change a task is for.

`document:` and `section:` say where any of these is stated, as they do for a requirement.

**Whatever names a requirement may name one of its criteria**: a rule's `implements`, a trace's and a task's, with or without `@wording`.
What is made for a criterion is made for its requirement too, and is out of date when the criterion is reworded. A criterion, task,
change or decision that names what the realm does not have is a warning when the realm is checked.

##### Examples a criterion is tested on

A criterion may have `examples`: made-up records, and which of them go against the requirement. They are tried on the rules made for it, so a
requirement that a rule carries out can be **tested**, by examples that somebody can check without reading the rule.

```yaml
# requirements/criteria/payments.yml
- id: limit/over
  requirement: limit
  text: A payment of more than 20% of the balance breaks the limit, and one of exactly 20% does not
  examples:
    - name: just over
      records: { Account: [{ id: a1, balance: 1000 }], Payment: [{ id: p1, account: a1, amount: 201 }] }
      breaks: [p1]
      agreed: { by: the finance lead, date: 2026-06-01, of: 5b1f0c2e }
    - name: exactly 20%
      records: { Account: [{ id: a1, balance: 1000 }], Payment: [{ id: p1, account: a1, amount: 200 }] }
      breaks: []
```

| Field | What it says |
|---|---|
| `name` | what it shows; no two of a criterion are alike |
| `records` | by type, each with the properties that matter; at most 200. Records are linked by the properties their types join on |
| `links` | links that no property makes, as `"(p1)-[:FROM]->(a1)"` |
| `breaks` | the ids that go against the requirement; `[]` when all are as they should be. Required |
| `agreed` | who said that it is right (`by`), which day (`date`), and the example's `wording` that day (`of`). Absent while nobody has |

An example is tried on every rule whose `implements` names the criterion or its requirement; a rule that names only another criterion is not asked.
It **passes** when those rules find exactly the ids in `breaks`, and **fails** when they do not. It is **untried** when no rule is made for it, so what a view, action or app
carries out is not tested by examples yet, and when it cannot be tried as it is written. The examples of a realm have 20 seconds between them, and those not reached are untried.

A requirement is `tested` when each of its criteria has examples and all of them pass, `failing` when one fails, and `untested` otherwise. That is
true of the examples and proves nothing of other records.

**An example is somebody's reading of the words until a person agrees to it.** `notAgreed` counts those nobody has agreed to. An agreement is `of` one wording: change the
example, or the criterion's text, and it is no longer agreed to. Nothing is stopped for want of one. The appliance does not check who wrote `agreed`: write it only when that person has said so.

Validating or installing the realm warns of each example that fails or cannot be tried, and says why; it stops neither. In a query the results are of the rules and requirements in force. They are worked out
after a change, when first asked for, and until then each example is `untried`, with a `problem` that says so. A query of the world's own records does not run them.

##### What was decided

A decision says why something is the way it is: what led to it, what was decided, and what was turned down. It is read from
`requirements/decisions/`, written by hand or imported from [decision records](OPEN_STANDARDS.md#8-requirements-documents-spec-kit-openspec-kiro-and-decision-records).

```yaml
# requirements/decisions/refunds.yml
- id: adr/0007-refunds
  title: Refunds wait for a person
  status: accepted                      # proposed, accepted, rejected, deprecated or superseded
  date: 2026-05-31
  by: [finance]
  context: A refund cannot be undone.
  decided: A person approves each refund.
  rejected: "Refunding at once: nobody could stop one."
  consequences: Refunds are slower.
  serves: [refund-window]               # the requirements it was taken for
  upholds: [refund-approval]            # of requirements that cannot all be met, the ones that prevail
  overrules: [refund-at-once]           # and the ones that give way
  replaces: [adr/0002-refund-at-once]   # an earlier decision
```

`id` and `decided` are required. `considered` holds the options looked at where the record does not say which were rejected, and
`amendments` what was changed later. A decision that `overrules` says what it `upholds`.

**Whatever names a requirement may name a decision**: a view made because of one has `implements: [adr/0007-refunds]` in its trace, and a rule
names it in the same place. With `@wording`, the link is out of date once what was decided, or an amendment, is reworded. The links to
requirements may be pinned too, and the decision is then `outdated` when one is reworded. A decision serves a requirement; what is made for the decision is
not taken to carry out the requirement, so name both where it does.

**A decision is in force** when its `status` is `accepted` and no accepted decision replaces it. A conflict between requirements is not found by the
appliance: a decision records how somebody settled it.

##### Where it is worked on

A requirement, criterion, task, change or decision may list the `issues` and pull requests it is worked on in:

```yaml
- id: refund-window
  text: Refunds are asked for within 30 days
  issues: ["acme/shop#123", "https://github.com/acme/shop/pull/130", "SHOP-77"]
```

| Written | Is the issue |
|---|---|
| `acme/shop#123`, or the address of its page on GitHub | `github.com/acme/shop#123` |
| `gitlab.example.com/acme/shop#123`, or the address of an issue or merge request there | `gitlab.example.com/acme/shop#123` |
| `SHOP-123` | `SHOP-123`, the tracker's own key |

A query sees the second column, in lower case but for a tracker's key, so the same issue is the same text however it was written. `#123` alone
does not say which repository, and an entry that has one is left out and reported.

The link from a requirement to code is a commit that names the same issue, so it is as good as the commit messages are. Nothing checks that the
issue exists.

##### Asking what was asked for

Each requirement is a `SpecRequirement`, and by its kind a `SpecConstraint`, `SpecStatement`, `SpecOutcome` or `SpecQuestion`, with `key` (`<realm>/<id>`), `id`, `text`, `kind`, `realm`,
`document`, `ref`, `section`, `wording`, `needs`, `missing` (what it needs and has not got), `implementedBy` (such as `view overdue-invoices`), `tested` and `notAgreed`.

Everything a world is made of is a `ConfigPart`: a `ConfigView`, `ConfigAction`, `ConfigApp`, `ConfigType`, `ConfigVerb`, `ConfigSkill` or
`ConfigRule`. Each has `name`, `implements` (the keys of requirements), `outdated` (those reworded since), `because`, and where and how it is written:

| Property | What it holds |
|---|---|
| `realm` | the realm it is of, or `world` for the world's own |
| `file`, `line` | the file that declares it, from the realm's folder, and the line it starts on |
| `code` | its own text as written: a view's entry with its Cypher, a type's or verb's entry, the program an action names as its `module`, a skill's file, a rule |

`code` is absent for an app, whose page is at its `url`, and `file`, `line` and `code` are absent for a part that no file of `views/`, `types/`, `actions/`,
`skills/` or `apps/` declares by name, such as one written in the realm's `realm.ts`. `code` is also absent, though `file` is not, when the text names a type or view
the caller is not told of.

```cypher
// The code behind a requirement
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(p:ConfigPart) WHERE 'billing/refund-window' IN p.implements
RETURN labels(p) AS kind, p.name AS name, p.file AS file, p.line AS line, p.code AS code
```

```cypher
// What was asked for and is not there yet
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(q:SpecRequirement) WHERE size(q.implementedBy) = 0 OR size(q.missing) > 0
RETURN q.id AS id, q.text AS asked, q.missing AS missing
```

```cypher
// What is there and nobody can explain
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(p:ConfigPart) WHERE size(p.implements) = 0 AND p.because IS NULL
RETURN labels(p) AS kind, p.name AS name
```

```cypher
// Why a view is there, in the words of the document
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(v:ConfigView {name: 'overdue-invoices'})-[:IMPLEMENTS]->(q:SpecRequirement)-[:STATED_IN]->(s:SpecSection)
RETURN q.text AS asked, s.title AS section, s.text AS words
```

##### Asking how a world is made

A world's own schema is records too, joined to its parts, so one query goes from a type to the rules that read it and on to what they were
written for:

| From | Relationship | To |
|---|---|---|
| `ConfigType` | `HAS_PROPERTY` | `ConfigProperty`: `key` (`Payment.amount`), `name`, `type`, `valueType`, `description`, `identity`, `required`, `many`, `values` |
| `ConfigType` | `HAS_RELATIONSHIP` | `ConfigRelationship`: `key` (`(Payment)-[:FROM]->(Account)`), `name`, `from`, `to`, `description`, `producers`, `many`, `required` |
| `ConfigRelationship` | `POINTS_TO` | the `ConfigType` at its end |
| `ConfigRelationship` | `FETCHED_BY` | each `ConfigProducer` that gets those records; none when they are only stored |
| `ConfigType` | `EXTENDS` | every `ConfigType` above it, near and far; its own `parents` names the nearest |
| `ConfigType` | `HAS_METHOD` | `ConfigVerb`: `key` (`Payment.hold`) |
| `ConfigVerb` | `HAS_PARAMETER` | `ConfigParameter`: `key` (`Payment.hold.reason`), `name`, `method`, `valueType`, `optional`, `position` |
| `ConfigVerb` | `RETURNS` | each `ConfigType` its result names |
| `ConfigView`, `ConfigAction`, `ConfigApp`, `ConfigVerb`, `ConfigRule` | `READS` | the `ConfigType`, `ConfigProperty` and `ConfigRelationship` it reads |
| the same | `USES` | each `ConfigView` it is written over |

All of the first kind are `(me:AssistantUser)-[:HAS_CONFIG]->` as well, and each has `realm`. Two types may have a method of one name: `key` tells
them apart, and `name` does not.

A property, relationship or method is of the type that declares it. What a type has from one above it is that one's, and one `EXTENDS` finds it. `many`
and `required` on a relationship are absent when the type it starts at does not declare them.

`system` on a `ConfigType` says that the host brings it to every world: `AssistantUser`, `Person` and `Organization`, for instance, and these types
too, so the schema describes itself. Those that are not declared in a file have their plain properties, and `(AssistantUser)-[:MADE_PAYMENT]->(Payment)` is a
relationship like any other: it says how the world comes by payments.

**What a part reads is what its text shows.** For a view that is its Cypher, for a rule its `reads:` and its type, and for an app, action or method the Cypher
and the calls to views written out in its source, with the views an app's manifest requires. It has a part's `touches` (the names and keys `READS`
leads to) and `views` (the names `USES` leads to). A query that is put together as the program runs, or passed through a function, is not found, so an empty `touches` on an app,
action or method means that nothing could be told, not that it reads nothing. What a view it uses reads is that view's.

What the caller is not told of is in none of this: a type withheld from them has no properties or methods here, no relationship leads to or from it,
and no part says it reads it.

```cypher
// What would a change to an account's balance affect, and what was each of those made for?
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(r:ConfigRule)-[:READS]->(b:ConfigProperty {key: 'Account.balance'})
RETURN r.realm AS realm, r.name AS rule, r.implements AS requirements
```

```cypher
// How the types realms declare connect
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(t:ConfigType)-[:HAS_RELATIONSHIP]->(r:ConfigRelationship) WHERE NOT t.system
RETURN r.key AS relationship, r.producers AS fetched_by, r.realm AS realm ORDER BY relationship
```

**Everything a document was found to say is a `SpecElement`**, whatever its format: a requirement, `SpecCriterion`, `SpecTask`, `SpecChange`, `SpecProposal` or
`SpecDecision`. Each has `element` (which it is, such as `'criterion'`), `title`, `document`, `section` and `issues`, a list that is empty where
none is named. A proposal has its change's.

```cypher
// What asked for the work in pull request 123 of acme/shop?
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(e:SpecElement) WHERE 'github.com/acme/shop#123' IN e.issues
RETURN e.element AS element, e.id AS id, e.title AS title
```

```cypher
// What elements does each document have, whatever its format?
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(d:SpecDocument)-[:HAS_ELEMENT]->(e:SpecElement)
RETURN d.title AS document, e.element AS element, count(e) AS how_many ORDER BY document, element
```

A `SpecSection` has `key`, `title`, `level`, `order`, `parent`, `document`, `text` and `states`, the keys of the elements stated in it, so
`size(s.states) = 0` finds the passages nothing was taken from. A change and a decision are the whole of their document, and so are stated in its first section. `(:SpecSection)-[:HAS_SECTION]->(:SpecSection)` goes down the document.
Hop `IMPLEMENTS` from the kind of part (`ConfigView`), not from `ConfigPart`.

| From | Edge | To |
|---|---|---|
| any `SpecElement`, `SpecSection` | `IN_DOCUMENT` | `SpecDocument` (`title`, `document`, and `requirements`, how many it states) |
| any `SpecElement` | `STATED_IN` | `SpecSection` |
| `SpecDocument`, `SpecSection` | `HAS_ELEMENT` | any `SpecElement` |
| a requirement | `HAS_CRITERION` | `SpecCriterion` (`title`, `text`, `requirement`, `implementedBy`, `tested`, `wording`) |
| `SpecCriterion` | `HAS_EXAMPLE` | `SpecExample` (`name`, `criterion`, `requirement`, `records` as JSON, `breaks`, `broken`, `outcome`, `problem`, `agreed`, `agreedBy`, `agreedOn`, `wording`) |
| `SpecTask` | `IMPLEMENTS`, `CHECKS` | a requirement, `SpecCriterion` |
| `SpecTask`, `SpecChange` | `HAS_TASK` | `SpecTask` (`title`, `done`, `optional`, `files`, `implements`, `checks`) |
| `SpecChange` (`title`, `why`) | `PROPOSES` | `SpecProposal` (`action`, `text`, `requirement`, `to`) |
| `SpecProposal` | `CHANGES` | the requirement as it is now; none for one to be added |
| `SpecDecision` (as above, with `replacedBy`, `implementedBy`, `outdated` and `wording`) | `SERVES`, `UPHOLDS`, `OVERRULES` | a requirement |
| `SpecDecision` | `REPLACES` | `SpecDecision` |
| a kind of part, `ConfigRule`, `SpecTask` | `IMPLEMENTS` | `SpecDecision` |

```cypher
// Why is the view overdue-invoices the way it is, and what was rejected?
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(d:SpecDecision) WHERE 'view overdue-invoices' IN d.implementedBy
RETURN d.title AS decision, d.context AS because, d.decided AS decided, d.rejected AS rejected, d.date AS date ORDER BY date
```

```cypher
// Which decisions rest on a requirement that has been reworded since?
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(d:SpecDecision) WHERE size(d.outdated) > 0
RETURN d.title AS decision, d.outdated AS requirements, d.implementedBy AS affects ORDER BY decision
```

```cypher
// Which requirements were in conflict, which prevailed, and who decided?
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(d:SpecDecision)-[:OVERRULES]->(q:SpecRequirement)
RETURN q.text AS gaveWay, d.upholds AS prevailed, d.title AS decision, d.by AS by, d.date AS date ORDER BY date, gaveWay
```

```cypher
// What that is already made would each proposed change affect?
MATCH (me:AssistantUser)-[:HAS_CONFIG]->(c:SpecChange)-[:PROPOSES]->(p:SpecProposal)-[:CHANGES]->(q:SpecRequirement)
RETURN c.title AS change, p.action AS action, q.text AS now, p.text AS proposed, q.implementedBy AS affects
```

The rules written for a requirement lead to it, and each run of a rule leads to the rule:

```cypher
MATCH (c:RuleCheck {outcome: 'broken'})-[:RAN]->(r:ConfigRule)-[:IMPLEMENTS]->(q:SpecRequirement)
RETURN c.at AS at, q.text AS asked, r.name AS rule, r.source AS source, c.named AS records ORDER BY at DESC
```

A requirement that a rule over a type withheld from the caller was written for has no row, as the rule has none; nor has the section that states it, nor a criterion, task, proposal or decision that names it. The section that states such an element is left out with it, and all of such a decision's document.

##### Whether rules are run

A world's owner sets how the rules its realms wrote are run, at `PUT /api/v1/config/rules`; a world with no setting has the deployment's
(`assistant.rules.mode`). It takes effect on the next query or write.

| `mode` | Over a write | Over what a query fetched |
|---|---|---|
| `ENFORCE` (default) | a write that would break a rule that `blocks`, or that one cannot judge, is refused | reported in the answer's warnings |
| `OBSERVE` | judged and recorded, and always sent: every rule at once on [trial](#a-rule-on-trial) | the same |
| `OFF` | no rule runs | no rule runs |

What a property declares (`required`, `type`, `cardinality`, `validation`) and what a relationship declares is no rule of this kind, and is
checked whatever the mode.

**A rule cannot hold anything up.** A write waits for its rules at most `assistant.rules.write-time-limit` (2 seconds unless set), reads
included, and is then refused as `RULE_UNCHECKED`. All the rules over one query share `assistant.rules.read-time-limit` (500 ms unless
set); its rows are returned, and records not judged by then are `RULE_UNCHECKED`. A rule that never ends is stopped.

**Every run of a rule is recorded**, those that held too, as a [`RuleCheck`](VIRTUAL_CYPHER.md#171-the-labels) you can query. You read those of your own world. The runs of a
rule that touches a type withheld from you are kept from you, as the rule is.

**Requirements** of a rule that blocks, each an error at validation: the type, or a type below it, maps an `update` or a `create` (for a rule over a total, the type of the records counted will do); each operation is
a write the realm declares; and each property in `fields` is declared.

### 3.5 Retrieval

```ts
@Retrieval({ operation: "omdb.getMovie", nameFrom: "title",
             fieldMap: { imdbId: "imdbID", title: "Title" } })
export class Movie extends Entity { /* Other members omitted. */ }
```

`fieldMap` maps the source's own field names onto this type's. `nameFrom` chooses the
property whose value names the binding when the result is put in scope.

---

## 4. What TypeScript checks that YAML does not

Not a guarantee about behaviour — a guarantee about when you find out:

- a parent or carried label that does not exist is a compile error, not a load-time warning;
- an edge whose target type does not exist is a compile error;
- a renamed property breaks every declaration that reads it;
- a method's declared return type names a real type.

A realm authored in TypeScript and validated before install cannot be installed with these
mistakes in it. A realm authored in YAML can, and reports them as loading problems.

---

## 5. Where each legacy form is available

**YAML** — always. A realm needs no build to declare types.

**TypeScript** — where the realm already compiles TypeScript. Declarations live beside the
handlers they belong to. These decorator declarations need their existing build path. New source realms use the
`types` record in `realm.ts`, including realms with no handlers or build.

**Requirement — do not declare the same type twice.** A type declared in both forms is a
realm authoring error. Split by type, not by fact: `Movie` in one form, `MovieRating` in the
other, is fine; `Movie` in both is not.

---

## 6. What stays data

Bulk reference records (`reference/*.yml`) and vendored third-party API descriptions stay
data files in both worlds. They describe rows and remote contracts, not your type model, and
nothing checks them for you in either form.

---

## Changelog

**0.6.0** — periods, with SQL:2011's meaning: `validTime` and `systemTime` on a type. Specified ahead of the host.

**0.5.0** — rules on a type another realm declares, `trial: true`, `asked` and `rule_check` (§3.4c).

**0.5.0** — `blocks: true` on an invariant, and `persist` (§3.4c): a write that would break the rule is refused before it is sent.
A world enforces its rules, observes them or runs none; they have a time limit, and each run is recorded.

**0.4.0** — `invariants:` (§3.4c): rules over a record's properties, written as realm functions. Fetched records
are checked against them, a property's `required`, `type`, `cardinality` and `validation`, and a reference against the type its relationship declares.
A relationship's `required` and `many: false` are checked when a query follows it.
Breaks are reported and no row is dropped. A rule over linked records is Prolog, named by `breaks` with what it `reads`.

**0.3.0** — `relationships:` on any type, not only a projected one (§3.4a): ends, `many`, `required` and
`property`, apart from how the edge is fetched, and one declaration or a list. Projected types move to §3.4b.

**0.1.1** — property measures: `unit`, `currency` (per-row property or fixed ISO 4217 code) and
`format` are read and shown to models; property keys the host does not read are warned about at
validation, with the decisions for `valuePattern`, `default`, `examples` and `dimension`.

**0.2.1** — two property requirements: a reference carries the name people use, and an amount
in minor units travels with the same amount in major units and its currency.

**0.1.0** — first published contract: the two declaration forms and their equivalence, the
mapping-framework vocabulary, edges as fields with typed targets and arity-derived
cardinality, retrieval bindings, the check-time difference, and availability.
