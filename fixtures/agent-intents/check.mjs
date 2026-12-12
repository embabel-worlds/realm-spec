// Plays every case in cases.json against the reference model and reports any difference.
// Run with: node fixtures/agent-intents/check.mjs
import { readFileSync } from "node:fs";
import { Host, Realm } from "./reference.mjs";

const file = new URL("./cases.json", import.meta.url);
const { cases } = JSON.parse(readFileSync(file, "utf8"));
let failures = 0;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const byRow = (list) => [...list].sort((x, y) => (x.row + JSON.stringify(x) < y.row + JSON.stringify(y) ? -1 : 1));

for (const c of cases) {
  const realm = new Realm();
  const host = new Host(realm);
  const alias = new Map();
  const fail = (i, msg) => { failures++; console.log("FAIL " + c.name + " step " + (i + 1) + ": " + msg); };
  c.steps.forEach((s, i) => {
    host.log = [];
    switch (s.do) {
      case "begin": host.begin(s.invocation, s.top !== false); break;
      case "mint": {
        const r = host.mint(s.invocation, s.command, s.decision);
        if (r.ticket && s.as) alias.set(s.as, r.ticket);
        const got = r.refused ? { refused: r.refused } : { ticket: true };
        if (s.expect && !same(got, s.expect)) fail(i, "mint answered " + JSON.stringify(got));
        break;
      }
      case "hostCall": {
        const r = host.hostCall(s.invocation, s.name);
        const got = r.refused ? { refused: r.refused } : { ok: true };
        if (!same(got, s.expect)) fail(i, s.name + " answered " + JSON.stringify(got));
        break;
      }
      case "commit": {
        const n = realm.publish(s.invocation, (g) => {
          for (const row of s.rows ?? []) {
            const ticket = alias.get(row.ticket) ?? row.ticket;
            const digest = row.digestOf ? host.offers.get(alias.get(row.digestOf)).digest : row.digest;
            g.rows.set(row.row, { row: row.row, ticket, key: row.key, digest, subject: row.subject });
          }
          for (const [k, v] of Object.entries(s.marks ?? {})) g.marks.set(k, v);
        });
        if (s.end !== false) host.end(s.invocation, n, s.witness !== false);
        break;
      }
      case "end": host.end(s.invocation, null); break;
      case "restart": host.restart(); break;
      case "fault": Object.assign(realm.faults, s.set); break;
      case "trim": realm.trimmedBefore = s.before; break;
      case "switch": host.open = s.open; break;
      case "reconcile": host.reconcile(); break;
      default: fail(i, "unknown step " + s.do);
    }
    const e = s.expect ?? {};
    if (s.do === "reconcile" || s.do === "restart" || s.do === "commit" || s.do === "end") {
      const settles = host.log.filter((x) => x.settle).map((x) => ({ row: x.settle, answer: x.answer, result: x.result }));
      const releases = host.log.filter((x) => x.release).map((x) => ({ row: x.release, result: x.result }));
      const decisions = host.log.filter((x) => x.decided).length;
      // The contract fixes no order between rows, so neither does the comparison.
      if (e.settles && !same(byRow(settles), byRow(e.settles))) fail(i, "settles were " + JSON.stringify(settles));
      if (e.releases && !same(byRow(releases), byRow(e.releases))) fail(i, "releases were " + JSON.stringify(releases));
      if (e.decisions !== undefined && decisions !== e.decisions) fail(i, "decided " + decisions + " times");
    }
    for (const [t, state] of Object.entries(e.offers ?? {})) {
      const o = host.offers.get(alias.get(t));
      if (!o || o.state !== state) fail(i, t + " is " + (o ? o.state : "missing") + ", expected " + state);
    }
    for (const [row, want] of Object.entries(e.realmRows ?? {})) {
      const r = realm.head().rows.get(row);
      const got = r ? (r.settled ? "settled" : "unsettled") : "deleted";
      if (got !== want) fail(i, "row " + row + " is " + got + ", expected " + want);
    }
  });
}

console.log(cases.length + " cases, " + failures + " failures");
if (failures) process.exitCode = 1;
