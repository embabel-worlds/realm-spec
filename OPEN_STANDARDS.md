# Open standards in, open standards out

A realm is declared in its own vocabulary because no existing standard says what a realm says: an
edge that executes against a live system, an action with preconditions and a permission resolved per
user, evidence on every hop. But the parts of a realm that other standards *do* describe — what a
thing is, what properties it has, which relationships are legal between things, how a derived fact
follows from stated ones — must come in from those standards and go back out to them. Nobody should
have to retype an ontology to get a realm, and nobody should be unable to leave with their model.

This page is the contract. It says, for each standard, what maps onto what, what is refused, and what
a round trip preserves. **Import, never conform:** a realm reads these standards; it does not adopt
their vocabulary as its own, join their committees, or let an ontology decide what types it has. This is about
the *things* a realm describes. What a *value* is, such as a `decimal` or a `date`, does come from a standard:
[SQL's](TYPES.md). [Standards](README.md#standards) lists every one a realm follows. A host that
offers an importer must publish the mapping report described in §1 and honour the rules in §2.

## 1. The mapping report

Every import produces a report before anything is installed. Every object in the source lands in
exactly one of four outcomes:

| Outcome | Meaning |
|---|---|
| **exact** | Mapped with no interpretation. |
| **inferred** | Mapped, but a choice was made; the row says which. |
| **noted** | Carried as information (a description, an alignment entry), not as a mechanism the engine enforces. |
| **refused** | Not mapped. The row quotes the source object and says why. |

Nothing is dropped silently. A refusal is a row, never an absence. The report is written into the
draft as `IMPORT-REPORT.md`, and an export writes the same shape beside its output.

## 2. The rules every importer keeps

1. **Import the schema; the instances federate.** An ontology's classes and properties become
   declarations. Its individuals are not copied into the world. They stay in the store that holds
   them and are reached through a producer (`sparql` for a triple store, `tabular` for a published
   file), exactly as a CRM's records are. This is "no new database" applied to the standard's own
   stores.
2. **Import gives you types with no producers of your own.** An ontology says what a `Customer` is,
   not which system yields one. An imported realm answers nothing until its producers point at a
   store. The report says so on its first line. The seam this exposes, ontology in one realm and
   binding in another, is [Binding realms](BINDING_REALMS.md).
3. **Refuse by name.** An axiom the realm cannot state is quoted in the report with the reason. It is
   never approximated silently and never dropped.
4. **The alignment is part of the realm.** `ontology/alignment.yml` records which IRI every realm name
   came from, the ontology's own label for a name where it differs (`labels: {PLACED_ORDER: placed
   order}`), and the ontology facts a realm has no construct for (symmetry, transitivity,
   disjointness, an equivalence to a class outside the ontology). The engine does not read it. An
   export reads it, so the names go back out as the IRIs they came in as, labelled as the ontology
   labelled them.
5. **Round-trip before claiming.** A host may say it "reads" a standard only when it also writes it
   and the export of an imported realm reproduces the mapped part of the source.
6. **A large realm is written in the YAML layout.** Past 512 KiB of `realm.ts` the draft is written as
   `realm.yml` with `types/`, `producers/` and `views/` beside it: a host evaluates `realm.ts` in a
   sandbox whose output is capped at 1 MiB, and FIBO Business Entities alone is 1.7 MB of it. The YAML
   layout is the same declaration read file by file, with no cap, and no anchors or aliases in it: a
   host's reader refuses them. A small realm stays one `realm.ts`.
7. **The source travels with the realm.** An imported realm carries what it was generated from, byte
   for byte, under `ontology/source/`: the ontology, every document its `owl:imports` closure brought
   in (under `source/imports/`), the Ossie files, the OKF bundle. `ontology/SOURCE.md` says what they
   are: the source's own title, version, licence and publisher as it declares them, each document's
   location, size and SHA-256, the closure as resolved, and the command that regenerates the realm.
   The same facts, machine-readable, are the `source:` block of `ontology/alignment.yml`. A document
   over 32 MB is described rather than copied. The realm is a derived work; it is never the only copy
   of the model, and a reader can always diff the two or re-run the import on a newer version.

## 3. OWL 2 and RDFS (Turtle, RDF/XML, N-Triples, JSON-LD)

*Proofs: Talisman's retail ontology, live on an appliance over Oxigraph; FIBO Parties (28-document
closure) and FIBO Business Entities (a root naming eight BE modules, closed over 56 documents from a
catalog and a Protégé `catalog-v001.xml`, 1,090 types, 41 rule sets), both validating clean; Schema.org
cut at `Product`, `Offer` and `Organization` (207 of 1,027 classes); PKO closed over the vocabularies it
reuses; DCAT 3 and W3C ORG, each with its labels returning on export; the Gene Ontology in terminology mode.*

### 3.0 Closure: what an ontology depends on

An ontology is read with what it depends on, and the report says what that was.

- **Declared imports** (`owl:imports`) are followed transitively and merged whole: an import is part
  of the ontology. Each is resolved from a catalog first (a directory of ontology files indexed by the
  ontology and version IRIs they declare, or a Protégé `catalog-v001.xml`), then fetched by IRI with
  content negotiation. FIBO's `FND/Parties/Parties` brings 28 documents (FIBO and OMG Commons) this way.
- **Undeclared reuse**: a property or class named from another vocabulary without an import (PKO names
  PROV-O, p-plan and Dublin Core terms; FIBO names Commons) is defined from that vocabulary's document,
  and only the terms used are copied, with the classes their domains and ranges name. A realm does not
  swallow PROV-O for one property. A term is undefined when it lacks a domain or a range stated any of
  the ways §3.1 accepts (`rdfs:domain`, `schema:domainIncludes`, `dcam:domainIncludes`).
- **Every document is a row**: resolved documents are exact rows (`owl:imports`, `namespace`) naming
  the file or URL and its size; one that could not be resolved is a refusal naming what was tried, and
  its terms stay undefined and are refused by name downstream.
- `--imports catalog` never fetches; `--imports none` reads the file as it is; a document cap (50)
  stops a runaway chain and says so.

Two shapes of ontology arrive, and they map differently. The importer decides from the ontology's
shape and says which it chose; `--mode schema|terminology` overrides it.

**A subset by root** (`--root <class>`, repeatable; a local name, a label or an IRI) cuts a vocabulary
too wide to want whole before the shape is judged. Each root, its subclasses and its ancestors are
imported, so a `Product` is still a `Thing` and inherits `name` and `description`; a property is kept
when one of its domains is kept, with its domains and ranges trimmed to the subset; an edge whose every
range falls outside is **refused by name with the `--root` that would keep it** ("`aggregateRating`:
range `AggregateRating` is outside the subset; `--root AggregateRating` keeps it"); a mixed-range
property whose node ranges all fall outside keeps its literal half. The summary row says what each root
brought (`Organization` brings 187 subclasses: every kind of local business). Schema.org whole is a
terminology of 1,028 rows; cut at `Product`, `Offer` and `Organization` it is 207 types, and the
whole-import report says so.

### 3.1 Schema mode — a domain ontology becomes types

For an ontology with tens to hundreds of classes, datatype properties and class-defining axioms.

| OWL / RDFS | Realm | Outcome |
|---|---|---|
| `owl:Class`, `rdfs:Class` (named) | a type; PascalCase of the local name | exact (inferred when the class is known only from use as a domain, range or parent, or when two namespaces' local names collide) |
| `rdfs:label`, `rdfs:comment`, `skos:definition`, `dcterms:description`, `IAO_0000115` | the type's `description` | exact |
| `rdfs:subClassOf` a named class | `parents` | exact |
| `rdfs:subClassOf <restriction>` on an object property (C ⊑ ∃P.D, C ⊑ ∀P.D, C ⊑ ≥n P.D, C ⊑ =n P.D, C ⊑ ≤n P.D with n ≥ 1) | the edge `(C)-[:P]->(D)`, declared as any other, with its count under `relationships:` (below); nothing derives from it | inferred: "declared by a restriction on C". This is how FIBO and most Protégé-written OWL state their schema |
| `rdfs:subClassOf <restriction>` on a datatype property with a datatype or facets | the property on C with that type; facets as a `range` validation; `≤1` or `=1` as `cardinality: ONE` | inferred |
| `rdfs:subClassOf <restriction>` with `max 0`, `exactly 0`, `Self`, a complement or a nested anonymous filler | — | **refused**: a negative or nested constraint says nothing a schema can hold |
| `owl:equivalentClass <expr>`, `<expr> rdfs:subClassOf C` | a **derived label**: one DERIVE rule set, one rule per union branch (§3.3) | exact when every branch translates; refused per branch otherwise |
| a declared class whose every defining axiom has no rule form (ORG's `OrganizationalCollaboration ≡ Organization ⊓ ∀hasMember.Organization`) | a plain type; the axioms refused by name | inferred: the individuals a store types with it are still reached |
| `owl:equivalentClass <class the ontology does not declare>` (Schema.org's `Offer ≡ unece:Offer`, `Corporation ≡ fibo:Corporation`) | an alignment: recorded under `equivalent:` in the alignment; the class stays a type. When the file also uses the foreign class as a parent, domain or range (ORG's `FormalOrganization ⊑ foaf:Organization`), those uses read as the declared class | noted |
| `owl:DatatypeProperty` with `rdfs:domain` C and `rdfs:range` | a property on C; `xsd:integer` family → `int`, `xsd:decimal`/`float`/`double` → `number`, `xsd:boolean` → `boolean`, else string with the range named in the description | exact; inferred when `schema:domainIncludes` or `dcam:domainIncludes` supplied the domain or several ranges were declared |
| `schema:domainIncludes`, `schema:rangeIncludes`, `dcam:domainIncludes`, `dcam:rangeIncludes` | read as domains and ranges beside `rdfs:domain`/`range`; an `rdf:Property` with any class range is an edge | inferred: "domain from schema:domainIncludes" |
| Schema.org's data types (`Text`, `URL`, `Number`, `Integer`, `Float`, `Boolean`, `Date`, `DateTime`, `Time`: classes under `schema:DataType`) | scalars, never types: `Number`/`Float` → `number`, `Integer` → `int`, `Boolean` → `boolean`, `Text` and `URL` strings, `Date` and friends strings with the range named | exact |
| a property with both class and datatype ranges (`schema:model`: `ProductModel` or `Text`; `schema:identifier`) | **both**: a property for its literal values (its producers read `FILTER(isLiteral(…))`) and an edge for its node values (`FILTER(isIRI(…))`) | inferred: "a mixed range" |
| `owl:DatatypeProperty` with no domain, or a domain that is a derived label | — | **refused**: a property needs a type to live on |
| `owl:FunctionalProperty` (datatype) | `cardinality: ONE` | exact |
| `owl:ObjectProperty` with domain C and range D | an edge `(C)-[:UPPER_SNAKE]->(D)` declared as two virtual joins: forward on D anchored at C, and `direction: TO_ANCHOR` on C anchored at D, each with its own producer, so the edge traverses both ways | exact; inferred when several domain/range pairs each get a declaration |
| `owl:ObjectProperty` with no typed domain or range (`owl:Thing` is not one) | — | **refused**: an edge needs a type at both ends |
| `owl:inverseOf` declared on both sides (ORG's `hasMember`/`memberOf`) | one keeps the edge, the one with typed ends and then the first by IRI; the other is the derived relationship | inferred, naming which |
| `owl:inverseOf` (declared on Q, pointing at P) | Q is a **derived relationship**: `(b)-[:Q]->(a)` from `(a:C)-[:P]->(b:D)`; P keeps its joins, Q gets none; plus a saved view `QFromD(iri)` walking the reversed edge from its anchor | inferred: a derived relationship is concluded over the edges a query has fetched, since the planner fetches through a query's path and not through a rule's body (Virtual Cypher §13.4); from an anchor the view answers directly. Facts a store holds under Q directly are not read |
| `owl:propertyChainAxiom` on Q | Q is a derived relationship over the path, plus a saved view `QFromC(iri)` walking the path from its anchor | inferred when every step has typed ends, for the same reason; refused otherwise |
| `rdfs:subPropertyOf` | noted: traverse `-[:P\|Q]->` | noted; no derived edge, because Q also reads its own facts |
| `owl:SymmetricProperty` | noted: traverse undirected; recorded in the alignment | noted |
| `owl:TransitiveProperty` | noted: traverse `-[:P*]->`; recorded in the alignment. No closure edge is derived (VIRTUAL_CYPHER §13.4) | noted |
| `owl:FunctionalProperty`, `InverseFunctionalProperty` (object) | `many: false` on the domain's side of the relationship, or on the range's; recorded in the alignment | noted |
| `AsymmetricProperty`, `ReflexiveProperty` (object) | recorded in the alignment | noted |
| `owl:hasKey` | the key properties are kept as properties; every type is keyed on `iri` | noted |
| `owl:disjointWith` | recorded in the alignment | noted |
| `owl:deprecated true`, `schema:supersededBy` | not emitted; the note names the successor | noted |
| individuals | counted per class; not copied | noted |

**Every edge is declared under `relationships:`** (DECLARING_TYPES.md §3.4a) on its domain type, for each
domain and range pair, whether or not anything supplies it: a derived relationship too, and one whose rule
could not be written. Its `property` is the property's local name in camelCase, where the type has one such
edge and the name is free. How many is read from the restrictions on the class:

| OWL | `relationships:` | `counts:` in the alignment |
|---|---|---|
| functional, `max 1`, `exactly 1` | `many: false` | the restriction's numbers |
| `some`, `min n`, `exactly n` with n ≥ 1 | not `required`: **suggested** in the report, with what to write to accept it | the numbers |
| `max n`, `exactly n` with n > 1 | nothing | the numbers |
| any of these with no class, or `owl:Thing`, at the other end | `many: false` for one | the numbers, over every target |

A minimum is only suggested because OWL says a value exists, not that a record holds it. An ontology may
call a record consistent that `required: true` would call wrong.

Every type gets an `iri` identity property, a `<Type>Query` anchor with `materializedKeyField: iri`
so `MATCH (c:Customer {iri: '…'})` works, and a `sparql` producer per join whose `SELECT` returns the
target's datatype properties and echoes the anchor IRI under `anchorIri`. Every producer returns only
instances of the class it is for, or of a class under it: along an edge with several ranges, each end's
producer returns its own. Each says so under `restricts:` (VIRTUAL_CYPHER.md §9). The producers' `endpoint`
is the one given, or a placeholder the report names.

### 3.2 Terminology mode — a vocabulary becomes data

For an ontology with thousands of classes, no datatype properties and relationships stated as
`subClassOf (R some X)`: the Gene Ontology, SNOMED CT, the Human Phenotype Ontology, any OBO
vocabulary. Treating each class as a type would give the world tens of thousands of labels; what a
terminology server does instead is serve the published hierarchy, and that is what the realm does.

| OWL / OBO | Realm | Outcome |
|---|---|---|
| every named class | a row of one type, `<Prefix>Term`: `id` (CURIE, identity; `NCIT:C4872` as much as `GO:0008150`), `iri`, `name`, `namespace`, `definition`, `synonyms` (exact), `otherSynonyms` (related, broad, narrow), `xrefs` (`oboInOwl:hasDbXref`, the crosswalk to other code systems: `OMIM:222100|ICD10CM:E10`), `altIds` (`oboInOwl:hasAlternativeId`, merged ids), `deprecated`; the multi-valued columns `|`-separated | exact; the report counts the cross-references by code system |
| `rdfs:subClassOf` a named class | an `IS_A` edge, both ways | exact |
| `R some X`, in an `rdfs:subClassOf` or inside a logical definition | an edge named after R's label (`PART_OF`, `REGULATES`), both ways; one data file per R | exact |
| `R some (… S some X)`, a nested existential (HPO: `has_part some (quality and characteristic_of some kidney)`) | an edge named by its chain, `HAS_PART__CHARACTERISTIC_OF`, both ways; the chain kept under `chains:` in `alignment.yml` and exported as an object property with `owl:propertyChainAxiom` | inferred: `A ⊑ R some (S some X)` entails `A ⊑ (R ∘ S) some X`; the name is the import's |
| `owl:equivalentClass` (logical definitions) | — | noted: the existentials inside are edges; the genus and the equivalence are not rules |
| `¬(R some X)` at the top of an `rdfs:subClassOf` (the OBO never-in-taxon shape: Uberon states 3,475, `in_taxon`) | an edge named `NEVER_R` (`NEVER_IN_TAXON`), both ways; the property it negates kept under `negations:` in `alignment.yml`; exported as an object property annotated with the property it negates (`rdfs:seeAlso`), since OWL has no negated property and the axioms are the rows | inferred: the name is the import's |
| `R value i`, a hasValue to a named individual (the Cell Ontology's exemplar data) | an edge named after R when `i` is also a term of the vocabulary (punned); counted when it is not | exact; noted for the individuals no term stands for |
| any other form: union, universal, cardinality, `Self`, a complement anywhere else | — | refused, counted by form |
| obsolete terms | rows with `deprecated: true`, so old codes resolve | exact |
| `rdfs:subClassOf`, closed: a term and everything it is a kind of | a row of a second type, `<Prefix>TermAncestor` (`term`, `ancestor`, `distance`; a term is its own ancestor at 0), in `data/closure.csv`, declared as a mirror source filled on install | inferred: subsumption is transitive |
| the cross-references, reversed | `data/xrefs.csv` (one row per code and term), a `<Prefix>Code {code}` anchor type and a `CODES` join read by a code-keyed `tabular` producer, and a `TermsByCode` view: `MATCH (c:MondoCode {code: 'ICD10CM:E10'})-[:CODES]->(t)` is one keyed read where `WHERE t.xrefs CONTAINS …` would be a refused scan | exact; written only when the vocabulary has cross-references |
| every live term's name and exact synonyms | `vocabulary.txt`, one per line, declared as the realm's `vocabulary` ([README](README.md#vocabulary)), so a host routes "the SNOMED code for asthma" to the realm although the question never says "disease"; the realm's description names the dozen words its terms use most and its code systems | exact |

The terms and edges are written as CSV under the realm's `data/` and served by `tabular` producers
from a URL the realm owner publishes (`--data-url-base`); subsumption is `-[:IS_A*]->`. The draft
ships `Ancestors`, `Descendants`, `IsA`, `TermsNamed` and `Related` views. To hold the vocabulary in
the world graph instead of reading the files per query, declare the collection in `sources.yml` with
`sync: {strategy: mirror}`, read by a `tabular` producer over the same file that declares no
`keyColumn` ([README, *Filling a mirror before anyone asks*](README.md)). A question over every term or
edge — a count, a naked `MATCH (t:Term)-[:IS_A]->(a)`, the facts of a rule — needs that mirror: a keyed
read answers one term at a time.

The closure is the one collection the draft mirrors itself, because the question it answers cannot be
asked a term at a time: "everything stated of this term or of any kind of it", for many terms at once,
is a join between the closure and whatever carries a term id.

```cypher
MATCH (c:HpoTermAncestor), (a:PhenotypeAnnotation)
WHERE c.ancestor IN $terms AND a.termId = c.term
RETURN c.ancestor AS term, count(DISTINCT a.diseaseId) AS diseases
```

Write the two labels in one `MATCH` and the equality between them in its `WHERE`, as here. For one
term's ancestors or descendants, walk `IS_A` or run the `Ancestors` and `Descendants` views: they read
a handful of rows where the closure holds every pair.

A licensed terminology (SNOMED CT) ships no content: the owner runs the import on their own licensed
file and the realm is theirs.

### 3.3 Class expressions that become rules

A defining axiom becomes a DERIVE rule set with `derives: <Label>`. The fragment accepted is the one a
monotone rule can state; each row below is one clause of the generated body.

| Expression | Rule body |
|---|---|
| named class C (first in an intersection) | `MATCH (n:C)` |
| further named class D | `WHERE n:D` |
| `P some D` (object property) | `MATCH (n)-[:P]->(:D)` |
| `p some xsd:T[>= v]` and other facets | `WHERE n.p >= v` |
| `p some xsd:T` | `WHERE n.p IS NOT NULL` |
| `p some {v1, v2}` | `WHERE n.p IN [...]` |
| `p value v` (literal) / `P value i` (individual) | `WHERE n.p = v` / `MATCH (n)-[:P]->({iri: 'i'})` |
| `P min n D` | `MATCH (n)-[:P]->(x:D) WITH n, count(DISTINCT x) AS c WHERE c >= n` |
| `{i1, i2}` (oneOf) | `WHERE n.iri IN [...]` |
| `A or B` | one rule per branch |
| `P only D`, `not C`, `P max n`, `P exactly n`, `P Self`, a nested anonymous filler | **refused**, with the reason: universal and upper-bound readings are not monotone, and a closed-world count belongs in a view |

Note that the datatype facet (`HighValueCustomer ≡ Customer ⊓ ∃lifetimeValue.decimal[≥ 1000]`) and the
qualified minimum cardinality are outside OWL 2 RL, the profile reasoners run as rules, and inside
what a DERIVE rule states. The importer reads slightly more than RL; what it refuses it refuses by name.

### 3.4 Export — a realm as OWL

`ontology-io export owl <realm-dir>` writes Turtle. With the alignment present, every name goes
out as the IRI it came in as; without it, IRIs are minted under `--base` or
`https://realms.embabel.com/<realm>#`.

| Realm | OWL |
|---|---|
| type | `owl:Class` with `rdfs:label`, `rdfs:comment`; `parents` → `rdfs:subClassOf` |
| property | `owl:DatatypeProperty` with `rdfs:domain` (a `unionOf` when several types declare it) and `rdfs:range` from the type; `cardinality: ONE` or `identity` → `owl:FunctionalProperty`; `identity` → `owl:hasKey` |
| virtual join | `owl:ObjectProperty` with domain and range from the joins that declare it (`TO_ANCHOR` reverses them) |
| relationship with no join | `owl:ObjectProperty` with domain and range |
| `many: false`, `required: true`, the alignment's `counts:` | `owl:Restriction` superclasses, qualified by the class at the other end: `someValuesFrom` for a minimum of one, else the `min`, `max` or exact cardinality. The source's own numbers where the realm still agrees with them. A count declared with `from:` restricts the inverse property. A maximum of one that a functional property already states is not repeated |
| derived label whose rule bodies are a threshold or an existential over a named base | `owl:equivalentClass` of the intersection (a `unionOf` across rules) |
| derived label written by hand: a head binding any variable, with or without computed properties (`(s:Subsidiary {controlledBy: p.legalName})`); a body that is one MATCH along a path of typed hops, optionally ending in a `WITH` that keeps the head's variable and narrows nothing | the same `owl:equivalentClass`; a path of hops nests as existentials (`aliasOnSdn some (SanctionsAlias and aliasOf some SanctionedParty)`); a hop to the derived label itself is the recursive case. Computed head properties and the trailing `WITH` are **noted**: OWL has no form for a property a rule computes. A `WITH ... WHERE` is a narrowing and stays refused |
| derived relationship whose body is one reversed edge / one edge / a path | `owl:inverseOf` / `rdfs:subPropertyOf` / `owl:propertyChainAxiom` |
| any other rule body | the class or property, with the body as a `realm:derivedBy` annotation; **refused** in the report |
| alignment characteristics and disjointness | the property characteristic classes; `owl:disjointWith` |
| `<Type>Query` anchors, the `iri` property | not exported; noted as artefacts |
| producers | noted: a binding to a live system has no OWL form |
| views, verbs, handlers, apps | **refused**: no OWL form; this is the half of a realm no ontology language describes |

**Round trip.** Import then export reproduces, for the fixture `talisman-retail.ttl`: every class and
its parents, every datatype property with domain and range, every object property with domain and
range, the inverse, the chain, the threshold definition, symmetry, transitivity and disjointness. For it, W3C ORG
and two FIBO modules, every count on a class's object properties comes back as it was stated, except on a
property or class the import refused by name.
What it does not reproduce is listed in the export report, and that list is the specification of
what a realm says that OWL cannot.

### 3.5 SHACL — the rules a record must keep

An ontology says what things are; SHACL shapes say what a correct record holds. Shapes given with an
ontology, or stated in its own file, become rules on the realm's types. A file of shapes alone makes a realm
too: its types are the classes the shapes target and name. Shapes in a document the ontology imports are not
read unless that document is also given as shapes, and the report says so.

A rule on one property goes on its declaration. A rule over several, or one no declaration states, becomes
a function in `functions/invariants.clj` that the type names under `invariants` (DECLARING_TYPES.md §3.4c).
What is checked of a fetched record is what §3.4c says, for these rules as for any.

A rule that follows an edge becomes Prolog in `functions/rules.pl`, named under `invariants` by `breaks` (DECLARING_TYPES.md
§3.4c, "A rule over linked records").

| SHACL | Realm | Outcome |
|---|---|---|
| `sh:targetClass`, or a shape that is itself a class | the type the rules are on | exact |
| `sh:targetNode`, `sh:targetSubjectsOf`, `sh:targetObjectsOf`, another kind of target | — | **refused**, with every constraint of the shape |
| `sh:minCount 1` on a property | `required: true` | exact; inferred on text, as a blank one also counts as missing |
| `sh:maxCount 1` on a property | `cardinality: ONE` | exact |
| a higher count, or `sh:maxCount 0`, on a property | a function over its distinct values | inferred |
| `sh:datatype` | `type`, with a range or a pattern where the datatype has bounds or a form | exact for whole numbers, decimals, booleans and text; inferred otherwise, saying what is not checked. A value is judged by what it reads as, not by the datatype it was written with: `12` written as a decimal is a whole number, and any literal is text |
| `sh:minInclusive`, `sh:maxInclusive` on a number | `validation: range`; a property with no datatype is given `type: number` | exact |
| `sh:minExclusive`, `sh:maxExclusive`, and any bound on a date or a time | a function | inferred |
| `sh:minLength`, `sh:maxLength` | `validation: minLength`, `maxLength` | inferred: a character outside the basic plane counts as two |
| `sh:pattern`, `sh:flags` | `validation: regex`, rewritten to be found anywhere in the text | exact, or inferred where it uses `\d`, `\w` or `\s`, read as ASCII; **refused** for XML Schema's own escapes |
| `sh:in` on text | `values` and `validation: oneOf` | exact |
| `sh:in` otherwise, `sh:hasValue`, `sh:equals`, `sh:disjoint`, `sh:lessThan`, `sh:lessThanOrEquals` | a function; numbers are the same by value, so 2 is 2.0 | inferred; an order is **refused** between properties read as text |
| `sh:or`, `sh:not`, `sh:xone` | one function; the constraints inside are reported as part of it | inferred |
| `sh:and`, and `sh:node` on the record itself or on a literal | what each member says, stated as if the shape said it | inferred |
| `sh:closed true` | a function: the type's other declared properties are empty | inferred; **refused** where the type has other relationships. What the realm does not declare never reaches it |
| `sh:class D` along an edge | the relationship's end, `to: D`, and a function that reads what the source answers about the record's own edges (below) | inferred |
| `sh:or` of classes | a relationship declared for each, and one such function | inferred |
| `sh:or` of a class and a datatype | an edge for the nodes and a property for the literals | inferred |
| `sh:minCount 1`, `sh:maxCount 1` along an edge | `required: true`, `many: false`, checked when a query follows the edge | inferred: only records of the edge's type are counted, and a node of no type is reported unchecked where it would decide the count |
| a higher count, or `sh:maxCount 0`, along an edge | a rule over linked records; also kept under `counts:` in the alignment, and a minimum declares `required: true` | inferred |
| `sh:nodeKind` | an edge ends at a node; a property that holds an IRI is held to an IRI's form | exact or inferred; **refused** where a node's being blank matters |
| `sh:node` along an edge, `sh:qualifiedValueShape` and its counts, a nested `sh:property` | a rule over linked records | inferred, with the limits below |
| an inverse, sequence, alternative or repeated path | a rule over linked records | inferred, with the limits below |
| `sh:uniqueLang`, `sh:languageIn` | — | **refused**: a realm's text carries no language |
| `sh:sparql`, `sh:js`, a constraint component of the author's own | — | **refused**: not SHACL Core |
| a shape that refers to itself | — | **refused** |
| `sh:severity` | the invariant's `severity`; a rule that is not a violation is always a function | — |
| `sh:message` | the invariant's `message` | noted on a declaration, which has none |
| `sh:name`, `sh:description` | the label and description of a property only the shapes speak of | — |
| `sh:deactivated true`, a shape nothing targets | — | noted |

**An absent value breaks only `sh:minCount` and `sh:hasValue`**, as in SHACL. Every other rule holds of a property with
no value, and is asked of each value of a list.

**A SHACL minimum is declared, where an OWL one is suggested** (§3.1): SHACL speaks of the data. A SHACL rule on
a type is not said of its parent; on an inherited property the type gets its own declaration.

**How many values a property holds.** One only the shapes speak of is a `LIST` unless they say `sh:maxCount 1`.
One the ontology declares keeps its cardinality, unless a shape speaks of two or more. Each producer names its
lists under `collect` (VIRTUAL_CYPHER.md §5.14), so a record holds all its values.

**Whether an edge leads to the right class is asked with the record.** A record does not hold its edges, so each
producer that returns a record of the shape's class also returns a boolean, `publisherWrongClass` for `dct:publisher`:
whether some value is an instance of none of the classes the shape names, a class under one of them counting as it. A
literal, a node the source gives no type, and a blank node of another class all break the rule. No row is added or left
out, and the rule is judged whenever the record is fetched, whether or not the query follows the edge. The record
is named; which of its edges is wrong is not. The source has to hold the classes of the nodes: where a publisher's
type is stated only in another store, every edge to one is reported. An `rdfs:range` in the ontology asks
nothing, since it is an inference and not a rule, and an edge the realm concludes by a rule of its own is not asked about.

**What a rule over linked records does not say.** It is judged when a query follows its edges and has read them in full;
a query that follows none of them says nothing of it. It counts only values that are records of the edge's
type, where SHACL counts any, so a node the source gives no type is left out. Refused, by name: a text rule (`sh:pattern`,
`sh:minLength`, `sh:maxLength`) or `sh:closed` on a linked record; `sh:class` at the end of a longer path, unless
the declarations already guarantee it; an order between values that are not all numbers or all dates; a property or edge no type on the
path declares; and a constraint that can be broken in more than 32 ways.

**A count along an edge** is judged as DECLARING_TYPES.md §3.4c says of `required` and `many`. SHACL counts any value; the realm counts
records of the edge's type. A record whose only value is of another type is reported under `sh:minCount 1` where SHACL is content.

**A node the source gives no type may be of the edge's type or not.** For each relationship an import declares `required` or `many: false`,
from shapes or from the ontology, each producer that returns a record of the type also returns a whole number, `byUntyped` for `ex:by`: how many such nodes the edge
leads to, 0, 1, or 2 for more. The relationship names it under `untyped`, and a count that node would decide is `RULE_UNCHECKED`
(DECLARING_TYPES.md §3.4c). A node typed only `owl:Thing`, `owl:NamedIndividual` or `rdfs:Resource` has no type here; a literal is no node.
No row is added or left out, and no request is made for it. A realm imported before this has no such property: import it again to get it. An appliance that
predates `untyped` reads type files strictly and refuses one that has it.

**What the shapes ask for is kept, apart from the rules.** Each constraint that becomes a function or a Prolog rule is also a requirement in
`requirements/shapes.yml` (DECLARING_TYPES.md §3.4c, "What a rule was written for"): its text is the shape's `sh:message`, or the constraint as
written where there is none, and its `ref` the shape's IRI. A constraint stated on several types is one requirement, which each of their rules
names. One that a property's or relationship's declaration states whole is none: it is part of what the type is.

**Every constraint has one row in the report**, those inside `sh:or` and its like included. A constraint stated on
one type and refused on another is refused, and the row names both. The shapes documents are kept under
`ontology/source/`, and `invariants:` in the alignment says which shape, constraint and path each function came from.

An ontology read as a terminology (§3.2) has rows where the shapes want types, so its shapes are refused.
Export does not write shapes.

*Status: shipped in `ontology-io`: `--shapes <file-or-url>`, repeatable.*

## 4. Apache Ossie

An Ossie document set — a Layer 1 semantic model, and where present the Layer 4 ontology and the
mapping that ties them — imports the way the hand-ported flights realm
(`embabel-worlds/realm-ossie-flights`) was written, and that realm is the golden output. Accepted
versions: 0.1.1 (the `semantic_model` wrapper), 0.2.0.dev0 and 0.3.0.dev0 (flat); any other is
refused by name.

| Ossie | Realm | Outcome |
|---|---|---|
| dataset | a type, named after the ontology concept that is the dataset where a mapping ties one (the concept whose mappings reference the most of its fields), else after the dataset; read by a `kind: sql` producer from the dataset's `source` table in a datasource the draft declares with a placeholder `jdbcUrl` | exact |
| field whose expression is a column | a property; `Integer` → `int`, `Decimal`/`Float` → `number`, `Boolean` → `boolean`; a renamed column is a `compute:` on every producer of the dataset | exact; inferred when renamed or declared only under `ANSI_SQL` |
| field whose expression is computed SQL | — | **refused**: the realm reads columns; the expression is quoted for a `compute:` by hand |
| `primary_key` (one field) | the identity | exact |
| `primary_key` (composite), or the ontology's `identify_by` | one computed key property, the parts joined by `/`, as the identity; every producer computes it | inferred |
| `unique_keys` | — | noted: the type is keyed once |
| relationship (`from` many → `to` one) | an edge in both directions, each traversal a keyed read; named as the ontology names it where the mapping ties the same field, else UPPER_SNAKE of the relationship name; composite columns through a computed key on both sides | exact |
| ontology relationship to an entity concept, mapped to a field | the same, named by the ontology (`ROUTE`, `DEPARTURE`); an identifying referent that is an entity (Runway.airport) is an edge as well as a key part | exact |
| ontology relationship to a value concept | the property's description (the concept and its description) and type; a value concept's `requires` bounds become a `range` validation | exact |
| `EntityType` with no dataset of its own (Market, City) | — | noted: it exists only as values of named columns; no type is minted |
| unary relationship (`canceled`) | — | noted: it is the boolean column the mapping filters on |
| ternary and higher relationships | — | **refused**: an edge has two ends |
| `requires` | — | noted: reconciliation checks, not rules |
| metric that is one aggregate, or two joined by an operator, over one dataset | one view per relationship from that dataset: the metric at each grain the model relates it to, `OPTIONAL MATCH`, SQL's null for `SUM`/`MIN`/`MAX` over nothing, `avg()` never rewritten as sum/count | inferred: the whole-table form is not available (me#2346) |
| metric over several datasets, or any other expression | — | **refused**, expression quoted |
| `derived_by` of the form `Role == AGG[Src.rel WHERE G == Src.path GROUP BY G]` or `… WHERE Src.rel(G) …` | a per-key view named `<Group><Relationship>` with `OPTIONAL MATCH` along the path | exact |
| any other `derived_by` or `requires` expression | — | **refused**, expression quoted |
| `ai_context` (model, dataset, field, relationship, metric) | `ontology/ai-context.yml`, by object | noted: reachable by lookup, never in a description, prompt or manifest |
| `nonportable_extensions` / `custom_extensions` | `ontology/ossie-extensions.yml`, verbatim | noted: kept, not interpreted |

No exporter: a realm is not a subset of a warehouse spec. *Status: shipped in `ontology-io` (embabel/me#3794).*

## 5. Open Knowledge Format (OKF)

Google's OKF v0.2 (`GoogleCloudPlatform/open-knowledge-format`, Apache-2.0; what Knowledge Studio's
context sets import and export): a bundle is a directory of Markdown files with YAML frontmatter,
`type` the only required field, `index.md` and `log.md` reserved, a trust tier read from `verified`
(unverified, machine-confirmed, human-reviewed), and a rule that a consumer must never rewrite an
`Attested Computation`. Every file is read best-effort, as the spec's conformance section asks; an
unknown type or a broken link is kept and reported, not rejected.

Import:

| OKF | Realm | Outcome |
|---|---|---|
| a concept whose `type` names a table (`BigQuery Table`, …) and carries a `# Schema` table | a type: columns as properties (SQL types to `string`/`int`/`number`/`boolean`/`datetime`), the first id-like column as identity, read by a `kind: sql` producer from the table the `resource` URL names, in a datasource named after the bundle with a placeholder `jdbcUrl` | exact |
| a Reference whose SQL fence joins two tables `ON a.x = b.y` | an edge in both directions between the two types, named from the reference's title | exact |
| every concept, of any type | an `OkfConcept` record seeded from `reference/okf-concepts.yml`: the bundle path as identity, type, title, description, `resource`, tags, status, `stale_after`, trust tier, who generated and who verified it, `sources`, the links it makes, its `not` terms, its body verbatim | exact |
| an Attested Computation | its `runtime`, `parameters` and `# Computation` kept verbatim on the record | noted: OKF forbids a consumer to rewrite it, so it is never a view; an agent runs it through the bundle's executor |
| `log.md` | `ontology/okf-log.yml` | noted |
| `index.md` | its `okf_version` is read; a major version this reader does not know is reported | noted |
| a Markdown file with no frontmatter | — | **refused** |

Views `ConceptsByType`, `ConceptLinks`, `StaleOrUnverified` and `Computations` come with the import,
so "what in this bundle is stale or unreviewed" is one query.

Export, the point of this format:

| Realm | OKF |
|---|---|
| a type (query anchors left out) | `types/<Label>.md`, type `Entity Type`, with a `# Schema` table of its properties, a `# Joins` list of its edges, a `# Binding` note naming the producers, and `resource` set to the IRI the alignment records |
| a saved view | `views/<Name>.md`, an `Attested Computation` with `runtime: embabel-virtual-cypher`, the parameters, an executor pointing at `skills/run-on-embabel.md`, and the Cypher as `# Computation` |
| a DERIVE rule set | `rules/<Derives>.md`, type `Derived Label` or `Derived Relationship`, `runtime: embabel-derive`, each rule's head and body |
| a producer | not a concept; named in its type's `# Binding` section and reported as noted |
| provenance | `generated.by: ontology-io/<version>` and `sources` (the realm, and the ontology it was imported from when `alignment.yml` records one) on every document; `index.md` with `okf_version: "0.2"`; `log.md` |

A realm exported this way and imported into Knowledge Studio as a context set makes its views
governed assets a Gemini or Antigravity agent finds, with the Cypher they run and the realm they run
on named. *Status: shipped in `ontology-io` (embabel/me#3794).*

## 6. SKOS

A concept scheme imports in terminology mode, always: SKOS has no classes to make types of.

| SKOS | Realm | Outcome |
|---|---|---|
| `skos:Concept` | a row of one type, `<Scheme>Term`: `id` (local name), `iri`, `name` (`prefLabel`), `definition` (`definition`, else `scopeNote`), `synonyms` (`altLabel`s), `namespace` (the scheme's label) | exact |
| `skos:broader`, and `skos:narrower` read the other way | the parent edge, `BROADER`, both ways; `Ancestors`, `Descendants` and `IsA` walk it | exact |
| `skos:related` | `RELATED`, both ways | exact |
| `exactMatch`, `closeMatch`, `broadMatch`, `narrowMatch` | an edge each, to a term of this scheme when the target is one; a target in another vocabulary is kept in the edge file's count, never minted as a row | exact |
| `skos:ConceptScheme` | the term's `namespace`; one scheme names the realm | exact |

*Status: shipped in `ontology-io`.*

## 7. Neo4j Ontology Graph Spec: relationships

A relationship of a graph-spec 1.1.0 document is declared under `relationships:` and exported from there.
Its counts are **per node at the end that states them**: `from: { node: repo, count: 1 }` says each repo has
one such relationship, so it is the repo's type that declares it.

| Graph Spec | Realm | Outcome |
|---|---|---|
| relationship | `{ to: … }` on the `from` type; a join each way where both ends have a key | exact; inferred, declared with nothing to supply it, when an end has no key |
| `max_count: 1` at an end | `many: false` on that end's type | exact |
| `min_count` of 1 or more at an end | `required: true` on that end's type: the document describes a graph it holds whole | exact |
| any other number | kept under `counts:` in the alignment | noted |

Export writes `count` when the two bounds are equal, else `min_count` and `max_count`. Import, export and
import again give the same declarations and the same counts.

## 8. Requirements documents: Spec Kit, OpenSpec, Kiro and decision records

A requirements document says what was asked for. Three Markdown conventions mark that plainly enough to read without interpreting prose:
[Spec Kit](https://github.com/github/spec-kit)'s feature specifications, [OpenSpec](https://github.com/Fission-AI/OpenSpec)'s, and the
`requirements.md` and `tasks.md` that [Kiro](https://kiro.dev/docs/specs/) keeps under `.kiro/specs/<feature>/`. A decision record (ADR), in
Nygard's form or [MADR](https://adr.github.io/madr/)'s, says what was decided and why. An import adds
entries to a realm's `requirements/` (DECLARING_TYPES.md §3.4c, "What a rule was written for") and changes nothing else in the realm.

**Every format is divided the same way.** Each document, whatever is taken from it, is kept whole as its sections, one for each heading. What is
taken is one of six elements, and each names the section it is in:

| | Requirement | Criterion | Task | Change and proposals | Decision |
|---|---|---|---|---|---|
| Spec Kit | user stories, `FR-001`, `SC-001`, open questions | acceptance scenarios | `tasks.md` | – | – |
| OpenSpec | `### Requirement:` | `#### Scenario:` | a change's `tasks.md` | `changes/<name>/` | – |
| Kiro | `### Requirement 1:` | acceptance criteria | `tasks.md` | – | – |
| Decision record | – | – | – | – | the record |

A dash is something the format does not have. `design.md`, `plan.md`, `research.md` and `data-model.md` beside a specification or a change are divided too, and
nothing is taken from them.

| In the document | Becomes |
|---|---|
| Spec Kit `### User Story 1 - <name>` | a requirement of kind `statement`, its text the story as told and else the name, id `<feature>/US1` |
| the numbered acceptance scenarios beneath it | criteria, id `<feature>/US1.2` for the second of story 1 |
| Spec Kit `- [ ] T012 [P] [US1] …` in `tasks.md` | a task, id `<feature>/task-T012`, which `implements` story 1; the paths it names are its `files`, and `[P]` stays in the source |
| Spec Kit `- **FR-001**: …` under *Requirements*, whatever its letters | a requirement of kind `statement`, id `<feature>/FR-001` |
| Spec Kit `- **SC-001**: …` under *Success Criteria* | kind `outcome`, id `<feature>/SC-001` |
| `[NEEDS CLARIFICATION: …]` in either | also a requirement of kind `question`, id `<feature>/FR-001/question-1` |
| OpenSpec `### Requirement: <name>` under *Requirements* | kind `statement`, its text the sentences beneath it, id `<feature>/<name in kebab case>` |
| OpenSpec `#### Scenario: <name>` | a criterion of its requirement, id `<feature>/<requirement>/<scenario>` |
| Kiro `### Requirement 1: <name>`, in whatever language | kind `statement`, its text the user story where there is one and else the name, id `<feature>/1` |
| Kiro's numbered acceptance criteria | criteria, id `<feature>/1.2` for the second of requirement 1 |
| `- [x] 1.2 …` in the `tasks.md` of Kiro or of an OpenSpec change | a task, done where it is ticked, id `<feature>/task-1.2`, part of the task it is indented under, with the paths it names in backticks as its `files` |
| Kiro `_Requirements: 1.1, 2_` and `Validates: Requirements 1.2` beneath a task | what the task `implements`, and what it `checks` |
| an OpenSpec change (`changes/<name>/`) not yet archived | a change, id `<name>`: its *Why*, and a proposal for each requirement it would add, modify, remove or rename |
| a decision record: `## Context`, `## Decision` or `## Decision Outcome`, `## Consequences`, `## Rejected`, `## Considered Options`, `## Amendment` | a decision, id `adr/<file name>`, with the words under each as `context`, `decided`, `consequences`, `rejected`, `considered` and `amendments` |
| its status, date and deciders, in front matter, a line such as `Date: 2026-05-31` or a *Status* section | `status`, `date`, `by` |
| `serves`, `upholds`, `overrules` in its front matter | the same, each an id in the realm |
| `Supersedes …` or `Superseded by …` in its status, or `supersedes` in its front matter | `replaces`, on the later of the two, where it names one record read with it by file or number |
| a code block, a proposed scenario, a task's link that is no requirement's number (`Requirements: All`, `1.1–3.6`) or names one the document does not have | **noted**: it stays in the source |
| an issue or pull request the document mentions, outside a code block | **noted**, one row for the document. A mention does not say that the work is done there, so nothing is linked: write it under [`issues`](DECLARING_TYPES.md#where-it-is-worked-on) where it is |
| an item with no id, every other section, a status in other words, a date not written year first | **noted** |
| a requirement in a table, a repeated id (the first is kept), an unfilled template, one `spec.md` of an OpenSpec change without the change it is part of, a document in none of the conventions, a file beside decision records that is none | **refused** |

`<feature>` is the name of the folder that holds `spec.md` or `requirements.md`, or the file's own name where it is called something else.
A directory is every `spec.md`, every Kiro `requirements.md` and every decision record under it, with the changes proposed and not archived. `templates/`,
`node_modules/` and hidden folders other than `.kiro` are left out, and so is a `requirements.md` that has no numbered requirement with
numbered criteria. One file is read alone: tasks and changes come with the folder that holds them.

**A proposed change is not in force.** Its requirements are not requirements of the realm until it is archived and the specification
imported again. A ticked task says that its author ticked it, and nothing more.

**Options that were considered are not called rejected**, since the chosen one is often among them. Only what stands under a heading that says so is `rejected`.

**No statement is called a constraint.** The document does not say which of its statements are about the data. Whoever writes a rule for one
decides that, and may name it under `implements` whatever its kind.

Each document gives `requirements/<convention>-<feature>.yml`, every one of its sections in `requirements/sections/`, whether or not
anything was taken from it, its criteria in `requirements/criteria/`, its tasks in `requirements/tasks/`, a change in
`requirements/changes/`, a decision in `requirements/decisions/`, and a copy of itself in `requirements/source/`, with one report at
`requirements/IMPORT-REPORT.md`. Importing it again replaces them, and a requirement whose id has not changed is the same requirement.

## 9. What has no standard

A verb — an action on an entity with preconditions, a permission resolved per user and a
confirmation — has no form in OWL, SKOS or Ossie. Neither does a producer, or evidence per hop. The realm
spec is the open reference for those; this page will say "import" for them the day another standard
describes them. When a fact was true and when it was recorded have no form in those three either, but they do
in SQL:2011, which a realm's [periods](DECLARING_TYPES.md#periods--validtime-and-systemtime) follow.
