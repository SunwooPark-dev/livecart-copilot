import type { Decision, DecisionResult, OverrideReason } from "../types";

/**
 * The model's `route` is a suggestion. The app always applies these rules
 * (PLAN_20261118 §2.2):
 * 1. Private info or high risk stays local; raw text never goes to the cloud.
 * 2. Easy order / question / spam stays local.
 * 3. Hard work with no private info may go to the cloud.
 * 4. If the model says route=cloud but rule 1 applies, force local.
 * 5. Parse failures are handled by the router (local / manual, no raw cloud).
 */
export function applyRoutingOverride(decision: Decision): DecisionResult {
  if (decision.contains_private_info || decision.risk === "high") {
    return finish(decision, decision.route === "cloud", "pii_or_high_risk");
  }
  if (decision.is_easy && isEasyIntent(decision.intent)) {
    return finish(decision, decision.route === "cloud", "easy_local_intent");
  }
  return finish(decision, false, null);
}

export function manualHoldDecision(): DecisionResult {
  return {
    intent: "other",
    is_easy: true,
    contains_private_info: false,
    route: "local",
    risk: "medium",
    overrideApplied: true,
    overrideReason: "parse_failure",
  };
}

function isEasyIntent(intent: Decision["intent"]): boolean {
  return intent === "order" || intent === "question" || intent === "spam";
}

function finish(
  decision: Decision,
  forceLocal: boolean,
  reason: OverrideReason,
): DecisionResult {
  if (forceLocal) {
    return {
      ...decision,
      route: "local",
      overrideApplied: true,
      overrideReason: reason,
    };
  }
  return { ...decision, overrideApplied: false, overrideReason: null };
}
