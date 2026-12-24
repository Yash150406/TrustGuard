import { sql } from "drizzle-orm";
import { fromDrizzle, PgBoss, type ConstructorOptions, type JobWithMetadata } from "pg-boss";
import type { NormalizedTarget } from "@trustguard/core";
import type { DB } from "./client";
import { forOrg } from "./investigations";

export const SCAN_QUEUE = "scan";
export const TIDY_QUEUE = "tidy";
export type ScanJob = { investigationId: string };
export type ScanJobs = JobWithMetadata<ScanJob>[];

export class QueueNotReadyError extends Error {}

// Worker side: creates or upgrades the queue tables, then runs jobs.
export async function startQueue(options: ConstructorOptions): Promise<PgBoss> {
  const boss = new PgBoss(options);
  // Without a listener a dropped connection would crash the worker. pg-boss reconnects by itself.
  boss.on("error", (e) => console.error("[queue]", e.message));
  await boss.start();
  // Longer than a scan can take, so only a job whose worker died is run again.
  await boss.createQueue(SCAN_QUEUE, { expireInSeconds: 120, retryLimit: 2, retryDelay: 5 });
  await boss.createQueue(TIDY_QUEUE);
  return boss;
}

// One DATABASE_URL has to work for both drivers. With sslmode=require, `pg` also verifies the
// certificate and refuses Supabase's own CA; postgres.js, used everywhere else, does not.
export function queueConnection(databaseUrl: string): ConstructorOptions {
  const url = new URL(databaseUrl);
  const ssl =
    url.searchParams.get("sslmode") === "require" ? { rejectUnauthorized: false } : undefined;
  if (ssl) url.searchParams.delete("sslmode");
  return { connectionString: url.href, max: 3, ssl };
}

// Drizzle types a raw query's result as unknown; pg-boss accepts either driver's result shape.
const queueDb = (db: DB) => fromDrizzle(db as unknown as Parameters<typeof fromDrizzle>[0], sql);

const senders = new WeakMap<DB, Promise<PgBoss>>();

// Web side: only adds jobs, over the app's own connection. The worker looks after the queue itself.
function sender(db: DB): Promise<PgBoss> {
  let started = senders.get(db);
  if (!started) {
    const boss = new PgBoss({ db: queueDb(db), migrate: false, supervise: false, schedule: false });
    boss.on("error", (e) => console.error("[queue]", e.message));
    started = boss.start().catch((e: unknown) => {
      senders.delete(db); // try again on the next request
      throw new QueueNotReadyError(
        "The scan queue doesn't exist yet. Start the worker once to create it.",
        { cause: e },
      );
    });
    senders.set(db, started);
  }
  return started;
}

// The investigation and its job are saved together, so neither can exist without the other.
export async function submitInvestigation(
  db: DB,
  o: { orgId: string; userId: string; target: NormalizedTarget },
) {
  const boss = await sender(db);
  return db.transaction(async (tx) => {
    const inv = await forOrg(tx, o.orgId).investigations.create(o.target, o.userId);
    await boss.send(SCAN_QUEUE, { investigationId: inv.id } satisfies ScanJob, { db: queueDb(tx) });
    return inv;
  });
}
