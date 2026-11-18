import type { Decision, RouterProvider } from "../types";
import { maskPii } from "./masker";

/**
 * In-browser stand-in used only when Firebase config is missing.
 * Cloud methods still go through the same router, so the masker and
 * override rules are exercised. Nothing is sent off the device.
 */
export function createDemoProvider(): RouterProvider {
  return {
    async classifyOnDevice(prompt) {
      return {
        rawText: JSON.stringify(heuristicDecision(prompt)),
        inferenceSource: "ON_DEVICE",
      };
    },
    async classifyInCloud(prompt) {
      return {
        rawText: JSON.stringify(heuristicDecision(prompt)),
        inferenceSource: "IN_CLOUD",
      };
    },
    async generatePreferOnDevice(prompt) {
      return {
        rawText:
          "Demo order sheet (Firebase is not configured yet; this text was " +
          "written locally from aggregated input).\n\n" +
          prompt.replace(/^.*?\n\n/s, ""),
        inferenceSource: "IN_CLOUD",
      };
    },
  };
}

export function heuristicDecision(prompt: string): Decision {
  const body = prompt.replace(/^Comment:\n/i, "");
  const lower = body.toLowerCase();
  const tokens = maskPii(body);
  const hasToken =
    tokens.containsPrivateInfo ||
    /\b\[(EMAIL|PHONE|ADDRESS|NAME)\]\b/.test(body);

  const isHard = /\b(summary|thank-you email|write a full|after the stream|all \d+ buyers|order sheet|recap|fulfillment plan)\b/i.test(lower);

  let intent: Decision["intent"] = "other";
  if (isHard) {
    intent = "other";
  } else if (/\b(free followers|bit\.ly|click here|subscribe now|limited offer)\b/i.test(body)) {
    intent = "spam";
  } else if (/\?/.test(body) || /\b(is this|does it|can i|how many|what size|gluten)\b/i.test(lower)) {
    intent = "question";
  } else if (/\b(please|i'll take|i will take|want|order|qty|bottles?|pack|size)\b/i.test(lower) || /^\s*\+?\d+\b/.test(body)) {
    intent = "order";
  }

  const is_easy = !isHard && intent !== "other";
  const contains_private_info = hasToken;
  const risk: Decision["risk"] = contains_private_info ? "high" : isHard ? "low" : "low";
  const route: Decision["route"] = contains_private_info || is_easy ? "local" : "cloud";

  return { intent, is_easy, contains_private_info, route, risk };
}
