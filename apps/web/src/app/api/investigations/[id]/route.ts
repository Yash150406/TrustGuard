import { idSchema } from "@trustguard/core";
import { db } from "@/db";
import { AppError, errorResponse } from "@/lib/errors";
import { getReport } from "@/lib/investigations";
import { requireMember } from "@/lib/session";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireMember("investigation:read", { allowToken: true });
    const id = idSchema.safeParse((await ctx.params).id);
    const report = id.success ? await getReport(db, me.orgId, id.data) : null;
    if (!report) throw new AppError(404, "That investigation doesn't exist in this org.");
    return Response.json(report);
  } catch (e) {
    return errorResponse(e);
  }
}
