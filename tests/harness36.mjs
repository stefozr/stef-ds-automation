/**
 * 1.2.4: Mark's `end.sourceDying` (Draw Steel 1.2.3). The system only sets duration.expired on such an effect (core
 * expiryAction "update"), so the tracker's onSourceDying (triggers/trackers.mjs) still removes it, flagged or not, and
 * treats an already-gone effect as done (no error log).
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const paths = createRequire(import.meta.url)("./paths.cjs");
const imp = p => import(pathToFileURL(paths.SCRIPTS + p).href);
globalThis.__HARNESS_SKIP_SCENARIOS__ = true;
await import("./harness.mjs");

const trackers = await imp("triggers/trackers.mjs");
const registry = await imp("library/registry.mjs");
const logMod = await imp("log.mjs");

const MOD = "stef-ds-automation";
const MARKED = "YW2JEdoDPd0XlaII";
for (const k of ["enabled", "triggersEnabled", "triggerTrackers"]) await game.settings.set(MOD, k, true);
await game.settings.set(MOD, "deferToTriggersModule", false);
game.modules.delete("draw-steel-triggers");

let n = 0;
const id16 = () => `x${String(++n).padStart(15, "0")}`;
function effectsOf(list) {
  const c = new Map();
  c.get = k => list.find(e => e.id === k);
  c[Symbol.iterator] = () => list[Symbol.iterator]();
  return c;
}
const actors = [];
function mkActor(name) {
  const a = { uuid: `Actor.${id16()}`, name, type: "npc", items: [], flags: {}, statuses: new Set(), system: { stamina: { value: 10 } } };
  a.effectList = [];
  a.effects = effectsOf(a.effectList);
  a.deleteCalls = [];
  a.deleteEmbeddedDocuments = async (_t, ids) => {
    a.deleteCalls.push([...ids]);
    for (const i of ids) {
      const e = a.effectList.find(x => x.id === i);
      if (!e) throw new Error(`ActiveEffect "${i}" does not exist!`);
      a.effectList.splice(a.effectList.indexOf(e), 1);
    }
  };
  actors.push(a);
  return a;
}
const tactician = mkActor("Tactician");
tactician.type = "hero";
const markItem = { uuid: `${tactician.uuid}.Item.${id16()}`, name: "Mark", type: "ability", actor: tactician, flags: {}, system: { type: "maneuver", _dsid: "mark" } };
tactician.items.push(markItem);
game.actors = actors;
game.scenes.get = () => null;
registry.registerSource({
  id: "t36",
  overlays: [{
    key: "ability:mark", version: "1.2.0", name: "Mark",
    effects: [{ id: "marked", type: "condition", effect: MARKED }],
    trackers: [{ id: "marked", effect: MARKED, onZero: "retarget", endPrevious: true, endOnSourceDying: true }],
  }],
});

const markOn = (actor, sourceDying) => {
  const e = { id: MARKED, origin: markItem.uuid, disabled: false, flags: {}, system: sourceDying === undefined ? {} : { end: { sourceDying } } };
  actor.effectList.push(e);
  return e;
};

/* flagged effect (1.2.3 item): still removed (the system would only mark it expired) */
{
  const goblin = mkActor("Flagged Goblin");
  markOn(goblin, true);
  await trackers.onSourceDying(tactician);
  assert.equal(goblin.effectList.length, 0, "end.sourceDying: true is removed too");
  console.log("ok flagged effect removed");
}

/* older item without the flag (absent, or explicitly false) */
{
  const old = mkActor("Old Goblin");
  markOn(old, undefined);
  const falsy = mkActor("False Goblin");
  markOn(falsy, false);
  await trackers.onSourceDying(tactician);
  assert.equal(old.effectList.length, 0, "flag absent: removed by the tracker");
  assert.equal(falsy.effectList.length, 0, "flag false: removed by the tracker");
  console.log("ok flag-less effect removed by the tracker");
}

/* an effect that is someone else's Mark is not touched */
{
  const rival = mkActor("Rival");
  const rivalItem = { uuid: `${rival.uuid}.Item.zz`, actor: rival };
  const g = mkActor("Other Goblin");
  g.effectList.push({ id: MARKED, origin: rivalItem.uuid, flags: {}, system: {} });
  await trackers.onSourceDying(tactician);
  assert.equal(g.deleteCalls.length, 0, "another tactician's Mark stays");
  console.log("ok other source untouched");
}

/* the effect vanishes between the check and the delete: success, no error logged */
{
  const racy = mkActor("Racy Goblin");
  const e = markOn(racy, undefined);
  const real = racy.deleteEmbeddedDocuments;
  racy.deleteEmbeddedDocuments = async (t, ids) => {
    racy.effectList.splice(racy.effectList.indexOf(e), 1); // the system / another hook got there first
    return real(t, ids);
  };
  const errors = [];
  const origErr = console.error;
  console.error = (...a) => errors.push(a);
  const origWarn = console.warn;
  console.warn = (...a) => errors.push(a);
  let threw = null;
  try { await trackers.onSourceDying(tactician); } catch (err) { threw = err; }
  console.error = origErr;
  console.warn = origWarn;
  assert.equal(threw, null, "no throw");
  assert.equal(racy.deleteCalls.length, 1, "the delete was attempted and raced");
  assert.deepEqual(errors, [], "a 'does not exist' race is not logged as an error");
  void logMod;
  console.log("ok concurrent removal is not an error");
}

console.log("harness36 done");
process.exit(0);
