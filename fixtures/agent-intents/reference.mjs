// A reference model of the agent sessions intent contract (AGENT_SESSIONS.md, sections 5 to 7).
// It plays both sides, the host and a realm, so the conformance cases in cases.json can be checked
// here. A host implementation copies cases.json byte-equal and drives its own reconciler with it.
import { createHash } from "node:crypto";

const canonical = (v) =>
  Array.isArray(v)
    ? "[" + v.map(canonical).join(",") + "]"
    : v && typeof v === "object"
      ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}"
      : JSON.stringify(v);
export const digest = (v) => "sha256:" + createHash("sha256").update(canonical(v)).digest("hex");
const subjectKey = (s) => s.kind + ":" + s.ref;

// The realm side: a store published as numbered generations, and the three intent handlers.
export class Realm {
  constructor() {
    this.gens = [{ n: 0, by: null, rows: new Map(), marks: new Map() }];
    this.trimmedBefore = 0;
    this.faults = { readFails: 0, settleFails: 0, settleAckLost: 0 };
  }
  head() { return this.gens[this.gens.length - 1]; }
  at(n) {
    if (n < this.trimmedBefore) return undefined;
    return this.gens.find((g) => g.n === n);
  }
  publish(by, change) {
    const prev = this.head();
    const next = { n: prev.n + 1, by, rows: new Map([...prev.rows].map(([k, r]) => [k, { ...r }])), marks: new Map(prev.marks) };
    change(next);
    this.gens.push(next);
    return next.n;
  }
  read(n, ticket, subject) {
    if (this.faults.readFails > 0) { this.faults.readFails--; throw new Error("read failed"); }
    const g = this.at(n);
    if (!g) throw Object.assign(new Error("that generation is no longer kept"), { code: "HISTORY_GONE" });
    const rows = [...g.rows.values()].filter((r) => (ticket === "*" ? !r.settled : r.ticket === ticket));
    return { rows: rows.map((r) => ({ ...r })), subjectMark: subject ? g.marks.get(subjectKey(subject)) ?? null : null };
  }
  settle(ticket, row, answer, answerDigest) {
    if (this.faults.settleFails > 0) { this.faults.settleFails--; throw new Error("settle failed"); }
    const r = this.head().rows.get(row);
    if (!r || r.ticket !== ticket) return { result: "gone" };
    if (r.settled) return { result: "already", answerDigest: r.settled };
    this.publish("settle", (g) => { const x = g.rows.get(row); x.settled = answerDigest; x.answer = answer; });
    if (this.faults.settleAckLost > 0) { this.faults.settleAckLost--; throw new Error("answer lost after the realm committed"); }
    return { result: "applied" };
  }
  release(ticket, row) {
    const r = this.head().rows.get(row);
    if (!r || r.ticket !== ticket) return { result: "gone" };
    if (!r.settled) throw new Error("release of a row that is not settled");
    this.publish("release", (g) => g.rows.delete(row));
    return { result: "released" };
  }
}

// The host side: offers, the hold, the witness, pinned reads, one decision, settle and release.
export class Host {
  constructor(realm) {
    this.realm = realm;
    this.open = true;
    this.offers = new Map();      // durable
    this.invocations = new Map(); // lost on restart
    this.count = 0;
    this.log = [];
  }
  begin(id, top) { this.invocations.set(id, { top, ticket: null }); }
  hostCall(id, name) {
    const inv = this.invocations.get(id);
    if (inv?.ticket) return { refused: "TICKET_HELD" };
    return { ok: name };
  }
  mint(id, command, decision) {
    const inv = this.invocations.get(id);
    if (!inv) throw new Error("no such invocation " + id);
    if (inv.ticket) return { refused: "TICKET_HELD" };
    if (!inv.top) return { refused: "NOT_TOP_LEVEL" };
    if (!this.open && command.op !== "stop") return { refused: "RELAY_CLOSED" };
    const ticket = "tk-" + ++this.count;
    const d = digest(command);
    inv.ticket = ticket;
    this.offers.set(ticket, { ticket, state: "issued", invocation: id, headAtIssue: this.realm.head().n, command, digest: d, decision, generation: null, row: null, answer: null, reason: null });
    return { ticket, digest: d };
  }
  end(id, published, witness = true) {
    const inv = this.invocations.get(id);
    if (!inv) return;
    this.invocations.delete(id);
    if (!inv.ticket || !witness) return;
    const o = this.offers.get(inv.ticket);
    if (published == null) { o.state = "void"; o.reason = "the invocation published nothing"; }
    else { o.state = "published"; o.generation = published; }
  }
  restart() {
    this.invocations.clear();
    for (const o of this.offers.values()) {
      if (o.state !== "issued") continue;
      if (this.realm.trimmedBefore > o.headAtIssue + 1) { o.state = "unknown"; continue; }
      const g = this.realm.gens.find((x) => x.n > o.headAtIssue && x.by === o.invocation);
      if (g) { o.state = "published"; o.generation = g.n; }
      else { o.state = "void"; o.reason = "the invocation published nothing"; }
    }
  }
  answerFor(o) {
    // A RELAY_CLOSED refusal is a decision like any other: it is stored and replayed.
    this.log.push({ decided: o.ticket });
    if (!this.open && o.command.op !== "stop") return { refusal: { code: "RELAY_CLOSED", reason: "Agent sessions are switched off." } };
    return o.decision ?? { receipt: { commandId: "c-" + o.ticket, runId: "r-" + o.ticket, state: "accepted" } };
  }
  bind(o) {
    let now, before;
    try {
      now = this.realm.read(o.generation, o.ticket, o.command.subject);
      before = this.realm.read(o.generation - 1, o.ticket, o.command.subject);
    } catch (e) {
      // Branch on the code, never the message: a transient failure that happens to say "gone" is not lost history.
      if (e && e.code === "HISTORY_GONE") o.state = "unknown";
      return; // a read that fails is not an answer
    }
    const rows = now.rows.filter((r) => !before.rows.some((b) => b.row === r.row));
    const void_ = (reason) => { o.state = "void"; o.reason = reason; };
    if (before.rows.length > 0) return void_("the ticket was already in the store before this commit");
    if (rows.length === 0) return void_("no intent row carries the ticket");
    if (rows.length > 1) return void_("two rows carry the ticket in one commit");
    const r = rows[0];
    if (r.digest !== o.digest || subjectKey(r.subject) !== subjectKey(o.command.subject)) return void_("the row does not match the command");
    if (now.subjectMark === before.subjectMark) return void_("the subject mark did not move");
    o.row = r.row;
    o.answer = this.answerFor(o);
    o.answerDigest = digest(o.answer);
    o.state = "answered";
  }
  settleOne(ticket, row, answer, offer) {
    const ad = digest(answer);
    let res;
    try { res = this.realm.settle(ticket, row, answer, ad); }
    catch { this.log.push({ settle: row, answer: answer.receipt ? "receipt" : answer.refusal.code, result: "failed" }); return false; }
    this.log.push({ settle: row, answer: answer.receipt ? "receipt" : answer.refusal.code, result: res.result });
    if (res.result === "applied" || (res.result === "already" && res.answerDigest === ad)) return true;
    if (offer && res.result === "gone") { offer.state = "unacknowledged"; return false; }
    if (offer && res.result === "already") { offer.state = "broken"; return false; }
    return res.result === "already";
  }
  releaseOne(ticket, row) {
    const res = this.realm.release(ticket, row);
    this.log.push({ release: row, result: res.result });
  }
  reconcile() {
    for (const o of this.offers.values()) {
      if (o.state === "published") this.bind(o);
      if (o.state === "answered" && this.settleOne(o.ticket, o.row, o.answer, o)) o.state = "settled";
      if (o.state === "settled") { this.releaseOne(o.ticket, o.row); o.state = "released"; }
    }
    // Leftover rows: any unsettled row that is not the bound row of a live offer.
    let left;
    try { left = this.realm.read(this.realm.head().n, "*", null).rows; } catch { return; }
    for (const r of left) {
      const o = this.offers.get(r.ticket);
      if (o && o.row === r.row) continue;
      if (o && (o.state === "issued" || o.state === "published" || o.state === "unknown")) continue;
      const code = !o ? "TICKET_UNKNOWN" : o.state === "void" ? "TICKET_VOID" : "TICKET_SPENT";
      const answer = { refusal: { code, reason: o?.reason ?? code } };
      if (this.settleOne(r.ticket, r.row, answer, null)) this.releaseOne(r.ticket, r.row);
    }
  }
}
