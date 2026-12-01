/** Draw Steel: Combat Tools facade. Every function degrades to a no-op when DSCT is absent. */
import { DSCT_ID } from "../constants.mjs";

export const dsctActive = () => !!game.modules.get(DSCT_ID)?.active;

export function dsctApi() {
  return dsctActive() ? (game.modules.get(DSCT_ID)?.api ?? null) : null;
}

/** 1.2.2: Combat Tools is active and its world setting `key` is on (a trigger / rule `yieldsTo` it: it does the job). */
export const ctYields = key => !!key && dsctActive() && dsctSetting(key, false) === true;

/**
 * 1.2.2: the flag Combat Tools puts on the effects it makes for this automation (`flags.draw-steel-combat-tools.judgement`
 * / `.mark`, read by its own Judgement / Mark extras, tactical-effects.mjs), while that automation is on; else null.
 * Combat Tools' extras fire only for ITS flagged effects, so a trigger or rule that `yieldsTo` it stands down per effect:
 * a judged / marked effect of Combat Tools' is left to Combat Tools, the suite's own effects keep the suite's extras.
 */
const CT_EFFECT_FLAG = { judgementAutomation: "judgement", markAutomation: "mark" };
export const ctYieldFlag = key => (ctYields(key) ? (CT_EFFECT_FLAG[key] ?? null) : null);

export function dsctSetting(key, fallback = undefined) {
  if (!dsctActive()) return fallback;
  try {
    return game.settings.get(DSCT_ID, key);
  } catch (_err) {
    return fallback;
  }
}

/**
 * Extra squares of forced movement the actor takes (Combat Tools 1.2.7 flag `forcedMovementTaken`, e.g. Choking Dust
 * +2). Combat Tools adds it before stability (forced-movement-engine.mjs:57, :200-205); 0 without Combat Tools.
 */
export function dsctForcedTaken(actor) {
  if (!dsctActive()) return 0;
  return Number(actor?.getFlag?.(DSCT_ID, "forcedMovementTaken")) || 0;
}

/**
 * Combat Tools 2.2.7: a fall inside a forced move or teleport is the system's own Falling chat message (system-falls.mjs
 * `fallViaSystem`); the move's undo log only carries `{op: "systemFall", messageId}` and the primary GM resolves damage,
 * prone and landing later. Combat Tools' own undo reverses the fall first (`undoLinkedFall`, forced-movement-undo.mjs:253,
 * teleport.mjs:948) and reads where the creature landed with `linkedFallPosition`. ctlib's `replayUndo` knows neither.
 * Loaded at ready like the handler probes; null on older Combat Tools (no systemFall entries exist there: no-ops).
 */
let fallBridge = null;
export const dsctFallBridge = () => fallBridge;
/** Test seam (and a way to inject a bridge): `{undoLinkedFall, linkedFallPosition}` or null. */
export function setDsctFallBridge(bridge) {
  fallBridge = bridge && typeof bridge.undoLinkedFall === "function" && typeof bridge.linkedFallPosition === "function" ? bridge : null;
}

/** Message ids of the `systemFall` entries of a Combat Tools undo log, in log order. */
export const dsctFallLinks = log => (Array.isArray(log) ? log : []).filter(e => e?.op === "systemFall" && e.messageId).map(e => e.messageId);

/** An undo log without its `systemFall` links (what ctlib's `replayUndo` should get). */
export const withoutFallLinks = log => (Array.isArray(log) ? log : []).filter(e => e?.op !== "systemFall");

/** Where the linked falls landed the creature ({x, y, elevation}; the last resolved one), or null when none is resolved. */
export function dsctLandingPosition(ids) {
  const read = dsctFallBridge()?.linkedFallPosition;
  if (typeof read !== "function") return null;
  let landing = null;
  for (const id of ids ?? []) {
    try {
      landing = read(id) ?? landing;
    } catch (_err) { /* message gone */ }
  }
  return landing;
}

/**
 * Reverse the linked falls (last first, as Combat Tools does). A resolved fall gets its damage, prone and landing undone;
 * one that has not been resolved yet is marked undone so it never applies (system-falls.mjs:51-57). False without the bridge.
 */
export async function dsctUndoLinkedFalls(ids) {
  const undo = dsctFallBridge()?.undoLinkedFall;
  if (typeof undo !== "function" || !ids?.length) return false;
  for (const id of [...ids].reverse()) {
    try {
      await undo(id);
    } catch (err) {
      console.warn("stef-ds-automation | undo linked fall failed", err);
    }
  }
  return true;
}

/** Wait (at most `ms`) until every linked fall has resolved; true when they all have. */
export async function dsctAwaitFalls(ids, ms = 1500) {
  if (!ids?.length || !dsctFallBridge()) return true;
  const until = Date.now() + ms;
  for (;;) {
    if (ids.every(id => dsctLandingPosition([id]))) return true;
    if (Date.now() >= until) return false;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

/** The fall links of the teleport Combat Tools just ran for this token (its undo log sits on the "teleported" message). */
export function dsctTeleportFallLinks(tokenDoc) {
  try {
    const moveId = tokenDoc?.getFlag?.(DSCT_ID, "lastTpMoveId");
    if (!moveId) return [];
    const msg = game.messages?.contents?.findLast?.(message => message.getFlag?.(DSCT_ID, "moveId") === moveId);
    return dsctFallLinks(msg?.getFlag?.(DSCT_ID, "undoLog"));
  } catch (_err) {
    return [];
  }
}

/**
 * Combat Tools 2.2.7.1 `isFlyingNow` (helpers.mjs): the Fly status AND really able to fly (fly speed, not prone / restrained,
 * speed above 0; or the world setting `flyStatusFlies`). Loaded at ready; null on older Combat Tools (engine/flying.mjs mirrors it).
 */
let ctIsFlyingNow = null;
export const dsctIsFlyingNow = () => ctIsFlyingNow;
/** Test seam (and a way to inject the function): a function or null. */
export function setDsctIsFlyingNow(fn) {
  ctIsFlyingNow = typeof fn === "function" ? fn : null;
}

/** Combat Tools 1.2.7's handler getters (forced-movement-engine.mjs:46, teleport.mjs:260), from its own module instances. */
const handlerProbes = { forcedMovement: null, teleport: null };

/** Load the handler getters once at ready (the same ES module instances Combat Tools runs). */
export async function loadDsctHandlerProbes() {
  if (!dsctActive()) return;
  const load = async (path, name, key) => {
    try {
      const m = await import(foundry.utils.getRoute(`modules/${DSCT_ID}/src/${path}`));
      if (typeof m[name] === "function") handlerProbes[key] = m[name];
    } catch (_err) { /* moved or renamed: the probe stays unknown */ }
  };
  const loadFalls = async () => {
    try {
      const fallModule = await import(foundry.utils.getRoute(`modules/${DSCT_ID}/src/forced-movement/system-falls.mjs`));
      setDsctFallBridge(fallModule);
    } catch (_err) { /* Combat Tools before 2.2.7: no system falls, nothing to undo */ }
  };
  const loadFlying = async () => {
    try {
      const ctHelperModule = await import(foundry.utils.getRoute(`modules/${DSCT_ID}/src/helpers.mjs`));
      setDsctIsFlyingNow(ctHelperModule.isFlyingNow);
    } catch (_err) { /* Combat Tools before 2.2.7.1: engine/flying.mjs mirrors the rule */ }
  };
  await Promise.all([
    loadFlying(),
    load("forced-movement/forced-movement-engine.mjs", "forcedMovementHandler", "forcedMovement"),
    load("teleport.mjs", "teleportHandler", "teleport"),
    loadFalls(),
  ]);
}

/**
 * Combat Tools movements another module took over with `registerForcedMovementHandler` / `registerTeleportHandler`
 * (1.2.7): `api.forcedMovement` then answers whatever that handler returns, and teleports post no undo card.
 */
export function dsctForeignHandlers() {
  return Object.entries(handlerProbes).filter(([, get]) => {
    try {
      return !!get?.();
    } catch (_err) {
      return false;
    }
  }).map(([key]) => key);
}

/** DSCT handles frightened / taunted / grabbed itself (flag-based effects with movement enforcement). */
export function dsctConditionsOn() {
  return dsctActive() && dsctSetting("conditionsEnabled", true) !== false && !!dsctApi();
}

/** DSCT moves force-moved creatures itself (setting `forcedMovementEnabled`, API form 3). */
export function dsctForcedOn() {
  return dsctActive() && dsctSetting("forcedMovementEnabled", true) !== false && typeof dsctApi()?.forcedMovement === "function";
}

/** Per-condition DSCT toggles; unknown keys count as enabled. */
export function dsctConditionEnabled(statusId) {
  const key = { frightened: "frightenedEnabled", taunted: "tauntedEnabled", grabbed: "grabEnabled" }[statusId];
  if (!key) return false;
  return dsctSetting(key, true) !== false;
}

/**
 * Does the item carry a DSCT "choose one" special effect with choices? DSCT filters such abilities by
 * effect name at use time (choose-effect.mjs), which we do not replicate before M4, so condition ops
 * on these abilities are never auto-applied.
 */
export function dsctChooseGated(item) {
  try {
    return item?.system?.effects?.contents?.some(e => e.type === "dsct.choose" && (e.choose?.choices?.length ?? 0) > 0) ?? false;
  } catch (_err) {
    return false;
  }
}

/**
 * DSCT handles this targeted status itself (its conditions and the per-condition toggle on): the `auto` route of
 * `targetedConditions` delegates it (Milestone 8, docs/M8-DESIGN.md §3.1), and our frightened warning stays quiet.
 */
export function dsctHandlesTargeted(statusId) {
  return dsctConditionsOn() && dsctConditionEnabled(statusId);
}

/** Find the DSCT flagged effect for a targeted status on an actor. */
export function dsctFlaggedEffect(actor, statusId) {
  return actor?.appliedEffects?.find(e => e.getFlag(DSCT_ID, statusId)) ?? actor?.effects?.find(e => e.getFlag(DSCT_ID, statusId)) ?? null;
}
