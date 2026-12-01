/**
 * 1.2.4 (Combat Tools 2.2.5+ enhanced copies):
 *  - summons/native.mjs `nativeSummonAllowed` accepts the `dsct.signatureSummon` special effect (Enhanced Cavalry Call):
 *    the hero's signature portfolio entry (cost null), count within the effect's, effects only from that entry's advancement;
 *  - ui/ct-duplicates.mjs hides the system's Summon button (`performSummon`) only on a card with the suite's own summon row.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const paths = createRequire(import.meta.url)("./paths.cjs");
const imp = p => import(pathToFileURL(paths.SCRIPTS + p).href);
globalThis.__HARNESS_SKIP_SCENARIOS__ = true;
await import("./harness.mjs");
const native = await imp("summons/native.mjs");
const dup = await imp("ui/ct-duplicates.mjs");
const { sign } = await imp("engine/ledger.mjs");

const MOD = "stef-ds-automation";
const HID = "ds-auto-hidden-native";

/* ---------- gate ---------- */
const SIG = "Compendium.x.minions.Actor.sigminion0000001";
const OTHER = "Compendium.x.minions.Actor.otherminion00001";
const COSTED = "Compendium.x.minions.Actor.costedminion0001";
const ADV = "Item.adv00000000000a";
const advDoc = { effects: [{ uuid: "ActiveEffect.e1" }, { uuid: "ActiveEffect.e2" }] };
globalThis.fromUuidSync = u => (u === ADV ? advDoc : null);
const effectsList = list => { const c = new Map(); c.contents = list; return c; };
const heroItem = (effects, portfolios) => ({
  dsid: "cavalry-call", uuid: "Item.cav", system: { effects: effectsList(effects), _dsid: "cavalry-call" },
  actor: { system: { _summonPortfolios: portfolios } },
});
const portfolios = {
  "other-ability": [{ uuid: COSTED, cost: 2, advancementUuid: ADV }],
  "sig-ability": [{ uuid: SIG, cost: null, advancementUuid: ADV }, { uuid: COSTED, cost: 1, advancementUuid: ADV }],
};
const sigEffect = { type: "dsct.signatureSummon", summoning: { count: 6 } };
const item = heroItem([{ type: "base" }, sigEffect], portfolios);
const gate = (it, o) => native.nativeSummonAllowed(it, { effectUuids: [], ...o });

assert.deepEqual(gate(item, { actorUuid: SIG, count: 6 }), { ok: true, portfolio: false }, "signature entry, full count");
assert.equal(gate(item, { actorUuid: SIG, count: 1 }).ok, true, "lower count");
assert.equal(gate(item, { actorUuid: SIG, count: 7 }).ok, false, "count above the effect's");
assert.equal(gate(item, { actorUuid: OTHER, count: 1 }).ok, false, "actor not in the portfolio");
assert.equal(gate(item, { actorUuid: COSTED, count: 1 }).ok, false, "costed portfolio entry is not the signature");
assert.equal(gate(item, { actorUuid: SIG, count: 2, effectUuids: ["ActiveEffect.e1", "ActiveEffect.e2"] }).ok, true, "effects of the entry's advancement");
assert.equal(gate(item, { actorUuid: SIG, count: 2, effectUuids: ["ActiveEffect.evil"] }).ok, false, "foreign effect refused");
assert.equal(gate(heroItem([{ type: "base" }], portfolios), { actorUuid: SIG, count: 1 }).ok, false, "no signatureSummon effect: refused");
assert.equal(gate(heroItem([sigEffect], { "x": [{ uuid: SIG, cost: 3, advancementUuid: ADV }] }), { actorUuid: SIG, count: 1 }).ok, false, "no cost-null entry: refused");
assert.equal(gate(heroItem([sigEffect], {}), { actorUuid: SIG, count: 1 }).ok, false, "no portfolio at all");
// Existing branches stay as they were.
assert.equal(gate(heroItem([{ type: "summon", summoning: { pool: new Set([OTHER]), count: 1 } }], {}), { actorUuid: OTHER, count: 1 }).ok, true, "summon pool branch");
assert.equal(gate(heroItem([{ type: "summon", summoning: { pool: new Set([OTHER]), count: 1 } }], {}), { actorUuid: SIG, count: 1 }).ok, false);
console.log("ok nativeSummonAllowed: dsct.signatureSummon");

/* ---------- hide rule ---------- */
class El {
  constructor(tag, { cls = "", data = {} } = {}) {
    this.tag = tag; this.kids = []; this.parent = null;
    this.classes = new Set(cls.split(/\s+/).filter(Boolean));
    this.classList = { add: c => this.classes.add(c), remove: c => this.classes.delete(c), contains: c => this.classes.has(c) };
    this.dataset = { ...data };
  }
  append(...els) { for (const e of els) { e.parent = this; this.kids.push(e); } return this; }
  matches(sel) {
    if (sel.includes(",")) return sel.split(",").some(x => this.matches(x.trim()));
    const m = sel.match(/^([a-z-]+)?((?:\.[\w-]+)*)((?:\[[^\]]+\])*)$/);
    if (!m) return false;
    if (m[1] && m[1] !== this.tag) return false;
    if (![...m[2].matchAll(/\.([\w-]+)/g)].every(([, c]) => this.classes.has(c))) return false;
    return [...m[3].matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([, attr, v]) => {
      const key = attr.replace(/^data-/, "").replace(/-(\w)/g, (_a, c) => c.toUpperCase());
      return v === undefined ? key in this.dataset : this.dataset[key] === v;
    });
  }
  closest(sel) { for (let e = this; e; e = e.parent) if (e.matches?.(sel)) return e; return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = el => { for (const k of el.kids ?? []) { if (k.matches(sel)) out.push(k); walk(k); } };
    walk(this);
    return out;
  }
}
function card(ops) {
  const li = new El("li", { cls: "chat-message" });
  const summon = new El("button", { data: { action: "performSummon" } });
  const other = new El("button", { data: { action: "somethingElse" } });
  li.append(summon, other);
  const res = { shape: "targetResult", createdAt: Date.now(), resolvedAt: Date.now(), ops };
  const message = { id: "msg0000000000038", timestamp: Date.now(), flags: { [MOD]: { resolution: res } }, system: { parts: new Map() }, getFlag: () => undefined };
  sign(message);
  return { li, summon, other, message };
}
{
  const c = card({ s: { opId: "s", kind: "summon", status: "pending", targetKeys: ["t"] } });
  assert.equal(dup.cardHasSummonRow(c.message), true);
  assert.equal(dup.hideCtDuplicates(c.message, c.li), 1);
  assert.ok(c.summon.classes.has(HID), "native Summon hidden next to the suite's summon row");
  assert.ok(!c.other.classes.has(HID), "other buttons untouched");
  assert.equal(dup.onCaptureClick({ target: c.summon, isTrusted: true, preventDefault() {}, stopImmediatePropagation() {} }), true, "click swallowed");

  const bare = card({ d: { opId: "d", kind: "damage", status: "applied", targetKeys: ["t"] } });
  assert.equal(dup.cardHasSummonRow(bare.message), false);
  assert.equal(dup.hideCtDuplicates(bare.message, bare.li), 0);
  assert.ok(!bare.summon.classes.has(HID), "no suite summon row: native Summon stays");
  assert.equal(dup.onCaptureClick({ target: bare.summon, isTrusted: true, preventDefault() {}, stopImmediatePropagation() {} }), false, "click goes through");

  // Idempotent / removed again if the row disappears.
  delete c.message.flags[MOD].resolution.ops.s;
  dup.hideCtDuplicates(c.message, c.li);
  assert.ok(!c.summon.classes.has(HID), "shown again without the row");
  console.log("ok hide native Summon only with a suite summon row");
}
console.log("harness38 passed");
