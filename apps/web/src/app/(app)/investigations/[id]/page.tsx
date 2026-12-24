import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can, idSchema } from "@trustguard/core";
import { LiveReport } from "@/components/live-report";
import { db } from "@/db";
import { getReport } from "@/lib/investigations";
import { requireMember } from "@/lib/session";

export const metadata: Metadata = { title: "Investigation · TrustGuard" };

export default async function Investigation({ params }: PageProps<"/investigations/[id]">) {
  const me = await requireMember("investigation:read");
  const id = idSchema.safeParse((await params).id);
  const report = id.success ? await getReport(db, me.orgId, id.data) : null;
  if (!report) notFound();
  return (
    <LiveReport key={report.id} initial={report} canScan={can(me.role, "investigation:create")} />
  );
}
