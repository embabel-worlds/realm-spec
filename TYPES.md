# Types

What each `type:` on a realm property means, and which standard says so.

**SQL decides.** A realm type is an SQL type (ISO/IEC 9075-2) under a
short name. GQL (ISO/IEC 39075:2024) takes its value types from SQL, so
one definition serves both. Where a realm differs from SQL, [§8](#8-where-a-realm-differs-from-sql) says so and why.
A difference that is not in §8 is a defect in the host.

Each rule is marked:

- **Now**: hosts do this.
- **Next**: specified here and not yet done. What hosts do meanwhile is stated beside it.

## 1. The types

| Write | SQL | GQL | XSD | JSON Schema | Also accepted |
|---|---|---|---|---|---|
| `string` | `CHARACTER VARYING` | `STRING` | `xsd:string` | `string` | `text` |
| `boolean` | `BOOLEAN` | `BOOL` | `xsd:boolean` | `boolean` | `bool` |
| `int` | `BIGINT` | `INT64` | `xsd:long` | `integer` | `integer`, `long`, `bigint` |
| `decimal`, `decimal(p,s)` | `DECIMAL(p,s)` | `DECIMAL(p,s)` | `xsd:decimal` | `number` | `numeric`, `numeric(p,s)` |
| `double` | `DOUBLE PRECISION` | `FLOAT64` | `xsd:double` | `number` | `number`, `float` |
| `date` | `DATE` | `DATE` | `xsd:date` | `string`, format `date` | `localdate` |
| `time` | `TIME WITHOUT TIME ZONE` | `LOCAL TIME` | `xsd:time` | `string`, no format | `localtime` |
| `timestamp` | `TIMESTAMP WITHOUT TIME ZONE` | `LOCAL DATETIME` | `xsd:dateTime` | `string`, no format | `localdatetime` |
| `datetime` | `TIMESTAMP WITH TIME ZONE` | `ZONED DATETIME` | `xsd:dateTimeStamp` | `string`, format `date-time` | `instant`, `timestamp with time zone` |
| `duration` | `INTERVAL` | `DURATION` | `xsd:duration` | `string`, format `duration` | `interval` |

Names are read without regard to case. A property with no `type:` keeps whatever the source sent, and nothing in this
page applies to it. A name that is not in the table is carried as it was sent, and validation warns (**Next**; now it is
accepted in silence).

**Next**, by row:

- `date`, `time`, `timestamp`, `datetime` and `duration` are held as text now, except where an SQL source sends a
  date or a time of its own.
- `timestamp` is read as another name for `datetime` now. In SQL and in GQL a bare `TIMESTAMP` has no time zone.

**`uri`, `url`, `email`, `uuid`, `id` and `enum` are not types.** SQL has none of them. Each is a `string`, and what it
adds is a rule about the text: write `format: uri`, `format: email` or `format: uuid`, as JSON Schema does, and
`values:` for a closed set. The words are still accepted as `type:` and mean `string`.

**Choosing a number.** Use `int` for a count, `decimal` for money and anything else counted in tenths or hundredths,
and `double` for a measurement. `number` means `double`, whatever its name suggests.

## 2. What each type holds

| Type | Values |
|---|---|
| `string` | any Unicode text. The empty string is a value and is not null |
| `int` | −2⁶³ to 2⁶³−1 |
| `decimal(p,s)` | exactly the numbers of at most `p` digits, `s` of them after the point. `decimal(p)` is `decimal(p,0)`, as in SQL. A bare `decimal` has no limit of its own; hosts refuse one past 1,000 digits |
| `double` | IEEE 754 binary64: about 15 digits, with infinities and NaN |
| `date` | a day in the proleptic Gregorian calendar, from 0001-01-01 to 9999-12-31 |
| `time`, `timestamp` | as `date` with hours, minutes and seconds, to nanoseconds. No zone, and none is ever assumed |
| `datetime` | a moment, with the offset from UTC it was written in |
| `duration` | months, days and seconds, kept apart, because a month has no fixed number of days |

**One value or several.** `cardinality: LIST` is SQL's `ARRAY`: ordered, repeats kept. `SET` has no SQL counterpart,
since a `MULTISET` keeps repeats. The type is that of each element. A list may not contain null or another list.

## 3. Reading a value from a source

A source's value is read as the declared type when its record is fetched, once, before any condition is judged.

| Type | Read from text | Now |
|---|---|---|
| `int` | the first number in the text: `1,240`, `175 min` | yes. A fraction is dropped, and the record is reported |
| `decimal`, `double` | the same: `$120,000.50`, `(2.50)` is −2.50, `1.2E3` | yes. A JSON source's number is read as a `double` first, so a `decimal` past 15 digits must be sent as text |
| `boolean` | `true` `yes` `y` `1`, `false` `no` `n` `0` | yes |
| `date` | `2026-03-31`, or as `format:` says | text is kept |
| `time` | `09:00`, `09:00:30.5` | text is kept |
| `timestamp` | `2026-03-31T09:00:00`, or with a space, as SQL writes it | text is kept |
| `datetime` | the same with `Z` or an offset ([RFC 3339](https://www.rfc-editor.org/rfc/rfc3339)) | text is kept |
| `duration` | ISO 8601: `P30D`, `PT15M` | text is kept |

- **A value that cannot be read is kept as sent, and reported** as breaking its rule. SQL's `CAST` fails the statement.
  One bad row in a live source must not hide the rest. A comparison with such a value is unknown, so it matches nothing.
- **`format:` is a pattern** in the letters of Java's `DateTimeFormatter` (`dd/MM/yyyy`), on `date` and `datetime` now,
  and on `time` and `timestamp` next.
- **A `datetime` with no offset** is read as UTC, and validation of the record says so (**Next**). SQL would use the
  session's zone, which would make one stored record mean different moments to different callers.
- **A value is never rounded to fit.** One with more digits than `decimal(p,s)` allows is kept whole and reported.
  SQL leaves the choice of rounding or truncating to each product.

## 4. Comparing

- **Null is unknown**, as in SQL. `x = null` is never true. Use `IS NULL`. A condition that is unknown keeps no row.
- **Numbers compare by value across types**: `1`, `1.0` and `decimal` `1.00` are equal. Two `decimal`s, or a `decimal`
  and an `int`, compare exactly. With a `double` on either side, both are compared as `double`, as in SQL. A number
  sent down to an SQL source is still sent as a `double`, so past its 15th digit such a comparison is not yet exact (**Next**).
- **Text compares by Unicode code point**, with no collation, no case folding and no padding: `'a'` and `'a '` differ.
- **A date is not text.** `date` compares with `date`, `timestamp` with `timestamp`. A comparison of two different
  types is unknown.
- **Text compared with a property declared as a date or time**, whether written in the query, passed as a parameter or
  worked out by it, is read as the property's type, as SQL's `CAST` reads it: `WHERE p.startsOn >= '2026-01-01'` means
  `>= date('2026-01-01')`. Text that cannot be read so is refused, with the reason. A stored value that cannot be read is
  kept as sent and reported, and matches nothing. An identity or join-key property keeps the source's spelling and is
  compared as text.
- **`datetime` values compare as moments**: `10:00+02:00` equals `08:00Z`, as in SQL (**Next**). Now `=` also needs the
  same offset, as Neo4j does, and `<` puts one of the two first. `timestamp` and `datetime` do not compare.
- **`duration` values** of months and of seconds do not compare with each other, as SQL's two kinds of `INTERVAL` do not.

## 5. Arithmetic

| | Result |
|---|---|
| `int` with `int` | `int`. Past the range is an error, as in SQL. `/` drops the remainder |
| `decimal` with `decimal` or `int` | `decimal`, exact for `+`, `-` and `*` |
| `decimal` `/` | `decimal` to 34 digits, rounded half to even. SQL leaves this to each product |
| anything with `double` | `double` |
| a number written in a query, such as `1.1` | exact beside a `decimal`, as SQL reads it; otherwise `double` |
| `date` with `duration` | `date`. A month added to 31 January is the last day of February |

`sum` keeps the type of what it adds, so a total of `decimal` is exact. `avg` of `decimal` is `decimal`, and
of `int` is `double`. `count` is `int`. `min` and `max` give one of the values.

**Money.** Declare `decimal(p,s)` and a [`currency`](DECLARING_TYPES.md#property-measures--unit-currency-format), or an
`int` with `unit: cents`. Never `number` or `double`: `0.1 + 0.2` is `0.30000000000000004`.
The number of minor units in a currency is [ISO 4217](https://www.iso.org/iso-4217-currency-codes.html)'s: 2 for GBP,
0 for JPY, 3 for KWD.

## 6. Rules on a property

| Realm | SQL | Note |
|---|---|---|
| `required: true` | `NOT NULL` | reported, not refused, for a record that was fetched |
| `identity: true` | `PRIMARY KEY` | |
| `values: [...]` | `CHECK (x IN (...))` | |
| `range` | `CHECK (x BETWEEN a AND b)` | both ends included, as in SQL |
| `maxLength: n` | `CHARACTER VARYING(n)` | counted in characters (**Next**; now a character outside the Basic Multilingual Plane counts as two) |
| `pattern` | `CHECK (x SIMILAR TO ...)` | the **whole** value must match, as in SQL's `SIMILAR TO` and in XSD. JSON Schema and SHACL match any part, so an exporter to either writes `^(?:...)$` |
| `periods` | `PERIOD FOR` | [Periods](DECLARING_TYPES.md#periods--validtime-and-systemtime): the start is included and the end is not |

## 7. To and from other systems

**From an SQL column.**

| SQL column | `type:` | Now |
|---|---|---|
| `SMALLINT`, `INTEGER`, `BIGINT` | `int` | yes |
| `NUMERIC(p,0)`, `DECIMAL(p,0)`, `p` up to 18 | `int` | yes |
| any other `NUMERIC(p,s)`, `DECIMAL(p,s)` | `decimal(p,s)` | learned as `number`, so digits past the 15th are lost until the realm declares `decimal(p,s)` |
| `REAL`, `FLOAT`, `DOUBLE PRECISION` | `double` | yes, written `number` |
| `CHARACTER`, `CHARACTER VARYING`, `CLOB` | `string` | yes |
| `BOOLEAN` | `boolean` | yes |
| `DATE` | `date` | yes |
| `TIME` | `time` | read as a time, and not declared |
| `TIMESTAMP` | `timestamp` | yes, written `localdatetime` |
| `TIMESTAMP WITH TIME ZONE` | `datetime` | yes |
| `INTERVAL` | `duration` | text |

Products use the names differently. MySQL's and SQL Server's `DATETIME` has no zone, so it is a `timestamp` here;
MySQL's `TIMESTAMP` is a moment, so it is a `datetime`. The column decides, never its name alone.

**In JSON.** `int`, `decimal` and `double` are numbers, and `decimal` is written with all its digits. A date
or a time is a string in its ISO 8601 form. JavaScript reads every JSON number as a `double`, so a program that needs a
`decimal`'s 16th digit, or an `int` past 2⁵³, must not go through a JavaScript number. The
[publisher protocol](PUBLISHERS.md) sends them as strings for that reason.

**In OWL and SHACL.** The XSD column of §1. An import reads `xsd:decimal` as `decimal` (**Next**; now `number`).

**To a Neo4j or Bolt client.** The protocol has no exact decimal, so a `decimal` goes out as a `double`.

## 8. Where a realm differs from SQL

| SQL | Realm | Why |
|---|---|---|
| a value that does not convert fails the statement | it is kept and reported | one bad row in a live source must not hide the others |
| a comparison of text with a date is an error | text beside a declared date or time is read as the property's type, and refused when it cannot be; otherwise unknown | queries are Cypher, and are often written by a model |
| `sum` over no rows is null | 0 | openCypher |
| a `sum` of integers past the range is an error | it carries on as `double` | openCypher. `+` is an error, as in SQL |
| text compares under a collation | by code point | the answer must not depend on the machine |
| `CHARACTER(n)` pads with spaces | there is no fixed-length text | |
| `TIMESTAMP` becomes `TIMESTAMP WITH TIME ZONE` through the session's zone | UTC | one record, one meaning |
| `INTEGER` may be 32 bits | `int` is always 64 | as GQL's `INT64` |
| `BINARY`, `ARRAY` of `ARRAY`, `ROW`, `JSON`, `XML` | cannot be declared | a graph property holds a scalar or a list of scalars |
