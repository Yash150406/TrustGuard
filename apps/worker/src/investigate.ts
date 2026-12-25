import {
  assess,
  pageReportSchema,
  scanPage,
  scanUrl,
  SCORING_VERSION,
  type PageReport,
  type Signal,
  type SourceId,
  type SourceResult,
} from "@trustguard/core";
import { beginScan, finishScan, saveSource, type DB } from "@trustguard/db";
import { checkSafeBrowsing } from "./sources/safebrowsing";
import { checkUrlhaus } from "./sources/urlhaus";
import { checkVirusTotal } from "./sources/virustotal";

const PAGE_TIMEOUT_MS = 45_000;
const MAX_REPORT_BYTES = 8_000_000;

// Lists that already know about bad links. A missing key makes that one "unavailable".
const REPUTATION = [
  ["virustotal", checkVirusTotal],
  ["safebrowsing", checkSafeBrowsing],
  ["urlhaus", checkUrlhaus],
] as const;
export type SourceKeys = Partial<Record<(typeof REPUTATION)[number][0], string>>;

const NOT_BUILT = "Not part of this version yet.";
// Recorded as unavailable on every result, so the page shows what was not looked at.
const NOT_CHECKED: Partial<Record<SourceId, string>> = {
  rdap: NOT_BUILT,
  dns: NOT_BUILT,
  tls: NOT_BUILT,
  crtsh: NOT_BUILT,
  phishing: NOT_BUILT,
  visual: NOT_BUILT,
};

class Unavailable extends Error {}

// The checker runs untrusted pages, so what it says is limited in size and validated.
async function openPage(checkerUrl: string, url: string): Promise<PageReport> {
  const res = await fetch(`${checkerUrl}/check`, {
    method: "POST",
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
  });
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body!) {
    if ((size += chunk.length) > MAX_REPORT_BYTES)
      throw new Error("The checker's answer is too large.");
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString());
  if (res.status === 422) throw new Unavailable(String(body.error).slice(0, 200));
  if (!res.ok) throw new Error(`The checker answered ${res.status}.`);
  return pageReportSchema.parse(body);
}

// Why a report doesn't count as having seen the page, or null if it does.
function pageProblem(p: PageReport): string | null {
  if (p.certError || p.download || p.blockedHosts.length) return null; // that is the finding
  if (!p.opened) return "The page did not load.";
  if (p.status && p.status >= 400) return `The site answered with an error (${p.status}).`;
  return null;
}

export async function investigate(db: DB, id: string, checkerUrl: string, keys: SourceKeys = {}) {
  const inv = await beginScan(db, id);
  if (!inv) return;

  const results: SourceResult[] = [];
  const save = async (r: SourceResult) => {
    results.push(r);
    await saveSource(db, id, r);
  };
  const now = () => new Date().toISOString();

  const signals: Signal[] = scanUrl(inv.targetUrl);
  const startedAt = now();
  await save({ source: "local", status: "ok", startedAt, finishedAt: now() });
  for (const [source, reason] of Object.entries(NOT_CHECKED)) {
    await save({ source: source as SourceId, status: "unavailable", reason });
  }
  await saveSource(db, id, { source: "page", status: "running", startedAt });
  await saveSource(db, id, { source: "redirects", status: "running", startedAt });

  const checkPage = async () => {
    try {
      const page = await openPage(checkerUrl, inv.targetUrl);
      signals.push(...scanPage(inv.targetUrl, page));
      const problem = pageProblem(page);
      const outcome = {
        status: problem ? ("unavailable" as const) : ("ok" as const),
        reason: problem ?? undefined,
        startedAt,
        finishedAt: now(),
      };
      const { steps, final, ...seen } = page;
      await save({ source: "page", ...outcome, data: seen });
      await save({ source: "redirects", ...outcome, data: { steps, final } });
    } catch (e) {
      // A source that fails lowers confidence. It never fails the investigation or counts as clean.
      const known = e instanceof Unavailable;
      if (!known) console.error(`[${id}]`, e);
      const reason = known ? e.message : "The page checker didn't answer. Try again in a moment.";
      const outcome = {
        status: known ? ("unavailable" as const) : ("error" as const),
        reason,
        startedAt,
        finishedAt: now(),
      };
      await save({ source: "page", ...outcome });
      await save({ source: "redirects", ...outcome });
    }
  };

  // ponytail: only the link as given is looked up, not where redirects end; add the final URL
  // if redirect-hidden scams slip past the lists.
  const lookUp = async ([source, check]: (typeof REPUTATION)[number]) => {
    if (keys[source]) await saveSource(db, id, { source, status: "running", startedAt });
    const found = await check(inv.targetUrl, keys[source]); // never throws
    signals.push(...found.signals);
    await save(found.result);
  };

  await Promise.all([checkPage(), ...REPUTATION.map(lookUp)]);

  await finishScan(db, id, {
    signals,
    assessment: assess(signals, results),
    scoringVersion: SCORING_VERSION,
    now: new Date(),
  });
}
