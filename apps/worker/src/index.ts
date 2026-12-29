import {
  createDb,
  failScan,
  queueConnection,
  SCAN_QUEUE,
  startQueue,
  tidy,
  TIDY_QUEUE,
  type ScanJobs,
} from "@trustguard/db";
import { investigate } from "./investigate";

const { DATABASE_URL, CHECKER_URL = "http://127.0.0.1:3001" } = process.env;
if (!DATABASE_URL) throw new Error("Missing DATABASE_URL. See docs/environment.md.");
// Optional: each missing key leaves that check "Not connected yet".
const keys = {
  virustotal: process.env.VIRUSTOTAL_API_KEY,
  safebrowsing: process.env.SAFE_BROWSING_API_KEY,
  urlhaus: process.env.URLHAUS_AUTH_KEY,
};

const db = createDb(DATABASE_URL);
const boss = await startQueue(queueConnection(DATABASE_URL));

// Two at a time: each scan runs a full browser in the checker.
await boss.work(
  SCAN_QUEUE,
  { localConcurrency: 2, includeMetadata: true },
  async ([job]: ScanJobs) => {
    const { investigationId } = job!.data;
    try {
      await investigate(db, investigationId, CHECKER_URL, keys);
    } catch (e) {
      console.error(`[${investigationId}]`, e);
      if (job!.retryCount >= job!.retryLimit) await failScan(db, investigationId, new Date());
      throw e; // pg-boss runs it again
    }
  },
);
await boss.work(TIDY_QUEUE, () => tidy(db, new Date()));
await boss.schedule(TIDY_QUEUE, "17 * * * *");
const connected = Object.entries(keys).filter(([, key]) => key).map(([name]) => name);
console.log(`worker ready (reputation checks: ${connected.join(", ") || "none"})`);

// Lets running scans finish when the container is stopped.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void boss.stop().then(() => process.exit(0)));
}
