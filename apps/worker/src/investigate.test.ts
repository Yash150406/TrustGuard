import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { normalizeTarget, SOURCE_IDS, type PageReport } from "@trustguard/core";
import { ensurePersonalOrg, forOrg, type DB } from "@trustguard/db";
import { makeUser, testDb } from "@trustguard/db/testing";
import { investigate, type SourceKeys } from "./investigate";
import { checkUrlhaus } from "./sources/urlhaus";

vi.mock("./sources/urlhaus", async (real) => {
  const mod = await real<typeof import("./sources/urlhaus")>();
  return { checkUrlhaus: vi.fn(mod.checkUrlhaus) };
});

const page: PageReport = {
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
  screenshot: "/9j/",
};
let answer: { status: number; body: string };
const checker = http.createServer((_req, res) => res.writeHead(answer.status).end(answer.body));
let checkerUrl: string;
beforeAll(async () => {
  await new Promise<void>((ok) => checker.listen(0, "127.0.0.1", ok));
  checkerUrl = `http://127.0.0.1:${(checker.address() as AddressInfo).port}`;
});
afterAll(() => void checker.close());

let db: DB;
let who: { orgId: string; userId: string };
beforeEach(async () => {
  db = await testDb();
  const u = await makeUser(db);
  who = { userId: u.id, orgId: await ensurePersonalOrg(db, u) };
});

async function run(
  link: string,
  status: number,
  body: unknown,
  url = checkerUrl,
  keys: SourceKeys = {},
) {
  answer = { status, body: typeof body === "string" ? body : JSON.stringify(body) };
  const mine = forOrg(db, who.orgId).investigations;
  const { id } = await mine.create(normalizeTarget(link), who.userId);
  await investigate(db, id, url, keys);
  const r = (await mine.report(id))!;
  const source = (name: string) => r.sources.find((s) => s.source === name);
  return { ...r, source, ids: r.signals.map((s) => s.signalId) };
}

test("a clean page completes, and every source says what happened to it", async () => {
  const r = await run("https://example.com/", 200, page);
  expect(r.investigation).toMatchObject({
    status: "complete",
    risk: 0,
    confidence: 35,
    level: "SAFE",
  });
  expect(r.sources.map((s) => s.source).sort()).toEqual([...SOURCE_IDS].sort());
  expect(r.source("page")).toMatchObject({ status: "ok", hasScreenshot: true });
  expect(r.source("virustotal")).toMatchObject({
    status: "unavailable",
    reason: expect.stringMatching(/API key/),
  });
});

test("findings from the link and the page are scored together", async () => {
  const r = await run("https://bank.example@203.0.113.9/", 200, {
    ...page,
    final: "http://203.0.113.9/",
    hasPassword: true,
  });
  expect(r.investigation.level).toBe("HIGH_RISK");
  expect(r.ids).toEqual(expect.arrayContaining(["at-trick", "ip-host", "password-in-clear"]));
});

test.each([
  [
    "a refused link keeps the checker's reason",
    422,
    { error: "Private." },
    "unavailable",
    "Private.",
  ],
  ["an error page isn't a checked page", 200, { ...page, status: 503 }, "unavailable", /503/],
  [
    "a page that didn't load",
    200,
    { ...page, opened: false, screenshot: null },
    "unavailable",
    /did not load/,
  ],
  ["a crashed checker", 500, { error: "stack trace" }, "error", /didn't answer/],
  [
    "a report with a bad address",
    200,
    { ...page, final: "javascript:alert(1)" },
    "error",
    /didn't answer/,
  ],
  ["an endless report", 200, " ".repeat(9_000_000), "error", /didn't answer/],
])("%s, and is never called safe", async (_name, status, body, expected, reason) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const r = await run("https://example.com/", status, body);
  log.mockRestore();
  expect(r.investigation).toMatchObject({ status: "complete", confidence: 10, level: null });
  expect(r.source("page")).toMatchObject({
    status: expected,
    reason: expect.stringMatching(reason),
  });
});

test("a blocklist hit is scored with the page and counts toward confidence", async () => {
  vi.mocked(checkUrlhaus).mockResolvedValueOnce({
    result: { source: "urlhaus", status: "ok" },
    signals: [
      {
        id: "urlhaus-online",
        category: "urlhaus",
        points: 70,
        source: "urlhaus",
        evidenceRef: "urlhaus.url",
        summary: "URLhaus lists this link as spreading malware, and it's still active.",
      },
    ],
  });
  const r = await run("https://example.com/", 200, { ...page, hasPassword: true }, checkerUrl, {
    urlhaus: "key",
  });
  expect(checkUrlhaus).toHaveBeenCalledWith("https://example.com/", "key");
  expect(r.investigation).toMatchObject({ risk: 90, confidence: 40, level: "HIGH_RISK" });
  expect(r.ids).toEqual(["urlhaus-online", "password"]);
  expect(r.source("urlhaus")).toMatchObject({ status: "ok" });
  expect(r.source("virustotal")).toMatchObject({ status: "unavailable" });
});

test("an unreachable checker still leaves the link checks", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const r = await run("https://bank.example@203.0.113.9/", 200, page, "http://127.0.0.1:1");
  log.mockRestore();
  expect(r.investigation).toMatchObject({ status: "complete", level: "SUSPICIOUS" });
});

test("the extended checker uses exact public metadata and detects pressure and brand mismatch", async () => {
  const real = globalThis.fetch;
  const mock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.origin === checkerUrl) return real(input, init);
    expect(init?.redirect).toBe("error");
    switch (url.hostname) {
      case "data.iana.org": return Response.json({ services: [[["com"], ["https://registry.example/"]]] });
      case "registry.example": return Response.json({
        ldhName: "example.com", events: [{ eventAction: "registration", eventDate: "2000-01-01" }],
      });
      case "cloudflare-dns.com": return Response.json({ Status: 0, Answer: [{ type: 1, data: "192.0.2.1" }] });
      case "crt.sh": return Response.json([{ name_value: "example.com", not_before: "2024-01-01" }]);
      default: throw new Error("unexpected request");
    }
  });
  try {
    const r = await run(page.final, 200, {
      ...page, hasPassword: true,
      observations: { hasText: true, request: true, urgent: true, threat: false, brands: ["paypal"] },
      certificate: { host: "example.com", validFrom: 100, validTo: 4102444800, protocol: "TLS 1.3" },
    });
    for (const key of ["tls", "rdap", "dns", "crtsh", "phishing", "visual"])
      expect(r.source(key)?.status).toBe("ok");
    expect(r.investigation.confidence).toBe(65);
    expect(r.ids).toEqual(expect.arrayContaining(["phishing-warning", "visual-warning"]));
  } finally {
    mock.mockRestore();
  }
});

test("a link containing a query never goes to a third-party URL reputation service", async () => {
  vi.mocked(checkUrlhaus).mockClear();
  const r = await run("https://example.com/?token=example", 200, page, checkerUrl, { urlhaus: "mock" });
  expect(checkUrlhaus).not.toHaveBeenCalled();
  expect(r.source("urlhaus")?.status).toBe("unavailable");
});
