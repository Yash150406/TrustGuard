import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { normalizeTarget, type Signal } from "@trustguard/core";
import type { DB } from "./client";
import { forOrg } from "./investigations";
import { ensurePersonalOrg } from "./orgs";
import { QueueNotReadyError, SCAN_QUEUE, submitInvestigation, type ScanJob } from "./queue";
import { beginScan, failScan, finishScan, saveSource, tidy } from "./scans";
import { investigations } from "./schema";
import { makeUser, testDb, testQueue } from "./testing";

let db: DB;
let who: { orgId: string; userId: string };
const now = new Date("2026-12-24T12:00:00Z");
const target = normalizeTarget("https://example.com/");
const signal: Signal = {
  id: "ip-host",
  category: "url",
  points: 35,
  source: "local",
  evidenceRef: "url.host",
  summary: "x",
};
const finish = (id: string) =>
  finishScan(db, id, {
    signals: [signal],
    assessment: { risk: 35, confidence: 35, level: "SAFE" },
    scoringVersion: "1",
    now,
  });
const create = () => forOrg(db, who.orgId).investigations.create(target, who.userId);
const report = (id: string) => forOrg(db, who.orgId).investigations.report(id);

beforeEach(async () => {
  db = await testDb();
  const u = await makeUser(db);
  who = { userId: u.id, orgId: await ensurePersonalOrg(db, u) };
});

test("submitting saves the investigation and its job together", async () => {
  const boss = await testQueue(db);
  const inv = await submitInvestigation(db, { ...who, target });
  const [job] = await boss.fetch<ScanJob>(SCAN_QUEUE);
  expect(job?.data).toEqual({ investigationId: inv.id });
  await boss.stop({ graceful: false });
});

test("without a queue nothing is saved, and submitting works once the worker has started", async () => {
  await expect(submitInvestigation(db, { ...who, target })).rejects.toBeInstanceOf(
    QueueNotReadyError,
  );
  expect(await forOrg(db, who.orgId).investigations.list()).toHaveLength(0);
  const boss = await testQueue(db);
  await submitInvestigation(db, { ...who, target });
  expect(await forOrg(db, who.orgId).investigations.list()).toHaveLength(1);
  await boss.stop({ graceful: false });
});

test("a scan is stored once, even if its job runs twice", async () => {
  const { id } = await create();
  expect((await beginScan(db, id))?.status).toBe("running");
  expect(await beginScan(db, id)).not.toBeNull(); // a retry after a crash picks it up again
  await finish(id);
  await finish(id);
  await failScan(db, id, now);
  expect(await beginScan(db, id)).toBeNull();
  expect(await report(id)).toMatchObject({
    investigation: {
      status: "complete",
      risk: 35,
      confidence: 35,
      level: "SAFE",
      scoringVersion: "1",
    },
    signals: [{ signalId: "ip-host", points: 35 }],
  });
});

test("the screenshot is served separately, and only to its own org", async () => {
  const { id } = await create();
  await saveSource(db, id, { source: "page", status: "running" });
  expect((await report(id))?.sources[0]).toMatchObject({ status: "running", hasScreenshot: false });
  await saveSource(db, id, {
    source: "page",
    status: "ok",
    data: { title: "Hi", screenshot: "aGk=" },
  });
  const r = await report(id);
  expect(r?.sources).toEqual([
    { source: "page", status: "ok", reason: null, data: { title: "Hi" }, hasScreenshot: true },
  ]);
  expect(await forOrg(db, who.orgId).investigations.screenshot(id)).toBe("aGk=");

  const other = await ensurePersonalOrg(db, await makeUser(db, "Other"));
  expect(await forOrg(db, other).investigations.report(id)).toBeNull();
  expect(await forOrg(db, other).investigations.screenshot(id)).toBeNull();
});

test("tidying drops screenshots after 30 days and closes abandoned scans", async () => {
  const day = 86_400_000;
  const [old, recent, stuck] = [await create(), await create(), await create()];
  for (const [inv, age] of [
    [old, 31],
    [recent, 29],
  ] as const) {
    await saveSource(db, inv.id, {
      source: "page",
      status: "ok",
      data: { title: "Hi", screenshot: "aGk=" },
      finishedAt: new Date(now.getTime() - age * day).toISOString(),
    });
    await finish(inv.id);
  }
  await db
    .update(investigations)
    .set({ createdAt: new Date(now.getTime() - 2 * day) })
    .where(eq(investigations.id, stuck.id));
  await tidy(db, now);
  const mine = forOrg(db, who.orgId).investigations;
  expect(await mine.screenshot(old.id)).toBeNull();
  expect((await report(old.id))?.sources[0]?.data).toEqual({ title: "Hi" });
  expect(await mine.screenshot(recent.id)).toBe("aGk=");
  expect((await mine.get(stuck.id))?.status).toBe("failed");
  expect((await mine.get(old.id))?.status).toBe("complete");
});
