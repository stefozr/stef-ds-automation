/**
 * Combat Tools 2.2.7 falls inside a forced move / teleport (system Falling message, `{op: "systemFall", messageId}` in the
 * undo log): the suite's undo reverses the fall first through Combat Tools' own `undoLinkedFall`, never hands the entry to
 * ctlib's replayUndo, and compares the token with where it LANDED (`linkedFallPosition`), not the mid-air spot.
 * Mocks on harness.mjs's world: tiny token / actor documents, a bridge that logs, a ctlib that applies the entries.
 */
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const paths = createRequire(import.meta.url)("./paths.cjs");
const imp = p => import(pathToFileURL(paths.SCRIPTS + p).href);
globalThis.__HARNESS_SKIP_SCENARIOS__ = true;
await import("./harness.mjs");

const dsct = await imp("compat/dsct.mjs");
const fm = await imp("delegation/forced-movement.mjs");
const tp = await imp("delegation/teleport.mjs");
const picker = await imp("delegation/forced-picker.mjs");

const G = 100;
const docs = new Map();
globalThis.fromUuidSync = u => docs.get(u) ?? null;
let n = 0;
function mkToken(x, y, elevation, stamina = 30) {
  const id = `tok${String(++n).padStart(13, "0")}`;
  const actor = { uuid: `Actor.${id}`, name: id, statuses: new Set(), isToken: false, system: { stamina: { value: stamina, temporary: 0, max: 30 } } };
  const doc = {
    id, uuid: `Scene.s.Token.${id}`, name: id, x, y, elevation, actor, parent: { id: "s" },
    async update(data) { Object.assign(this, data); return this; },
  };
  actor.token = doc;
  docs.set(doc.uuid, doc);
  docs.set(actor.uuid, actor);
  return doc;
}

const events = [];
const ctlibMock = {
  async replayUndo(entries) {
    events.push(`replay:${entries.map(e => e.op).join(",")}`);
    for (const e of entries) {
      const doc = fromUuidSync(e.uuid);
      if (e.op === "update") await doc.update(e.data);
      if (e.op === "stamina") { doc.system.stamina.value = e.prevValue; doc.system.stamina.temporary = e.prevTemp ?? 0; }
    }
  },
  damageBatch: f => f(),
};
globalThis.ctlib = ctlibMock;
game.modules.set("draw-steel-ctlib", { active: true });
game.modules.set("draw-steel-combat-tools", { active: true, api: {} });

/** A bridge like system-falls.mjs: messages with a landing once resolved; undo logs the id and heals / moves back. */
function bridge(msgs) {
  return {
    async undoLinkedFall(id) {
      events.push(`fall:${id}`);
      const m = msgs[id];
      if (!m || !m.landing) { if (m) m.undone = true; return; }
      m.undone = true;
      if (m.heal) m.actor.system.stamina.value += m.heal;
      Object.assign(m.token, m.from); // the fall's own undo log puts the token back where it fell from
      m.landing = null;
    },
    linkedFallPosition: id => msgs[id]?.landing ?? null,
  };
}

/* ---------- the bridge helpers ---------- */
dsct.setDsctFallBridge(null);
assert.equal(dsct.dsctFallBridge(), null, "no bridge (old Combat Tools)");
assert.deepEqual(dsct.dsctFallLinks([{ op: "update" }, { op: "systemFall", messageId: "a" }, { op: "systemFall", messageId: "b" }]), ["a", "b"]);
assert.deepEqual(dsct.withoutFallLinks([{ op: "systemFall", messageId: "a" }, { op: "update" }]), [{ op: "update" }]);
assert.equal(await dsct.dsctUndoLinkedFalls(["a"]), false, "no bridge: no-op");
assert.equal(dsct.dsctLandingPosition(["a"]), null);
assert.equal(await dsct.dsctAwaitFalls(["a"], 10), true, "no bridge: nothing to wait for");
dsct.setDsctFallBridge({ undoLinkedFall: 1 });
assert.equal(dsct.dsctFallBridge(), null, "a malformed module is not a bridge");
console.log("ok bridge helpers");

/* ---------- a fall resolved before the undo: fall undone first, landing is the expected position ---------- */
{
  const tok = mkToken(2 * G, 0, 5); // mid-air spot: the move ended here before the fall
  const msgs = { m1: { token: tok, actor: tok.actor, from: { x: 2 * G, y: 0, elevation: 5 }, landing: { x: 2 * G, y: 0, elevation: 0 }, heal: 6 } };
  dsct.setDsctFallBridge(bridge(msgs));
  tok.elevation = 0; // landed
  tok.actor.system.stamina.value = 20; // collision 4 + fall 6
  const log = [
    { op: "systemFall", messageId: "m1" },
    { op: "update", uuid: tok.uuid, data: { x: 0, y: 0, elevation: 0 }, options: { isUndo: true } },
    { op: "stamina", uuid: tok.actor.uuid, prevValue: 30, prevTemp: 0, squadGroupUuid: null, prevSquadHP: null },
  ];
  // recorded mid-air (before the landing); snapshot taken after the fall (fallSettled): 30 - 4 - 6 = 20
  const op = { kind: "forced", delegated: "dsct", undoLog: log, finalPos: { x: 2 * G, y: 0, elevation: 5 }, staminaAfter: [{ value: 20, temp: 0, squad: null }], fallSettled: true };
  events.length = 0;
  const res = await fm.undoForced(op);
  assert.equal(res.status, "undone");
  assert.equal(res.undoMode, null, "compared with the landing, not the mid-air spot: not positionKept");
  assert.deepEqual(events, ["fall:m1", "replay:update,stamina"], "fall first, replay never sees the systemFall entry");
  assert.deepEqual([tok.x, tok.y, tok.elevation], [0, 0, 0]);
  assert.equal(tok.actor.system.stamina.value, 30, "the fall's damage is healed once, not twice");
  console.log("ok undo: fall reversed first, landing position used");
}

/* ---------- the fall has not resolved yet: undoLinkedFall marks it, the move still undoes ---------- */
{
  const tok = mkToken(2 * G, 0, 5);
  const msgs = { m2: { token: tok, actor: tok.actor, from: {}, landing: null } };
  dsct.setDsctFallBridge(bridge(msgs));
  const log = [{ op: "systemFall", messageId: "m2" }, { op: "update", uuid: tok.uuid, data: { x: 0, y: 0, elevation: 0 }, options: { isUndo: true } }];
  events.length = 0;
  const res = await fm.undoForced({ kind: "forced", delegated: "dsct", undoLog: log, finalPos: { x: 2 * G, y: 0, elevation: 5 } });
  assert.equal(res.undoMode, null);
  assert.deepEqual(events, ["fall:m2", "replay:update"]);
  assert.equal(msgs.m2.undone, true, "the pending fall is cancelled");
  assert.equal(tok.x, 0);
  console.log("ok undo: unresolved fall");
}

/* ---------- the creature moved after the landing: it stays, the fall's damage is still undone ---------- */
{
  const tok = mkToken(2 * G, 0, 0);
  const msgs = { m3: { token: tok, actor: tok.actor, from: { x: 2 * G, y: 0, elevation: 5 }, landing: { x: 2 * G, y: 0, elevation: 0 }, heal: 6 } };
  dsct.setDsctFallBridge(bridge(msgs));
  tok.x = 4 * G; // walked on since
  tok.actor.system.stamina.value = 24;
  const log = [
    { op: "systemFall", messageId: "m3" },
    { op: "update", uuid: tok.uuid, data: { x: 0, y: 0, elevation: 0 }, options: { isUndo: true } },
  ];
  events.length = 0;
  const res = await fm.undoForced({ kind: "forced", delegated: "dsct", undoLog: log, finalPos: { x: 2 * G, y: 0, elevation: 5 } });
  assert.equal(res.undoMode, "positionKept");
  assert.deepEqual(events, ["fall:m3", "replay:"], "position entry dropped, the fall still undone");
  assert.equal(tok.actor.system.stamina.value, 30);
  assert.deepEqual([tok.x, tok.elevation], [4 * G, 0], "the token is not dragged back to where it fell from");
  console.log("ok undo: moved since");
}

/* ---------- no bridge (old Combat Tools): unchanged behaviour ---------- */
{
  dsct.setDsctFallBridge(null);
  const tok = mkToken(2 * G, 0, 0);
  const log = [{ op: "update", uuid: tok.uuid, data: { x: 0, y: 0, elevation: 0 }, options: { isUndo: true } }];
  events.length = 0;
  const res = await fm.undoForced({ kind: "forced", delegated: "dsct", undoLog: log, finalPos: { x: 2 * G, y: 0, elevation: 0 } });
  assert.equal(res.status, "undone");
  assert.equal(res.undoMode, null);
  assert.deepEqual(events, ["replay:update"]);
  assert.equal(tok.x, 0);
  tok.x = 3 * G;
  const kept = await fm.undoForced({ kind: "forced", delegated: "dsct", undoLog: log, finalPos: { x: 2 * G, y: 0, elevation: 0 } });
  assert.equal(kept.undoMode, "positionKept", "moved since: still kept");
  console.log("ok undo: no bridge unchanged");
}

/* ---------- recording: the after-position is the landing ---------- */
{
  const tok = mkToken(2 * G, 0, 5);
  const msgs = { m4: { token: tok, actor: tok.actor, from: {}, landing: { x: 2 * G, y: 0, elevation: 0 } } };
  dsct.setDsctFallBridge(bridge(msgs));
  const undoLog = [{ op: "systemFall", messageId: "m4" }, { op: "update", uuid: tok.uuid, data: { x: 0, y: 0, elevation: 0 }, options: { isUndo: true } }];
  const patch = await fm.dsctResultPatch({ undoLog, moveId: "mv", hadDamage: false, content: "" },
    { targetDoc: tok, movement: "push", distance: 2, startPos: { x: 0, y: 0, elevation: 0 }, finalPos: { x: 2 * G, y: 0, elevation: 5 } });
  assert.deepEqual(patch.finalPos, { x: 2 * G, y: 0, elevation: 0 }, "the landing, not the mid-air spot");
  assert.equal(patch.fallSettled, true);
  msgs.m4.landing = null; // never resolves: bounded wait, mid-air kept, flagged
  const patch2 = await (async () => {
    const t0 = Date.now();
    const r = await dsct.dsctAwaitFalls(["m4"], 120);
    assert.equal(r, false);
    assert.ok(Date.now() - t0 >= 100 && Date.now() - t0 < 1000, "bounded");
    return fm.dsctResultPatch({ undoLog: [{ op: "update", uuid: tok.uuid, data: { x: 0 } }], moveId: "mv", content: "" },
      { targetDoc: tok, movement: "push", distance: 2, startPos: { x: 0, y: 0, elevation: 0 }, finalPos: { x: 2 * G, y: 0, elevation: 5 } });
  })();
  assert.equal(patch2.fallSettled, undefined, "no fall link: no flag, record unchanged");
  console.log("ok recording uses the landing");
}

/* ---------- teleport: links read from Combat Tools' message, recorded, undone ---------- */
{
  const tok = mkToken(0, 0, 0);
  const msgs = { m5: { token: tok, actor: tok.actor, from: { x: 5 * G, y: 0, elevation: 5 }, landing: { x: 5 * G, y: 0, elevation: 0 }, heal: 4 } };
  dsct.setDsctFallBridge(bridge(msgs));
  tok.getFlag = (m, k) => (m === "draw-steel-combat-tools" && k === "lastTpMoveId" ? "tp1" : undefined);
  const tpMsg = { getFlag: (m, k) => (k === "moveId" ? "tp1" : k === "undoLog" ? [{ op: "systemFall", messageId: "m5" }, { op: "update", uuid: tok.uuid, data: { x: 0 } }] : undefined) };
  game.messages.set("tpmsg1", tpMsg);
  assert.deepEqual(dsct.dsctTeleportFallLinks(tok), ["m5"]);
  const api = { async teleport() { tok.x = 5 * G; tok.elevation = 0; tok.actor.system.stamina.value = 26; } };
  game.modules.set("draw-steel-combat-tools", { active: true, api });
  tok.parent = { id: globalThis.canvas?.scene?.id ?? "s" };
  tok.object = {};
  globalThis.canvas ??= {};
  canvas.scene ??= { id: tok.parent.id };
  tok.parent = canvas.scene;
  const patch = await tp.runTeleport({ tokenDoc: tok, distance: 5, animate: false });
  assert.equal(patch.status, "applied", JSON.stringify(patch));
  assert.deepEqual(patch.moves[0].finalPos, { x: 5 * G, y: 0, elevation: 0 });
  assert.deepEqual(patch.moves[0].fallLinks, ["m5"]);
  events.length = 0;
  const res = await fm.undoMoves(patch);
  assert.equal(res.undoMode, null);
  assert.deepEqual(events, ["fall:m5"]);
  assert.deepEqual([tok.x, tok.y, tok.elevation], [0, 0, 0]);
  assert.equal(tok.actor.system.stamina.value, 30, "teleport fall damage undone");
  game.messages.delete("tpmsg1");
  console.log("ok teleport fall link");
}

/* ---------- a player's answer keeps the fall link only for a token the GM knows ---------- */
{
  const tok = mkToken(0, 0, 0);
  game.messages.set?.("fallmsg", { id: "fallmsg", system: { parts: [{ type: "falling", fallerUuid: tok.uuid }] } });
  const snap = { tokens: new Map([[tok.uuid, { x: 0, y: 0, elevation: 0 }]]), tiles: new Map(), walls: new Map(), actors: new Map(), groups: new Map() };
  const out = picker.cleanUndoLog([{ op: "systemFall", messageId: "fallmsg" }, { op: "systemFall", messageId: "nope" }], snap, null);
  assert.deepEqual(out.entries, [{ op: "systemFall", messageId: "fallmsg" }]);
  assert.equal(out.dropped, 1);
  console.log("ok picker cleanUndoLog fall link");
}

console.log("harness35 done");
process.exit(0);
