import { isIP } from "node:net";
import { domainToUnicode } from "node:url";
import {
  assess,
  pageReportSchema,
  scanPage,
  scanUrl,
  SCORING_VERSION,
  type PageReport,
  type Signal,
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

type Source = "phishing" | "visual" | "tls" | "dns" | "rdap" | "crtsh";
type Extra = { data: Record<string, unknown>; warning?: string; points?: number };
type Observed = { observations: unknown; certificate: unknown };
const extraSources: Source[] = ["phishing", "visual", "tls", "dns", "rdap", "crtsh"];
const record = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {};
const array = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const millis = (x: unknown) => typeof x === "string" ? Date.parse(x) : NaN;
const brands: Record<string, string[]> = {
  paypal: ["paypal.com", "paypal.me"], microsoft: ["microsoft.com", "live.com", "microsoftonline.com", "office.com", "outlook.com"],
  apple: ["apple.com", "icloud.com"], google: ["google.com", "google.co.in", "youtube.com", "gmail.com"],
  amazon: ["amazon.com", "amazon.in", "amazon.co.uk", "amazon.de", "amazonaws.com"],
  netflix: ["netflix.com"], instagram: ["instagram.com"], facebook: ["facebook.com", "fb.com"],
  github: ["github.com"], dropbox: ["dropbox.com"],
};

function contentCheck(source: Source, p: PageReport & Observed, host: string): Extra {
  if (source === "tls") {
    if (p.certError) return { data: { rejectedByBrowser: true } }; // scored by scanPage
    const c = record(p.certificate);
    if (new URL(p.final).protocol !== "https:" || typeof c.protocol !== "string" ||
        typeof c.validFrom !== "number" || typeof c.validTo !== "number" || c.validFrom >= c.validTo ||
        !Number.isFinite(c.validTo) || !Number.isFinite(c.validFrom) || c.host !== host)
      throw new Unavailable("No matching HTTPS certificate details were available.");
    const data = { protocol: c.protocol.slice(0, 35), validFrom: c.validFrom, validTo: c.validTo };
    if (Date.now() / 1000 < c.validFrom || Date.now() / 1000 > c.validTo)
      return { data, warning: "The certificate is outside its validity period.", points: 40 };
    return { data };
  }
  const o = record(p.observations);
  if (!p.opened || pageProblem(p) || p.download || p.certError || !p.status || p.status >= 400)
    throw new Unavailable("No usable page was returned.");
  if (source === "phishing") {
    const { hasText, urgent, request, threat } = o;
    if (hasText !== true || typeof urgent !== "boolean" || typeof request !== "boolean" || typeof threat !== "boolean")
      throw new Unavailable("No readable page text was available.");
    const data = { urgent, request, threat };
    return request && (urgent || threat)
      ? { data, warning: "The page combines pressure or threats with an account or credential request.", points: 25 }
      : { data };
  }
  if (!Array.isArray(o.brands) || o.brands.length > 10 || !o.brands.every(b => typeof b === "string" && Object.hasOwn(brands, b)))
    throw new Unavailable("The page identity check did not return.");
  const ascii = domainToUnicode(host).normalize("NFKD").toLowerCase()
    .replace(/[\u0300-\u036f]/g, "").replace(/[0о]/g,"o").replace(/[1і]/g,"i")
    .replace(/а/g,"a").replace(/е/g,"e").replace(/р/g,"p").replace(/у/g,"y").replace(/с/g,"c");
  const mismatch = Object.entries(brands).find(([name, domains]) => {
    if (domains.some(d => host === d || host.endsWith("." + d))) return false;
    return (p.hasPassword && array(o.brands).includes(name)) ||
      ascii.split(".").slice(0,-1).some(label => label === name || label.startsWith(name + "-"));
  });
  const data = { compared: Object.keys(brands).length, mismatch: mismatch?.[0] ?? null };
  return mismatch ? { data, points: 25, warning: "Possible " + mismatch[0] + " lookalike. This host is outside the known domains in our limited brand list." } : { data };
}

// Only public hostnames go to metadata services. No page-provided URLs or redirects.
async function jsonAt(url: string, signal: AbortSignal, accept = "application/json"): Promise<unknown> {
  const response = await fetch(url, { redirect: "error", signal, headers: { accept } });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (response.status === 429) throw new Unavailable("Provider rate limit reached.");
    throw new Unavailable("No usable provider response (HTTP " + response.status + ").");
  }
  let size = 0;
  const parts: Uint8Array[] = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 2_000_000) throw new Unavailable("Provider response exceeded the size limit.");
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

let bootstrap: { expires: number; entries: unknown[] } | undefined;
async function registration(host: string, signal: AbortSignal): Promise<Extra> {
  if (!bootstrap || bootstrap.expires < Date.now()) {
    const index = record(await jsonAt("https://data.iana.org/rdap/dns.json", signal));
    const entries = array(index.services);
    if (!entries.length) throw new Unavailable("Registry directory unavailable.");
    bootstrap = { entries, expires: Date.now() + 86400000 };
  }
  const labels = host.split(".");
  const service = bootstrap.entries.find(e => array(array(e)[0]).includes(labels.at(-1)));
  const base = array(array(service)[1]).find(x => typeof x === "string" && x.startsWith("https://"));
  if (typeof base !== "string") throw new Unavailable("No HTTPS registry found for this suffix.");
  // Only the official IANA registry endpoint, never referrals returned by a domain.
  for (let count = 2; count <= Math.min(4, labels.length); count++) {
    const domain = labels.slice(-count).join(".");
    let info: Record<string, unknown>;
    try {
      info = record(await jsonAt(base.replace(/\/$/, "") + "/domain/" + domain, signal, "application/rdap+json"));
    } catch (e) {
      if (e instanceof Unavailable && e.message.includes("HTTP 404")) continue;
      throw e;
    }
    if (String(info.ldhName).toLowerCase() !== domain) break;
    const event = array(info.events).map(record).find(e => e.eventAction === "registration");
    const date = millis(event?.eventDate);
    if (!Number.isFinite(date) || date > Date.now()) break;
    const ageDays = Math.floor((Date.now() - date) / 86400000);
    const registrantListed = array(info.entities).some(e => array(record(e).roles).includes("registrant"));
    const data = { domain, ageDays, registrantListed };
    return ageDays < 30 ? { data, points: 10, warning: "This domain was registered less than 30 days ago." } : { data };
  }
  throw new Unavailable("No registration date was available from the registry.");
}

async function metadata(source: Source, host: string): Promise<Extra> {
  if (host.length > 253 || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(host) ||
      /\.(local|test|internal|invalid|localhost|example|lan|home|onion)$/.test(host))
    throw new Unavailable("A public domain is required.");
  const signal = AbortSignal.timeout(8000);
  if (source === "rdap") return registration(host, signal);
  if (source === "dns") {
    const counts = await Promise.all(["A", "AAAA"].map(async (type, i) => {
      const d = record(await jsonAt("https://cloudflare-dns.com/dns-query?name=" + host + "&type=" + type, signal, "application/dns-json"));
      if (d.Status !== 0) throw new Unavailable("The DNS resolver could not answer.");
      return array(d.Answer).map(record).filter(a => a.type === (i ? 28 : 1) && typeof a.data === "string" && isIP(a.data) === (i ? 6 : 4)).length;
    }));
    if (!counts.some(Boolean)) throw new Unavailable("No address records found.");
    return { data: { ipv4: counts[0], ipv6: counts[1] } };
  }
  const rows = array(await jsonAt("https://crt.sh/?q=" + host + "&output=json", signal));
  const dates = rows.map(record).filter(r => typeof r.name_value === "string" &&
    r.name_value.toLowerCase().split("\n").some(n => n === host || n === "*." + host.split(".").slice(1).join(".")))
    .map(r => millis(r.not_before)).filter(Number.isFinite);
  if (!dates.length) throw new Unavailable("No matching public certificate history was returned.");
  return { data: { earliestObserved: new Date(Math.min(...dates)).toISOString(), records: dates.length } };
}

class Unavailable extends Error {}

// The checker runs untrusted pages, so what it says is limited in size and validated.
async function openPage(checkerUrl: string, url: string): Promise<PageReport & Observed> {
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
  return { ...pageReportSchema.parse(body), observations: body.observations, certificate: body.certificate };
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
  const runExtras = async (p?: PageReport & Observed) => {
    await Promise.all(extraSources.map(async source => {
      let result: SourceResult;
      try {
        if (!p) throw new Unavailable("Page inspection was unavailable.");
        const host = new URL(p.final).hostname.replace(/\.$/, "");
        const remote = source === "dns" || source === "rdap" || source === "crtsh";
        if (remote && (!p.opened || p.blockedHosts.length || p.observations === undefined))
          throw new Unavailable("No verified public page host was available.");
        const item = remote ? await metadata(source, host) : contentCheck(source, p, host);
        result = { source, status: "ok", data: item.data };
        if (item.warning && item.points) signals.push({
          id: source + "-warning", category: source, points: item.points,
          source, evidenceRef: source, summary: item.warning,
        });
      } catch (e) {
        result = { source, status: "unavailable", reason: e instanceof Unavailable
          ? e.message : "The check timed out or returned invalid data." };
      }
      await save({ ...result, startedAt, finishedAt: now() });
    }));
  };

  await saveSource(db, id, { source: "page", status: "running", startedAt });
  await saveSource(db, id, { source: "redirects", status: "running", startedAt });

  // A reputation lookup can expose the whole URL. Skip private, ambiguous
  // and token-like links rather than silently looking up a different URL.
  const target = new URL(inv.targetUrl);
  const simplePublicLink = !target.username && !target.password && !target.search && !target.hash &&
    !target.port && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(target.hostname) &&
    !/\.(local|test|internal|invalid|localhost|example|lan|home|onion)$/.test(target.hostname) &&
    /^\/(?:[a-zA-Z-]{1,24}\/){0,4}[a-zA-Z.-]{0,24}$/.test(target.pathname) &&
    !/(?:token|password|callback|invite|reset|private|session|magic|oauth|verify|secret)/i.test(target.pathname);
  let publicPage = false;
  const checkPage = async () => {
    let page: PageReport & Observed;
    try {
      page = await openPage(checkerUrl, inv.targetUrl);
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
      return runExtras();
    }
    publicPage = page.opened && !page.certError && !page.blockedHosts.length && !page.download;
    signals.push(...scanPage(inv.targetUrl, page));
    const problem = pageProblem(page);
    const outcome = {
      status: problem ? ("unavailable" as const) : ("ok" as const),
      reason: problem ?? undefined,
      startedAt,
      finishedAt: now(),
    };
    const { steps, final, ...seen } = pageReportSchema.parse(page);
    await save({ source: "page", ...outcome, data: seen });
    await save({ source: "redirects", ...outcome, data: { steps, final } });
    await runExtras(page);
  };

  // ponytail: only the link as given is looked up, not where redirects end; add the final URL
  // if redirect-hidden scams slip past the lists.
  const lookUp = async ([source, check]: (typeof REPUTATION)[number]) => {
    if (keys[source] && (!simplePublicLink || !publicPage)) {
      await save({ source, status: "unavailable", reason: "External lookup skipped for an unverified or potentially private URL." });
      return;
    }
    if (keys[source]) await saveSource(db, id, { source, status: "running", startedAt });
    const found = await check(inv.targetUrl, keys[source]); // never throws
    signals.push(...found.signals);
    await save(found.result);
  };

  await checkPage();
  await Promise.all(REPUTATION.map(lookUp));

  await finishScan(db, id, {
    signals,
    assessment: assess(signals, results),
    scoringVersion: SCORING_VERSION + ".1",
    now: new Date(),
  });
}
