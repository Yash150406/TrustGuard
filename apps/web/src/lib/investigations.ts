import {
  createInvestigationInput,
  SOURCE_IDS,
  type InvestigationStatus,
  type PageReport,
  type RiskLevel,
  type SourceId,
  type SourceStatus,
} from "@trustguard/core";
import { forOrg, hit, QueueNotReadyError, submitInvestigation, type DB } from "@trustguard/db";
import { AppError } from "./errors";
import type { Member } from "./membership";

export const DAILY_LIMIT = 20;

export async function startInvestigation(db: DB, me: Member, target: unknown, now = new Date()) {
  const input = createInvestigationInput.safeParse({ target });
  if (!input.success)
    throw new AppError(400, input.error.issues[0]?.message ?? "Enter a URL or domain.");
  const rl = await hit(db, {
    key: `investigate:${me.userId}`,
    limit: DAILY_LIMIT,
    windowMs: 86_400_000,
    now,
  });
  if (!rl.allowed) {
    throw new AppError(
      429,
      `You've used all ${DAILY_LIMIT} scans for today. They reset at midnight UTC.`,
    );
  }
  try {
    return await submitInvestigation(db, {
      orgId: me.orgId,
      userId: me.userId,
      target: input.data.target,
    });
  } catch (e) {
    if (e instanceof QueueNotReadyError) {
      throw new AppError(503, "Scanning isn't set up yet. Start the worker once, then try again.");
    }
    throw e;
  }
}

export type Report = {
  id: string;
  target: string;
  status: InvestigationStatus;
  risk: number | null;
  confidence: number | null;
  level: RiskLevel | null;
  createdAt: string;
  sources: { source: SourceId; status: SourceStatus; reason: string | null }[];
  signals: { id: string; points: number; summary: string; evidenceRef: string }[];
  page: Omit<PageReport, "steps" | "final" | "screenshot"> | null;
  route: Pick<PageReport, "steps" | "final"> | null;
  hasScreenshot: boolean;
};

// The investigation as the page and the API show it. Null when it isn't in this org.
export async function getReport(db: DB, orgId: string, id: string): Promise<Report | null> {
  const found = await forOrg(db, orgId).investigations.report(id);
  if (!found) return null;
  const { investigation: inv, sources, signals } = found;
  const page = sources.find((s) => s.source === "page");
  const order = (s: string) => SOURCE_IDS.indexOf(s as SourceId);
  return {
    id: inv.id,
    target: inv.targetUrl,
    status: inv.status as InvestigationStatus,
    risk: inv.risk,
    confidence: inv.confidence,
    level: inv.level as RiskLevel | null,
    createdAt: inv.createdAt.toISOString(),
    sources: sources
      .map((s) => ({
        source: s.source as SourceId,
        status: s.status as SourceStatus,
        reason: s.reason,
      }))
      .sort((a, b) => order(a.source) - order(b.source)),
    signals: signals.map((s) => ({
      id: s.signalId,
      points: s.points,
      summary: s.summary,
      evidenceRef: s.evidenceRef,
    })),
    // Validated by the worker before it was stored.
    page: (page?.data ?? null) as Report["page"],
    route: (sources.find((s) => s.source === "redirects")?.data ?? null) as Report["route"],
    hasScreenshot: page?.hasScreenshot ?? false,
  };
}
