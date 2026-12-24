"use server";

import { redirect } from "next/navigation";
import { db } from "@/db";
import { AppError, logError } from "@/lib/errors";
import { startInvestigation } from "@/lib/investigations";
import { requireMember } from "@/lib/session";

export type ScanState = { error?: string; target?: string };

export async function startScan(_prev: ScanState, f: FormData): Promise<ScanState> {
  const target = String(f.get("target") ?? "");
  let id: string;
  try {
    const me = await requireMember("investigation:create");
    ({ id } = await startInvestigation(db, me, target));
  } catch (e) {
    if (e instanceof AppError) return { error: e.publicMessage, target };
    logError(crypto.randomUUID(), e);
    return { error: "Something went wrong. Try again in a moment.", target };
  }
  redirect(`/investigations/${id}`);
}
