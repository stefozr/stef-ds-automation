/**
 * 1.2.4: `isFlying(actor)` (engine/flying.mjs) answers like Combat Tools 2.2.7.1's `isFlyingNow`: the Fly status counts only
 * when the creature can really fly (fly speed or hover, not prone / restrained, speed above 0), or when the CT world
 * setting `flyStatusFlies` is on. The forced-movement plan and the synthetic card use it for `flying`.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const paths = createRequire(import.meta.url)("./paths.cjs");
const imp = p => import(pathToFileURL(paths.SCRIPTS + p).href);
globalThis.__HARNESS_SKIP_SCENARIOS__ = true;
await import("./harness.mjs");

const { isFlying } = await imp("engine/flying.mjs");
const dsct = await imp("compat/dsct.mjs");
const CT = "draw-steel-combat-tools";

const actor = ({ statuses = [], types = ["walk"], value = 6, hover = false } = {}) => ({
  statuses: new Set(statuses),
  system: { movement: { types: new Set(types), value, hover } },
});
const flyer = (extra = {}) => actor({ statuses: ["fly"], types: ["walk", "fly"], ...extra });

// CT absent: the local mirror with flyStatusFlies off.
dsct.setDsctIsFlyingNow(null);
game.modules.delete(CT);
assert.equal(isFlying(flyer()), true, "Fly status + fly speed");
assert.equal(isFlying(flyer({ hover: true })), true, "hover");
assert.equal(isFlying({ statuses: new Set(["fly", "prone"]), system: flyer().system }), false, "Fly + prone");
assert.equal(isFlying({ statuses: new Set(["fly", "restrained"]), system: flyer().system }), false, "Fly + restrained");
assert.equal(isFlying(flyer({ value: 0 })), false, "Fly + speed 0");
assert.equal(isFlying(actor({ statuses: ["fly"] })), false, "Fly without a fly speed");
assert.equal(isFlying(actor({ types: ["walk", "fly"] })), false, "fly speed without the Fly status");
assert.equal(isFlying(actor()), false, "no Fly status");
assert.equal(isFlying(null), false);
assert.equal(isFlying({}), false);
console.log("ok local rule, CT absent");

// CT active with flyStatusFlies registered: the bare status counts (still not prone / restrained / speed 0).
game.modules.set(CT, { active: true, version: "2.2.7.1" });
game.settings.register(CT, "flyStatusFlies", { default: false });
assert.equal(isFlying(actor({ statuses: ["fly"] })), false, "setting off");
await game.settings.set(CT, "flyStatusFlies", true);
assert.equal(isFlying(actor({ statuses: ["fly"] })), true, "setting on: Fly without a fly speed");
assert.equal(isFlying({ statuses: new Set(["fly", "prone"]), system: actor().system }), false, "setting on, prone");
assert.equal(isFlying(actor({ statuses: ["fly"], value: 0 })), false, "setting on, speed 0");
assert.equal(isFlying(actor()), false, "setting on, no Fly status");
await game.settings.set(CT, "flyStatusFlies", false);
console.log("ok flyStatusFlies");

// CT accessor wins when present.
const seen = [];
dsct.setDsctIsFlyingNow(a => { seen.push(a); return true; });
const grounded = actor();
assert.equal(isFlying(grounded), true, "CT answer used");
assert.deepEqual(seen, [grounded]);
dsct.setDsctIsFlyingNow(() => false);
assert.equal(isFlying(flyer()), false, "CT says no");
dsct.setDsctIsFlyingNow(() => { throw new Error("boom"); });
assert.equal(isFlying(flyer()), true, "a throwing accessor falls back to the local rule");
dsct.setDsctIsFlyingNow("nope");
assert.equal(dsct.dsctIsFlyingNow(), null, "non-function ignored");
console.log("ok CT accessor");


console.log("harness39 done");
process.exit(0);
