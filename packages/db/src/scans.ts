import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { Assessment, Signal, SourceResult } from "@trustguard/core";
import type { DB } from "./client";
import { investigations, signals, sourceResults } from "./schema";

// What the worker writes. A job carries only an investigation id, so these aren't org-scoped:
// never call them from the web app.

const UNFINISHED = ["queued", "running"];
const open = (id: string) =>
  and(eq(investigations.id, id), inArray(investigations.status, UNFINISHED));

// Null when the investigation is gone or already finished, so a repeated job does nothing.
export async function beginScan(db: DB, id: string) {
  const [row] = await db
    .update(investigations)
    .set({ status: "running" })
    .where(open(id))
    .returning();
  return row ?? null;
}

export async function saveSource(db: DB, investigationId: string, r: SourceResult) {
  const values = {
    status: r.status,
    reason: r.reason ?? null,
    data: r.data ?? null,
    startedAt: r.startedAt ? new Date(r.startedAt) : null,
    finishedAt: r.finishedAt ? new Date(r.finishedAt) : null,
  };
  await db
    .insert(sourceResults)
    .values({ investigationId, source: r.source, ...values })
    .onConflictDoUpdate({
      target: [sourceResults.investigationId, sourceResults.source],
      set: values,
    });
}

export async function finishScan(
  db: DB,
  id: string,
  o: { signals: Signal[]; assessment: Assessment; scoringVersion: string; now: Date },
) {
  await db.transaction(async (tx) => {
    const done = await tx
      .update(investigations)
      .set({
        status: "complete",
        ...o.assessment,
        scoringVersion: o.scoringVersion,
        completedAt: o.now,
      })
      .where(open(id))
      .returning({ id: investigations.id });
    if (!done.length || !o.signals.length) return;
    await tx
      .insert(signals)
      .values(o.signals.map(({ id: signalId, ...s }) => ({ investigationId: id, signalId, ...s })));
  });
}

export async function failScan(db: DB, id: string, now: Date) {
  await db.update(investigations).set({ status: "failed", completedAt: now }).where(open(id));
}

const HOUR = 3_600_000;
export const SCREENSHOT_DAYS = 30;

// Hourly. Closes scans no worker ever finished, and drops old screenshots, the only large data here.
// shortcut: screenshots live in Postgres (about 0.1 MB each), move them to Supabase Storage before the
// 500 MB free database fills up. Keep the ones incidents and artifacts refer to once those exist.
export async function tidy(db: DB, now: Date) {
  const cutoff = new Date(now.getTime() - SCREENSHOT_DAYS * 24 * HOUR);
  await db
    .update(investigations)
    .set({ status: "failed", completedAt: now })
    .where(
      and(
        inArray(investigations.status, UNFINISHED),
        lt(investigations.createdAt, new Date(now.getTime() - 24 * HOUR)),
      ),
    );
  await db
    .update(sourceResults)
    .set({ data: sql`${sourceResults.data} - 'screenshot'` })
    .where(
      and(
        eq(sourceResults.source, "page"),
        lt(sourceResults.finishedAt, cutoff),
        sql`${sourceResults.data} ? 'screenshot'`,
      ),
    );
}
