import { afterEach, expect, test, vi } from "vitest";
import { checkSafeBrowsing } from "./safebrowsing";
import { NEEDS_KEY } from "./types";

const link = "https://example.com/login?a=b";
const key = "se cret&x";

function answering(status: number, body: unknown) {
  return vi.fn<typeof fetch>(
    async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
}
const matching = (...types: string[]) =>
  answering(200, {
    matches: types.map((threatType) => ({
      threatType,
      platformType: "ANY_PLATFORM",
      threat: { url: link },
      cacheDuration: "300s",
    })),
  });
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

afterEach(() => vi.restoreAllMocks());

test.each([undefined, ""])("without a key (%j) nothing is sent", async (k) => {
  const fetchFn = answering(200, {});
  expect(await checkSafeBrowsing(link, k, fetchFn)).toEqual({
    result: { source: "safebrowsing", status: "unavailable", reason: NEEDS_KEY },
    signals: [],
  });
  expect(fetchFn).not.toHaveBeenCalled();
});

test("it posts the link to the v4 lookup, with the key encoded in the query", async () => {
  const fetchFn = answering(200, {});
  await checkSafeBrowsing(link, key, fetchFn);
  const [url, init] = fetchFn.mock.calls[0]!;
  expect(url).toBe("https://safebrowsing.googleapis.com/v4/threatMatches:find?key=se%20cret%26x");
  expect(init?.method).toBe("POST");
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  expect(JSON.parse(init!.body as string)).toEqual({
    client: { clientId: "trustguard", clientVersion: "1" },
    threatInfo: {
      threatTypes: [
        "SOCIAL_ENGINEERING",
        "MALWARE",
        "UNWANTED_SOFTWARE",
        "POTENTIALLY_HARMFUL_APPLICATION",
      ],
      platformTypes: ["ANY_PLATFORM"],
      threatEntryTypes: ["URL"],
      threatEntries: [{ url: link }],
    },
  });
});

test("no matches is ok, with no signals", async () => {
  const r = await checkSafeBrowsing(link, key, answering(200, {}));
  expect(r.signals).toEqual([]);
  expect(r.result).toMatchObject({
    source: "safebrowsing",
    status: "ok",
    data: { threatTypes: [] },
    startedAt: expect.any(String),
    finishedAt: expect.any(String),
  });
  expect(JSON.stringify(r)).not.toContain("cret");
});

test.each([
  ["SOCIAL_ENGINEERING", "sb-phishing", 70, /phishing/],
  ["MALWARE", "sb-malware", 70, /malware/],
  ["UNWANTED_SOFTWARE", "sb-unwanted", 40, /unwanted/],
  ["POTENTIALLY_HARMFUL_APPLICATION", "sb-unwanted", 40, /unwanted/],
])("%s is scored as %s", async (type, id, points, summary) => {
  const r = await checkSafeBrowsing(link, key, matching(type));
  expect(r.result).toMatchObject({ status: "ok", data: { threatTypes: [type] } });
  expect(r.signals).toEqual([
    {
      id,
      points,
      category: "safebrowsing",
      source: "safebrowsing",
      evidenceRef: "safebrowsing.matches",
      summary: expect.stringMatching(summary),
    },
  ]);
});

test("repeated and unknown matches give one signal per kind", async () => {
  const fetchFn = matching(
    "SOCIAL_ENGINEERING",
    "SOCIAL_ENGINEERING",
    "MALWARE",
    "UNWANTED_SOFTWARE",
    "POTENTIALLY_HARMFUL_APPLICATION",
    "constructor",
  );
  const r = await checkSafeBrowsing(link, key, fetchFn);
  expect(r.signals.map((s) => s.id)).toEqual(["sb-phishing", "sb-malware", "sb-unwanted"]);
});

test("the free limit running out leaves it unavailable", async () => {
  const r = await checkSafeBrowsing(
    link,
    key,
    answering(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED" } }),
  );
  expect(r).toMatchObject({
    result: { status: "unavailable", reason: expect.stringMatching(/free limit/) },
    signals: [],
  });
});

test.each([
  [
    400,
    {
      error: { code: 400, message: "API key not valid.", details: [{ reason: "API_KEY_INVALID" }] },
    },
  ],
  [403, { error: { code: 403, status: "PERMISSION_DENIED", message: "API has not been used." } }],
])("a rejected key (%i) is an error that says so", async (status, body) => {
  const r = await checkSafeBrowsing(link, key, answering(status, body));
  expect(r.result).toMatchObject({
    status: "error",
    reason: "Google Safe Browsing didn't accept the API key.",
  });
});

test.each([
  [
    "the network fails",
    vi.fn<typeof fetch>(async () => {
      throw new TypeError(`fetch failed: ...?key=${encodeURIComponent(key)} ${key}`);
    }),
  ],
  ["Google has an outage", answering(503, "Service Unavailable")],
  ["the answer isn't JSON", answering(200, "<html>")],
  ["the answer has an odd shape", answering(200, { matches: "yes" })],
])("when %s it is an error, and the key is never logged", async (_, fetchFn) => {
  const log = quiet();
  const r = await checkSafeBrowsing(link, key, fetchFn);
  expect(r).toMatchObject({
    result: {
      status: "error",
      reason: "Google Safe Browsing didn't answer. Try again in a moment.",
      finishedAt: expect.any(String),
    },
    signals: [],
  });
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/cret/);
});
