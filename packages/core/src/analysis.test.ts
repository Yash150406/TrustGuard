import { describe, expect, test } from "vitest";
import { assess, entropy, scanPage, scanUrl } from "./analysis";
import { clipUrl, pageReportSchema, type PageReport } from "./page-report";
import { levelFor, type Signal, type SourceResult } from "./types";

const ids = (signals: Signal[]) => signals.map((s) => s.id);
const ok = (...sources: SourceResult["source"][]): SourceResult[] =>
  sources.map((source) => ({ source, status: "ok" }));
const page = (over: Partial<PageReport> = {}): PageReport => ({
  opened: true,
  final: "https://example.com/",
  steps: ["https://example.com/"],
  status: 200,
  title: "Example",
  hosts: ["example.com"],
  blockedHosts: [],
  hasPassword: false,
  certError: false,
  download: null,
  screenshot: null,
  ...over,
});

describe("scanUrl", () => {
  test.each([
    ["https://bank.example@203.0.113.9/", ["at-trick", "ip-host"]],
    ["https://[2606:4700::1111]/", ["ip-host"]],
    ["https://xn--exmple-4nf.com/", ["punycode"]],
    ["https://a.b.c.d.example.com/", ["many-subdomains"]],
    ["https://secure-login.example.com/", ["bait-host"]],
    ["https://my-parcel-is-late.example.com/", ["many-hyphens"]],
    ["https://x7fq2kz9vw3bpt.com/", ["random-host"]],
    ["https://parcel.top/", ["risky-tld"]],
    ["https://bit.ly/abc", ["shortener"]],
    ["https://example.com/verify", ["bait-path"]],
    ["https://example.com/%6c%6f%67", ["encoded"]],
    ["https://example.com:8443/", ["odd-port"]],
    ["https://example.com/?next=https%3A%2F%2Fevil.test", ["url-in-params"]],
    [`https://example.com/${"a".repeat(150)}`, ["long-url"]],
  ])("%s", (url, expected) => expect(ids(scanUrl(url))).toEqual(expected));

  test.each([
    "https://example.com/",
    "https://www.bbc.co.uk/news/world",
    "https://en.wikipedia.org/wiki/URL_shortening",
    "https://example.com/a%20b?q=caf%C3%A9",
    "https://docs.google.com/document/d/1/edit",
  ])("ordinary links raise nothing: %s", (url) => expect(scanUrl(url)).toEqual([]));

  test("entropy of known values", () => {
    expect(entropy("aaaa")).toBeCloseTo(0);
    expect(entropy("abcd")).toBeCloseTo(2);
  });
});

describe("scanPage", () => {
  test("a clean page raises nothing, and www or a subdomain is the same site", () => {
    expect(scanPage("https://example.com/", page())).toEqual([]);
    expect(scanPage("https://example.com/", page({ final: "https://www.example.com/" }))).toEqual(
      [],
    );
    expect(scanPage("https://example.com/", page({ final: "https://login.example.com/" }))).toEqual(
      [],
    );
  });
  test("a lookalike ending is not the same site", () => {
    expect(ids(scanPage("https://bank.com/", page({ final: "https://notbank.com/" })))).toEqual([
      "other-site",
    ]);
  });
  test("each page finding", () => {
    expect(
      ids(
        scanPage(
          "https://example.com/",
          page({
            final: "http://example.com/",
            hasPassword: true,
            download: "a.exe",
            certError: true,
            blockedHosts: ["10.0.0.1"],
          }),
        ),
      ),
    ).toEqual([
      "bad-certificate",
      "private-network",
      "download",
      "password",
      "password-in-clear",
      "no-https",
    ]);
  });
  test("a shortened link is judged by where it lands", () => {
    const found = scanPage("https://bit.ly/x", page({ final: "https://203.0.113.9/" }));
    expect(ids(found)).toEqual(["other-site", "final-ip-host"]);
  });
  test("many hops", () => {
    const steps = [
      "https://a.test/",
      "https://b.test/",
      "https://c.test/",
      "https://a.test/z",
      "https://d.test/",
    ];
    expect(ids(scanPage("https://d.test/", page({ final: "https://d.test/", steps })))).toEqual([
      "many-hops",
    ]);
  });
});

describe("assess", () => {
  const sig = (category: string, points: number): Signal => ({
    id: "x",
    category,
    points,
    source: "local",
    evidenceRef: "",
    summary: "",
  });
  test("caps each category and clamps to 0-100", () => {
    expect(assess([sig("url", 40), sig("url", 40)], ok("page")).risk).toBe(60);
    expect(assess([sig("url", 90), sig("page", 90), sig("redirects", 90)], ok("page")).risk).toBe(
      100,
    );
    expect(assess([sig("url", -20)], ok("page")).risk).toBe(0);
  });
  test("level boundaries", () => {
    expect([39, 40, 69, 70].map(levelFor)).toEqual([
      "SAFE",
      "SUSPICIOUS",
      "SUSPICIOUS",
      "HIGH_RISK",
    ]);
  });
  test("a page that couldn't be opened is never SAFE, but strong evidence still counts", () => {
    const failed: SourceResult[] = [...ok("local"), { source: "page", status: "unavailable" }];
    expect(assess([], failed).level).toBeNull();
    expect(assess([sig("url", 60)], failed).level).toBe("SUSPICIOUS");
    expect(assess([], ok("local", "page")).level).toBe("SAFE");
  });
  test("confidence is separate from risk and only counts sources that answered", () => {
    const all = ok(
      "local",
      "page",
      "redirects",
      "visual",
      "phishing",
      "virustotal",
      "safebrowsing",
      "urlhaus",
      "rdap",
      "dns",
      "tls",
      "crtsh",
    );
    expect(assess([], all).confidence).toBe(100);
    expect(assess([], ok("local", "page", "redirects", "visual"))).toMatchObject({
      risk: 0,
      confidence: 40,
    });
  });
  test("a typical phishing page is HIGH_RISK, an ordinary login page is SAFE", () => {
    const run = (target: string, p: PageReport) =>
      assess([...scanUrl(target), ...scanPage(target, p)], ok("local", "page")).level;
    expect(
      run(
        "https://bank.example@203.0.113.9/",
        page({ final: "http://203.0.113.9/", hasPassword: true }),
      ),
    ).toBe("HIGH_RISK");
    expect(
      run("https://bit.ly/x", page({ final: "https://parcel-login.top/", hasPassword: true })),
    ).toBe("HIGH_RISK");
    expect(
      run(
        "https://github.com/login",
        page({ final: "https://github.com/login", hasPassword: true }),
      ),
    ).toBe("SAFE");
  });
});

describe("page reports from the checker", () => {
  test("shortening never hides the real host", () => {
    const clipped = clipUrl(`https://${"bank.example-".repeat(500)}@evil.test/${"p".repeat(5000)}`);
    expect(new URL(clipped).host).toBe("evil.test");
    expect(clipped.length).toBeLessThanOrEqual(2048);
  });
  test("long lists are cut, not refused", () => {
    const r = pageReportSchema.parse(
      page({ steps: Array(500).fill("https://a.test/"), title: "t".repeat(9999) }),
    );
    expect(r.steps).toHaveLength(20);
    expect(r.title).toHaveLength(300);
  });
  test.each([
    { final: "javascript:alert(1)" },
    { screenshot: "<svg onload=alert(1)>" },
    { status: "200" },
  ])("refuses %j", (bad) => {
    expect(pageReportSchema.safeParse({ ...page(), ...bad }).success).toBe(false);
  });
});
