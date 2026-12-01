/**
 * 1.2.3: Draw Steel allows an infinite ("all") damage immunity (Infinity in prepared data). JSON turns Infinity into null,
 * so a stored op keeps `immunityAll: true` (immunity 0) and the card says "immunity all". The maths stays max(0, amount + weakness - immunity).
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const paths = createRequire(import.meta.url)("./paths.cjs");
const imp = p => import(pathToFileURL(paths.SCRIPTS + p).href);
globalThis.__HARNESS_SKIP_SCENARIOS__ = true;
await import("./harness.mjs");

const dmg = await imp("engine/damage.mjs");
const { immunityFields } = await imp("engine/keys.mjs");
const { opDetail } = await imp("parts/view.mjs");

const SYSTEM_ALL = "DRAW_STEEL.Actor.base.FIELDS.damage.immunities.allAmount";
const target = (immunity, weakness = 0) => ({
  uuid: "Actor.immune00000000001", name: "Immune", system: {
    stamina: { value: 30, temporary: 0 },
    calculateImmunityAndWeakness: () => ({ immunity, weakness }),
    async takeDamage(amount) { this.stamina.value -= Math.max(0, amount + weakness - immunity); },
  },
});
const run = async (actor, extra = {}) => {
  globalThis.fromUuidSync = u => (u === actor.uuid ? actor : null);
  const res = { targets: { t1: { actorUuid: actor.uuid } }, ops: {} };
  const op = { opId: "o1", kind: "damage", synthetic: true, rawAmount: 7, type: "fire", ignoredImmunities: [], targetKeys: ["t1"], ...extra };
  return { res, op, patch: await dmg.applyDamageOp({}, res, op) };
};

// helper
assert.deepEqual({ ...immunityFields(Infinity) }, { immunity: 0, immunityAll: true });
assert.equal(immunityFields(3).immunity, 3);
assert.equal(immunityFields(3).immunityAll, undefined);
assert.equal(immunityFields(undefined).immunityAll, undefined); // no immunity is not "all"
assert.equal(immunityFields(undefined).immunity, 0);

// infinite immunity: nothing is dealt, the stored op survives JSON with the marker
{
  const actor = target(Infinity);
  const { patch } = await run(actor);
  assert.equal(patch.finalAmount, 0);
  assert.equal(actor.system.stamina.value, 30);
  assert.equal(patch.immunityAll, true);
  const stored = JSON.parse(JSON.stringify({ kind: "damage", status: "applied", targetKeys: ["t1"], ...patch }));
  assert.equal(stored.immunityAll, true);
  assert.equal(stored.finalAmount, 0);
  assert.notEqual(stored.immunity, null);
  const res = { targets: {}, ops: {} };
  const text = opDetail(res, stored);
  assert.ok(text.includes("DSAUTO.Card.Immunity"), text);
  assert.ok(text.includes(SYSTEM_ALL) || text.includes("all"), text);
}
// infinite immunity with weakness still deals nothing; a surge row stays 0
{
  const { patch } = await run(target(Infinity, 5));
  assert.equal(patch.finalAmount, 0);
}
// finite immunity unchanged
{
  const actor = target(2);
  const { patch } = await run(actor);
  assert.equal(patch.immunity, 2);
  assert.ok(!patch.immunityAll);
  assert.equal(patch.finalAmount, 5);
  const text = opDetail({ targets: {}, ops: {} }, JSON.parse(JSON.stringify({ kind: "damage", status: "applied", targetKeys: ["t1"], ...patch })));
  assert.ok(text.includes("DSAUTO.Card.Immunity") && text.includes('"value":2'), text);
}
console.log("ok infinite immunity (all) stored with a marker, shown on the card, maths unchanged");
