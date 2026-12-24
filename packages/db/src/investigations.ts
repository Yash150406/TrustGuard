import { and, desc, eq, sql } from "drizzle-orm";
import type { NormalizedTarget } from "@trustguard/core";
import type { DB } from "./client";
import { investigations, signals, sourceResults } from "./schema";

// Every org-owned query lives behind forOrg so an org id can't be forgotten.
export function forOrg(db: DB, orgId: string) {
  const mine = (id: string) => and(eq(investigations.id, id), eq(investigations.orgId, orgId));
  return {
    investigations: {
      async create(target: NormalizedTarget, createdBy: string) {
        const [row] = await db
          .insert(investigations)
          .values({ orgId, createdBy, targetUrl: target.url, targetHost: target.host })
          .returning();
        return row!;
      },
      async get(id: string) {
        const [row] = await db
          .select()
          .from(investigations)
          .where(mine(id));
        return row ?? null;
      },
      // Everything the investigation page shows, except the screenshot: the page asks for this
      // every second, and the image is a hundred times the size of the rest.
      async report(id: string) {
        const investigation = await this.get(id);
        if (!investigation) return null;
        const [sources, found] = await Promise.all([
          db
            .select({
              source: sourceResults.source,
              status: sourceResults.status,
              reason: sourceResults.reason,
              data: sql<unknown>`${sourceResults.data} - 'screenshot'`,
              hasScreenshot: sql<boolean>`coalesce(${sourceResults.data} ->> 'screenshot', '') <> ''`,
            })
            .from(sourceResults)
            .where(eq(sourceResults.investigationId, id)),
          db
            .select()
            .from(signals)
            .where(eq(signals.investigationId, id))
            .orderBy(desc(signals.points), signals.signalId),
        ]);
        return { investigation, sources, signals: found };
      },
      // Base64 JPEG, or null.
      async screenshot(id: string) {
        const [row] = await db
          .select({ image: sql<string | null>`${sourceResults.data} ->> 'screenshot'` })
          .from(sourceResults)
          .innerJoin(investigations, eq(investigations.id, sourceResults.investigationId))
          .where(and(mine(id), eq(sourceResults.source, "page")));
        return row?.image ?? null;
      },
      async list(limit = 50) {
        return db
          .select()
          .from(investigations)
          .where(eq(investigations.orgId, orgId))
          .orderBy(desc(investigations.createdAt))
          .limit(limit);
      },
    },
  };
}
