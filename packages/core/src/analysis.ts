import type { PageReport } from "./page-report";
import { levelFor, type RiskLevel, type Signal, type SourceId, type SourceResult } from "./types";

// Bump when points, caps or rules change. Stored with every result.
export const SCORING_VERSION = "2"; // 2: VirusTotal, Safe Browsing and URLhaus signals

const CATEGORY_CAPS: Record<string, number> = { url: 60, page: 70, redirects: 25 };

// How much each source adds to confidence. Adds up to 100. Sources that aren't built yet, or
// didn't answer, leave confidence lower instead of counting as clean.
const SOURCE_WEIGHTS: Record<SourceId, number> = {
  local: 10,
  page: 15,
  redirects: 10,
  visual: 5,
  phishing: 5,
  virustotal: 15,
  safebrowsing: 15,
  urlhaus: 5,
  rdap: 10,
  dns: 3,
  tls: 5,
  crtsh: 2,
};

const SHORTENERS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "rebrand.ly",
  "cutt.ly",
  "shorturl.at",
  "rb.gy",
  "t.ly",
  "tiny.cc",
  "s.id",
  "v.gd",
]);
const RISKY_TLDS = new Set([
  "zip",
  "mov",
  "top",
  "xyz",
  "tk",
  "ml",
  "ga",
  "cf",
  "gq",
  "click",
  "icu",
  "cam",
  "sbs",
  "cyou",
  "buzz",
  "rest",
  "monster",
  "loan",
  "work",
]);
const BAIT =
  /(log-?in|sign-?in|verif|secur|account|update|confirm|password|wallet|billing|unlock|suspend)/i;
const HAS_URL_PARAM = /[?&][^=&]*=(https?(:|%3a)|\/\/|%2f%2f)/i;
// Letters and digits never need encoding, so encoded ones are there to hide something.
const ENCODED_PLAIN = /%(3\d|4[1-9a-f]|5[0-9a]|6[1-9a-f]|7[0-9a])/i;

const isIp = (host: string) => host.startsWith("[") || /^\d+(\.\d+){3}$/.test(host);
const bare = (host: string) => host.replace(/^www\./, "");
const sameSite = (a: string, b: string) => {
  const [x, y] = [bare(a), bare(b)];
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
};

// Shannon entropy in bits per character: random-looking names score high.
export function entropy(text: string): number {
  const counts = new Map<string, number>();
  for (const c of text) counts.set(c, (counts.get(c) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) bits -= (n / text.length) * Math.log2(n / text.length);
  return bits;
}

type Finding = [id: string, points: number, evidenceRef: string, summary: string];

// Checks on the text of the link itself. Nothing is opened.
export function scanUrl(href: string): Signal[] {
  const u = new URL(href);
  const labels = bare(u.hostname).split(".");
  const found: Finding[] = [];
  const add = (when: boolean, ...f: Finding) => when && found.push(f);

  add(
    u.username !== "",
    "at-trick",
    40,
    "url.username",
    `Everything before the @ is a disguise. The real site is ${u.host}.`,
  );
  if (isIp(u.hostname)) {
    add(true, "ip-host", 35, "url.host", "It uses a bare number instead of a site name.");
  } else {
    add(
      /(^|\.)xn--/.test(u.hostname),
      "punycode",
      25,
      "url.host",
      "The site name uses special characters that can imitate other letters.",
    );
    add(
      labels.length > 4,
      "many-subdomains",
      10,
      "url.host",
      "The site name has many parts, which can bury the real one.",
    );
    add(
      BAIT.test(u.hostname),
      "bait-host",
      15,
      "url.host",
      "The site name uses words common in phishing, such as “login” or “verify”.",
    );
    add(
      labels.some((l) => l.split("-").length > 3 && !l.startsWith("xn--")),
      "many-hyphens",
      10,
      "url.host",
      "The site name strings several words together with hyphens.",
    );
    add(
      labels.some((l) => l.length >= 14 && !l.startsWith("xn--") && entropy(l) > 3.7),
      "random-host",
      10,
      "url.host",
      "The site name looks randomly generated.",
    );
    add(
      RISKY_TLDS.has(labels.at(-1)!),
      "risky-tld",
      10,
      "url.host",
      `Scams use .${labels.at(-1)} addresses more than most.`,
    );
    add(
      SHORTENERS.has(bare(u.hostname)),
      "shortener",
      10,
      "url.host",
      "It is a shortened link, which hides where it goes.",
    );
  }
  add(
    BAIT.test(u.pathname),
    "bait-path",
    5,
    "url.path",
    "The address uses words common in phishing, such as “login” or “verify”.",
  );
  add(
    ENCODED_PLAIN.test(u.pathname + u.search),
    "encoded",
    15,
    "url.path",
    "Ordinary letters are written in code, which can hide what the link says.",
  );
  add(u.port !== "", "odd-port", 10, "url.port", `It uses an unusual port, ${u.port}.`);
  add(
    HAS_URL_PARAM.test(u.search),
    "url-in-params",
    5,
    "url.query",
    "Another address is tucked inside the link.",
  );
  add(href.length > 150, "long-url", 5, "url", "The link is unusually long.");

  return found.map((f) => signal("local", "url", f));
}

// Checks on what happened when the checker opened the link.
export function scanPage(target: string, page: PageReport): Signal[] {
  const start = new URL(target);
  const final = new URL(page.final);
  const found: Finding[] = [];
  const add = (when: boolean, ...f: Finding) => when && found.push(f);
  const plain = final.protocol === "http:";

  add(
    page.certError,
    "bad-certificate",
    40,
    "page.certError",
    "The security certificate is invalid, so the page was not opened.",
  );
  add(
    page.blockedHosts.length > 0,
    "private-network",
    40,
    "page.blockedHosts",
    `It tried to reach a private network: ${page.blockedHosts.join(", ")}`,
  );
  add(page.download !== null, "download", 30, "page.download", "It tries to download a file.");
  add(
    page.hasPassword,
    "password",
    20,
    "page.hasPassword",
    `It asks for a password. Only enter one if ${final.host} is the site you expect.`,
  );
  add(
    page.hasPassword && plain,
    "password-in-clear",
    30,
    "page.final",
    "A password typed here would be sent without encryption.",
  );
  add(plain, "no-https", 10, "page.final", "The connection is not encrypted (http).");
  const signals = found.map((f) => signal("page", "page", f));

  if (!sameSite(start.hostname, final.hostname)) {
    signals.push(
      signal("redirects", "redirects", [
        "other-site",
        15,
        "redirects.final",
        `It sends you to a different site: ${final.host}`,
      ]),
    );
    // Judge the site people land on by its name too, not just the one they were shown.
    for (const s of scanUrl(page.final)) {
      signals.push({
        ...s,
        id: `final-${s.id}`,
        source: "redirects",
        evidenceRef: "redirects.final",
        summary: `Where it ends up: ${s.summary}`,
      });
    }
  }
  if (new Set(page.steps.map((s) => new URL(s).host)).size > 3) {
    signals.push(
      signal("redirects", "redirects", [
        "many-hops",
        10,
        "redirects.steps",
        "It passes through several sites on the way.",
      ]),
    );
  }
  return signals;
}

const signal = (
  source: SourceId,
  category: string,
  [id, points, evidenceRef, summary]: Finding,
): Signal => ({
  id,
  category,
  points,
  source,
  evidenceRef,
  summary,
});

export type Assessment = { risk: number; confidence: number; level: RiskLevel | null };

export function assess(signals: Signal[], results: SourceResult[]): Assessment {
  const byCategory = new Map<string, number>();
  for (const s of signals) byCategory.set(s.category, (byCategory.get(s.category) ?? 0) + s.points);
  let risk = 0;
  for (const [category, points] of byCategory)
    risk += Math.min(points, CATEGORY_CAPS[category] ?? 100);
  risk = Math.max(0, Math.min(100, Math.round(risk)));

  const ok = new Set(results.filter((r) => r.status === "ok").map((r) => r.source));
  const confidence = [...ok].reduce((sum, source) => sum + SOURCE_WEIGHTS[source], 0);

  // A link nobody managed to open is unknown, never SAFE.
  const level = levelFor(risk);
  return { risk, confidence, level: level === "SAFE" && !ok.has("page") ? null : level };
}
