import { beforeEach, expect, test, vi } from "vitest";
import { ensurePersonalOrg, finishScan, saveSource, type DB } from "@trustguard/db";
import { makeUser, testDb, testQueue } from "@trustguard/db/testing";
import type { Member } from "@/lib/membership";
import { AppError } from "@/lib/errors";

const state = vi.hoisted(() => ({ db: undefined as unknown as DB, member: null as Member | null }));
vi.mock("@/db", () => ({
  get db() {
    return state.db;
  },
}));
vi.mock("@/lib/session", () => ({
  requireMember: async (action: string, opts?: { allowToken?: boolean }) => {
    if (!state.member) throw new AppError(401, "Sign in to continue.");
    if (!opts?.allowToken) throw new Error("the extension must be able to call this route");
    if (action === "investigation:create" && state.member.role === "viewer") {
      throw new AppError(403, "Your role doesn't allow this.");
    }
    return state.member;
  },
}));

const { POST } = await import("./route");
const { GET } = await import("./[id]/route");
const screenshot = await import("./[id]/screenshot/route");

const post = (target: unknown) =>
  POST(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ target }) }));
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = new Request("http://localhost/x");

async function newMember(): Promise<Member> {
  const u = await makeUser(state.db);
  return { userId: u.id, orgId: await ensurePersonalOrg(state.db, u), role: "owner" };
}
beforeEach(async () => {
  state.db = await testDb();
  state.member = await newMember();
});

test("create, poll and read a finished investigation, screenshot included", async () => {
  await testQueue(state.db);
  const created = await post("example.com");
  expect(created.status).toBe(201);
  const { id, status } = await created.json();
  expect(status).toBe("queued");
  expect((await screenshot.GET(req, ctx(id))).status).toBe(404);

  await saveSource(state.db, id, {
    source: "page",
    status: "ok",
    data: { title: "Hi", hosts: [], screenshot: "/9j/" },
  });
  await finishScan(state.db, id, {
    signals: [
      {
        id: "no-https",
        category: "page",
        points: 10,
        source: "page",
        evidenceRef: "page.final",
        summary: "x",
      },
    ],
    assessment: { risk: 10, confidence: 35, level: "SAFE" },
    scoringVersion: "1",
    now: new Date(),
  });
  const body = await (await GET(req, ctx(id))).json();
  expect(body).toMatchObject({
    target: "http://example.com/",
    status: "complete",
    risk: 10,
    level: "SAFE",
    hasScreenshot: true,
    page: { title: "Hi" },
    signals: [{ id: "no-https", points: 10 }],
  });
  expect(JSON.stringify(body)).not.toContain("/9j/");
  const image = await screenshot.GET(req, ctx(id));
  expect(image.headers.get("content-type")).toBe("image/jpeg");

  state.member = await newMember();
  expect((await GET(req, ctx(id))).status).toBe(404);
  expect((await screenshot.GET(req, ctx(id))).status).toBe(404);
});

test("bad links and ids are refused with a reason", async () => {
  const res = await post("javascript:alert(1)");
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe("Only http and https URLs can be scanned.");
  expect((await post(undefined)).status).toBe(400);
  expect((await GET(req, ctx("not-a-uuid"))).status).toBe(404);
});

test("before the worker's first start, the answer says what to do", async () => {
  const res = await post("example.com");
  expect(res.status).toBe(503);
  expect((await res.json()).error).toMatch(/Start the worker/);
});

test("the 21st scan of the day is refused", async () => {
  await testQueue(state.db);
  for (let i = 0; i < 20; i++) expect((await post("example.com")).status).toBe(201);
  const res = await post("example.com");
  expect(res.status).toBe(429);
  expect((await res.json()).error).toMatch(/20 scans/);
});

test("viewers can't scan and signed-out callers get 401", async () => {
  state.member = { ...state.member!, role: "viewer" };
  expect((await post("example.com")).status).toBe(403);
  state.member = null;
  expect((await post("example.com")).status).toBe(401);
});
