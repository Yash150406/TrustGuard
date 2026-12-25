import type { Signal, SourceResult } from "@trustguard/core";
import { NEEDS_KEY, TIMEOUT_MS, type SourceCheck } from "./types";

// Lookup API v4. Google's terms limit it to non-commercial use; Web Risk is the paid equivalent.
const ENDPOINT = "https://safebrowsing.googleapis.com/v4/threatMatches:find";
const NO_ANSWER = "Google Safe Browsing didn't answer. Try again in a moment.";
const LIMIT = "Google Safe Browsing's free limit was reached. Try again later.";
const BAD_KEY = "Google Safe Browsing didn't accept the API key.";

type Finding = [id: string, points: number, summary: string];
const UNWANTED: Finding = [
  "sb-unwanted",
  40,
  "Google Safe Browsing lists this link as offering harmful or unwanted software.",
];
// A Map, so a threat type like "constructor" from the answer can't reach Object's prototype.
const FINDINGS = new Map<string, Finding>([
  [
    "SOCIAL_ENGINEERING",
    ["sb-phishing", 70, "Google Safe Browsing lists this link as a phishing or scam page."],
  ],
  ["MALWARE", ["sb-malware", 70, "Google Safe Browsing lists this link as spreading malware."]],
  ["UNWANTED_SOFTWARE", UNWANTED],
  ["POTENTIALLY_HARMFUL_APPLICATION", UNWANTED],
]);

const field = (o: unknown, name: string): unknown =>
  typeof o === "object" && o !== null ? (o as Record<string, unknown>)[name] : undefined;

export async function checkSafeBrowsing(
  url: string,
  key: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<SourceCheck> {
  if (!key) {
    return {
      result: { source: "safebrowsing", status: "unavailable", reason: NEEDS_KEY },
      signals: [],
    };
  }
  const startedAt = new Date().toISOString();
  const done = (
    status: SourceResult["status"],
    reason?: string,
    data?: unknown,
    signals: Signal[] = [],
  ): SourceCheck => ({
    result: {
      source: "safebrowsing",
      status,
      reason,
      startedAt,
      finishedAt: new Date().toISOString(),
      data,
    },
    signals,
  });

  try {
    const res = await fetchFn(`${ENDPOINT}?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client: { clientId: "trustguard", clientVersion: "1" },
        threatInfo: {
          threatTypes: [...FINDINGS.keys()],
          platformTypes: ["ANY_PLATFORM"],
          threatEntryTypes: ["URL"],
          threatEntries: [{ url }],
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    if (res.status === 429 || (!res.ok && text.includes("RESOURCE_EXHAUSTED"))) {
      return done("unavailable", LIMIT);
    }
    // Google's error body names the cause: API_KEY_INVALID, or PERMISSION_DENIED when the API is off.
    if (
      [400, 401, 403].includes(res.status) &&
      /API.?KEY|PERMISSION_DENIED|SERVICE_DISABLED/i.test(text)
    ) {
      return done("error", BAD_KEY);
    }
    if (!res.ok) throw new Error(`Google Safe Browsing answered ${res.status}.`);

    const body: unknown = JSON.parse(text);
    const matches =
      typeof body === "object" && body !== null ? (field(body, "matches") ?? []) : null;
    if (!Array.isArray(matches)) throw new Error("Google Safe Browsing gave an unexpected answer.");

    const threatTypes = [...new Set(matches.map((m) => field(m, "threatType")))].filter(
      (t): t is string => typeof t === "string" && FINDINGS.has(t),
    );
    const signals = new Map<string, Signal>();
    for (const t of threatTypes) {
      const [id, points, summary] = FINDINGS.get(t)!;
      signals.set(id, {
        id,
        category: "safebrowsing",
        points,
        source: "safebrowsing",
        evidenceRef: "safebrowsing.matches",
        summary,
      });
    }
    return done("ok", undefined, { threatTypes }, [...signals.values()]);
  } catch (e) {
    const what = e instanceof Error ? `${e} ${e.cause ?? ""}` : String(e);
    // The request URL carries the key, so it is scrubbed from anything logged.
    console.error(
      "[safebrowsing]",
      what.replaceAll(encodeURIComponent(key), "[key]").replaceAll(key, "[key]"),
    );
    return done("error", NO_ANSWER);
  }
}
