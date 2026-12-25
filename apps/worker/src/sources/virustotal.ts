import type { Signal, SourceResult } from "@trustguard/core";
import { NEEDS_KEY, TIMEOUT_MS, type SourceCheck } from "./types";

const NO_ANSWER = "VirusTotal didn't answer. Try again in a moment.";
const KEYS = ["malicious", "suspicious", "harmless", "undetected", "timeout"] as const;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

// Looks up the report VirusTotal already has. A link it has never seen is not submitted:
// that would spend quota and an empty answer must not count as clean.
export async function checkVirusTotal(
  url: string,
  key: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<SourceCheck> {
  if (!key) return { result: { source: "virustotal", status: "unavailable", reason: NEEDS_KEY }, signals: [] };

  const startedAt = new Date().toISOString();
  const done = (rest: Omit<SourceResult, "source" | "startedAt" | "finishedAt">, signals: Signal[] = []) => ({
    result: { source: "virustotal" as const, ...rest, startedAt, finishedAt: new Date().toISOString() },
    signals,
  });

  try {
    const id = Buffer.from(url).toString("base64url");
    const res = await fetchFn(`https://www.virustotal.com/api/v3/urls/${id}`, {
      headers: { "x-apikey": key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) return done({ status: "unavailable", reason: "VirusTotal hasn't seen this link before." });
    if (res.status === 429)
      return done({ status: "unavailable", reason: "VirusTotal's free limit was reached. Try again later." });
    if (res.status === 401 || res.status === 403)
      return done({ status: "error", reason: "VirusTotal didn't accept the API key." });
    if (!res.ok) throw new Error(`VirusTotal answered ${res.status}.`);

    const body: unknown = await res.json();
    const attrs = isObject(body) && isObject(body.data) ? body.data.attributes : undefined;
    const raw = isObject(attrs) ? attrs.last_analysis_stats : undefined;
    if (!isObject(attrs) || !isObject(raw)) throw new Error("VirusTotal's answer has no analysis stats.");

    const stats = Object.fromEntries(KEYS.map((k) => [k, count(raw[k])])) as Record<(typeof KEYS)[number], number>;
    const total = KEYS.reduce((sum, k) => sum + stats[k], 0);
    const date = attrs.last_analysis_date;
    const data = {
      stats,
      lastAnalysisDate: typeof date === "number" && Number.isFinite(date) ? new Date(date * 1000).toISOString() : null,
    };

    const vendors = (n: number, verb: string, verbOne: string) =>
      `${n} of ${total} security vendors on VirusTotal ${n === 1 ? verbOne : verb}`;
    const flag = (id: string, points: number, summary: string): Signal[] => [
      { id, category: "virustotal", points, source: "virustotal", evidenceRef: "virustotal.stats", summary },
    ];
    const { malicious, suspicious } = stats;
    const signals =
      malicious >= 3
        ? flag("vt-malicious", 70, `${vendors(malicious, "flag", "flags")} this link as dangerous.`)
        : malicious >= 1
          ? flag("vt-few-malicious", 30, `${vendors(malicious, "flag", "flags")} this link as dangerous.`)
          : suspicious >= 2
            ? flag("vt-suspicious", 15, `${vendors(suspicious, "find", "finds")} this link suspicious.`)
            : [];
    return done({ status: "ok", data }, signals);
  } catch (err) {
    // The key only travels in a header, so it is never part of the error.
    console.error("VirusTotal lookup failed:", err instanceof Error ? err.message : err);
    return done({ status: "error", reason: NO_ANSWER });
  }
}
