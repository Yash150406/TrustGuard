import { db } from "@/db";
import { errorResponse } from "@/lib/errors";
import { startInvestigation } from "@/lib/investigations";
import { requireMember } from "@/lib/session";

export async function POST(req: Request) {
  try {
    const me = await requireMember("investigation:create", { allowToken: true });
    const body = await req.json().catch(() => null);
    const { id, status } = await startInvestigation(db, me, body?.target);
    return Response.json({ id, status }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
