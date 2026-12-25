import { expect, test, vi } from "vitest";
import { checkUrlhaus } from "./urlhaus";
import { NEEDS_KEY } from "./types";

const link = "http://bad.example/payload.exe";
const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const listed = (url_status: string) => ({
  query_status: "ok",
  url_status,
  threat: "malware_download",
  date_added: "2026-12-01 10:00:00 UTC",
  tags: ["emotet", 5, "exe"],
  payloads: [{ big: "x".repeat(1000) }],
});

test("without a key it says so and never calls URLhaus", async () => {
  const fetchFn = vi.fn();
  for (const key of [undefined, ""])
    expect(await checkUrlhaus(link, key, fetchFn)).toEqual({
      result: { source: "urlhaus", status: "unavailable", reason: NEEDS_KEY },
      signals: [],
    });
  expect(fetchFn).not.toHaveBeenCalled();
});

test("it posts the link as a form with the key in the Auth-Key header", async () => {
  const fetchFn = answer(200, { query_status: "no_results" });
  await checkUrlhaus(link, "k3y", fetchFn);
  const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://urlhaus-api.abuse.ch/v1/url/");
  expect(init.method).toBe("POST");
  expect(init.headers).toEqual({ "Auth-Key": "k3y" });
  expect(init.body).toBeInstanceOf(URLSearchParams);
  expect(String(init.body)).toBe(new URLSearchParams({ url: link }).toString());
  expect(init.signal).toBeInstanceOf(AbortSignal);
});

test("a link URLhaus doesn't know is ok with no signals", async () => {
  const { result, signals } = await checkUrlhaus(link, "k", answer(200, { query_status: "no_results" }));
  expect(result).toMatchObject({ source: "urlhaus", status: "ok" });
  expect(Date.parse(result.startedAt!)).not.toBeNaN();
  expect(Date.parse(result.finishedAt!)).not.toBeNaN();
  expect(signals).toEqual([]);
});

test.each([
  ["online", "urlhaus-online", 70, /still active/],
  ["offline", "urlhaus-listed", 35, /before/],
  ["unknown", "urlhaus-listed", 35, /before/],
])("a listed link that is %s scores %s", async (status, id, points, summary) => {
  const { result, signals } = await checkUrlhaus(link, "k", answer(200, listed(status)));
  expect(result).toMatchObject({ status: "ok" });
  expect(result.data).toEqual({
    url_status: status,
    threat: "malware_download",
    date_added: "2026-12-01 10:00:00 UTC",
    tags: ["emotet", "exe"],
  });
  expect(signals).toEqual([
    {
      id,
      points,
      category: "urlhaus",
      source: "urlhaus",
      evidenceRef: "urlhaus.url",
      summary: expect.stringMatching(summary),
    },
  ]);
});

test.each([
  ["a link URLhaus can't read", 200, { query_status: "invalid_url" }, "unavailable", /couldn't look up/],
  ["no key accepted (401)", 401, { error: "Unauthorized" }, "error", /API key/],
  ["a wrong key (403)", 403, { query_status: "unknown_auth_key" }, "error", /API key/],
  ["a wrong key in the body", 200, { query_status: "unknown_auth_key" }, "error", /API key/],
  ["a server error", 503, "down", "error", /didn't answer/],
  ["malformed JSON", 200, "{not json", "error", /didn't answer/],
  ["an unexpected answer", 200, ["ok"], "error", /didn't answer/],
])("%s is reported, not thrown", async (_name, code, body, status, reason) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { result, signals } = await checkUrlhaus(link, "k", answer(code, body));
  expect(result).toMatchObject({ status, reason: expect.stringMatching(reason) });
  expect(signals).toEqual([]);
});

test("a network failure is an error, and the key never reaches the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchFn = vi.fn(async () => {
    throw new TypeError("fetch failed");
  });
  const { result } = await checkUrlhaus(link, "secret-key", fetchFn);
  expect(result).toMatchObject({ status: "error", reason: "URLhaus didn't answer. Try again in a moment." });
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain("secret-key");
  expect(JSON.stringify(result)).not.toContain("secret-key");
});
