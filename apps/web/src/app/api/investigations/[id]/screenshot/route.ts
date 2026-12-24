import { idSchema } from "@trustguard/core";
import { forOrg } from "@trustguard/db";
import { db } from "@/db";
import { AppError, errorResponse } from "@/lib/errors";
import { requireMember } from "@/lib/session";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireMember("investigation:read", { allowToken: true });
    const id = idSchema.safeParse((await ctx.params).id);
    const image = id.success ? await forOrg(db, me.orgId).investigations.screenshot(id.data) : null;
    if (!image) throw new AppError(404, "There is no screenshot for this investigation.");
    return new Response(Buffer.from(image, "base64"), {
      headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=3600" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
