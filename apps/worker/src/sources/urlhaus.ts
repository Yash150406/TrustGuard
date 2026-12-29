import type { Signal, SourceResult } from "@trustguard/core";
import { NEEDS_KEY, TIMEOUT_MS, type SourceCheck } from "./types";

const API = "https://urlhaus-api.abuse.ch/v1/url/";
const NO_ANSWER = "URLhaus didn't answer. Try again in a moment.";
const BAD_KEY = "URLhaus didn't accept the API key.";

const str = (v: unknown) => (typeof v === "string" ? v : null);

// Looks the link up in URLhaus, abuse.ch's list of links that spread malware.
export async function checkUrlhaus(
  url: string,
  key: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<SourceCheck> {
  if (!key) return { result: { source: "urlhaus", status: "unavailable", reason: NEEDS_KEY }, signals: [] };
  const startedAt = new Date().toISOString();
  const done = (
    status: SourceResult["status"],
    rest: Partial<SourceResult> = {},
    signals: Signal[] = [],
  ): SourceCheck => ({
    result: { source: "urlhaus", status, startedAt, finishedAt: new Date().toISOString(), ...rest },
    signals,
  });
  try {
    const res = await fetchFn(API, {
      method: "POST",
      headers: { "Auth-Key": key },
      body: new URLSearchParams({ url }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // No key gives 401; a wrong key gives 403 with query_status "unknown_auth_key".
    if (res.status === 401 || res.status === 403) return done("error", { reason: BAD_KEY });
    if (!res.ok) throw new Error(`URLhaus answered ${res.status}`);
    const body: unknown = await res.json();
    const r = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
    const q = str(r.query_status);
    if (q === "no_results") return done("ok");
    if (q === "invalid_url")
      return done("unavailable", { reason: "URLhaus couldn't look up this link." });
    if (q?.includes("auth")) return done("error", { reason: BAD_KEY });
    if (q !== "ok") throw new Error(`URLhaus query_status ${q}`);
    const data = {
      url_status: str(r.url_status),
      threat: str(r.threat),
      date_added: str(r.date_added),
      tags: Array.isArray(r.tags) ? r.tags.filter((t) => typeof t === "string").slice(0, 10) : [],
    };
    const online = data.url_status === "online";
    return done("ok", { data }, [
      {
        id: online ? "urlhaus-online" : "urlhaus-listed",
        category: "urlhaus",
        points: online ? 70 : 35,
        source: "urlhaus",
        evidenceRef: "urlhaus.url",
        summary: online
          ? "URLhaus lists this link as spreading malware, and it's still active."
          : "URLhaus has listed this link for spreading malware before.",
      },
    ]);
  } catch (err) {
    console.error("urlhaus lookup failed:", err instanceof Error ? err.message : err);
    return done("error", { reason: NO_ANSWER });
  }
}
