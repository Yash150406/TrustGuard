import { afterEach, expect, test, vi } from "vitest";
import { NEEDS_KEY } from "./types";
import { checkVirusTotal } from "./virustotal";

const link = "https://example.com/login?a=b";
const report = (stats: Record<string, number>) => ({
  data: { attributes: { last_analysis_stats: stats, last_analysis_date: 1_700_000_000 } },
});
const clean = { malicious: 0, suspicious: 0, harmless: 70, undetected: 20, timeout: 0 };

function answering(status: number, body: unknown) {
  return vi.fn<typeof fetch>(
    async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
}

afterEach(() => vi.restoreAllMocks());

test.each([undefined, ""])("without a key (%j) nothing is sent", async (key) => {
  const fetchFn = answering(200, report(clean));
  expect(await checkVirusTotal(link, key, fetchFn)).toEqual({
    result: { source: "virustotal", status: "unavailable", reason: NEEDS_KEY },
    signals: [],
  });
  expect(fetchFn).not.toHaveBeenCalled();
});

test("it looks the link up by its unpadded base64url id, with the key in a header", async () => {
  const fetchFn = answering(200, report(clean));
  await checkVirusTotal(link, "secret", fetchFn);
  const [url, init] = fetchFn.mock.calls[0]!;
  const id = Buffer.from(link).toString("base64url");
  expect(id).not.toMatch(/[=+/]/);
  expect(url).toBe(`https://www.virustotal.com/api/v3/urls/${id}`);
  expect(init?.headers).toEqual({ "x-apikey": "secret" });
  expect(init?.signal).toBeInstanceOf(AbortSignal);
});

test("a clean report is ok, with small evidence and no signals", async () => {
  const r = await checkVirusTotal(link, "secret", answering(200, report(clean)));
  expect(r.signals).toEqual([]);
  expect(r.result).toMatchObject({
    source: "virustotal",
    status: "ok",
    data: { stats: clean, lastAnalysisDate: "2023-11-14T22:13:20.000Z" },
    startedAt: expect.any(String),
    finishedAt: expect.any(String),
  });
  expect(JSON.stringify(r)).not.toContain("secret");
});

test.each([
  [{ ...clean, malicious: 5 }, "vt-malicious", 70, "5 of 95 security vendors on VirusTotal flag this link as dangerous."],
  [{ ...clean, malicious: 3 }, "vt-malicious", 70, "3 of 93 security vendors on VirusTotal flag this link as dangerous."],
  [{ ...clean, malicious: 1 }, "vt-few-malicious", 30, "1 of 91 security vendors on VirusTotal flags this link as dangerous."],
  [{ ...clean, malicious: 2, suspicious: 4 }, "vt-few-malicious", 30, "2 of 96 security vendors on VirusTotal flag this link as dangerous."],
  [{ ...clean, suspicious: 2 }, "vt-suspicious", 15, "2 of 92 security vendors on VirusTotal find this link suspicious."],
])("vendors' verdicts become one signal (%j)", async (stats, id, points, summary) => {
  const r = await checkVirusTotal(link, "secret", answering(200, report(stats)));
  expect(r.result.status).toBe("ok");
  expect(r.signals).toEqual([
    { id, points, summary, category: "virustotal", source: "virustotal", evidenceRef: "virustotal.stats" },
  ]);
});

test("a single suspicious vendor is not enough", async () => {
  const r = await checkVirusTotal(link, "secret", answering(200, report({ ...clean, suspicious: 1 })));
  expect(r.signals).toEqual([]);
});

test.each([
  [404, { error: { code: "NotFoundError" } }, "unavailable", "VirusTotal hasn't seen this link before."],
  [429, { error: { code: "QuotaExceededError" } }, "unavailable", "VirusTotal's free limit was reached. Try again later."],
  [401, { error: { code: "WrongCredentialsError" } }, "error", "VirusTotal didn't accept the API key."],
  [403, { error: { code: "ForbiddenError" } }, "error", "VirusTotal didn't accept the API key."],
  [503, { error: { code: "TransientError" } }, "error", "VirusTotal didn't answer. Try again in a moment."],
  [200, "not json{", "error", "VirusTotal didn't answer. Try again in a moment."],
  [200, { data: { attributes: {} } }, "error", "VirusTotal didn't answer. Try again in a moment."],
  [200, null, "error", "VirusTotal didn't answer. Try again in a moment."],
])("an answer of %i says why there's no verdict", async (status, body, outcome, reason) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchFn = answering(status, body);
  const r = await checkVirusTotal(link, "secret", fetchFn);
  expect(fetchFn).toHaveBeenCalledOnce();
  expect(r).toMatchObject({ result: { status: outcome, reason, finishedAt: expect.any(String) }, signals: [] });
  expect(r.result.data).toBeUndefined();
});

test("a network failure is caught, and the key is never logged", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchFn = vi.fn<typeof fetch>(async () => {
    throw new TypeError("fetch failed");
  });
  const r = await checkVirusTotal(link, "secret", fetchFn);
  expect(r).toMatchObject({
    result: { status: "error", reason: "VirusTotal didn't answer. Try again in a moment." },
    signals: [],
  });
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
});
