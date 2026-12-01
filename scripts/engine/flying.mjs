/**
 * Is the creature flying RIGHT NOW? Combat Tools 2.2.7.1 (helpers.mjs `isFlyingNow`) counts the Fly status only when the
 * creature can really fly: a fly speed (or hover), not prone, not restrained, speed above 0. Its world setting
 * `flyStatusFlies` (default off) lets the bare status count too, with the same prone / restrained / speed rule. Forced
 * movement is delegated to Combat Tools, so the suite plans and asks with the same answer: a prone creature or one
 * without a fly speed is not flying there (it falls), whatever its status says.
 * Uses Combat Tools' own function when it is loaded (compat/dsct.mjs); otherwise mirrors the rule with flyStatusFlies off
 * (or on, when the setting is readable and set).
 */
import { dsctIsFlyingNow, dsctSetting } from "../compat/dsct.mjs";

const grounded = actor => !!(actor?.statuses?.has?.("prone") || actor?.statuses?.has?.("restrained")) || !((actor?.system?.movement?.value ?? 1) > 0);

function hasFlySpeed(actor) {
  const types = actor?.system?.movement?.types;
  if (types instanceof Set) return types.has("fly");
  if (Array.isArray(types)) return types.includes("fly");
  return false;
}

export function isFlying(actor) {
  const ct = dsctIsFlyingNow();
  if (ct) {
    try { return !!ct(actor); } catch (_err) { /* fall through to the local rule */ }
  }
  if (!actor?.statuses?.has?.("fly")) return false;
  if (actor.system?.movement?.hover) return true;
  if (grounded(actor)) return false;
  return hasFlySpeed(actor) || dsctSetting("flyStatusFlies", false) === true;
}
