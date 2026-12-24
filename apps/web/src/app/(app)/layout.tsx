import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@trustguard/core";
import { listMyOrgs } from "@trustguard/db";
import { auth } from "@/auth";
import { Brand } from "@/components/brand";
import { db } from "@/db";
import { AppError } from "@/lib/errors";
import { requireMember } from "@/lib/session";
import { OrgSwitcher } from "./org-switcher";
import { HeaderScan } from "./scan-form";
import { signOutAction } from "./shell-actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  let me;
  try {
    me = await requireMember("investigation:read");
  } catch (e) {
    if (e instanceof AppError && e.status === 401) redirect("/signin");
    throw e;
  }
  const [orgs, session] = await Promise.all([listMyOrgs(db, me.userId), auth()]);

  const link = "inline-flex min-h-11 items-center font-semibold hover:underline hover:underline-offset-4";
  return (
    <>
      <header className="gutter relative z-10 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 py-4 sm:flex sm:flex-wrap sm:gap-x-6 lg:gap-x-8">
        <Brand />
        {can(me.role, "investigation:create") && <HeaderScan />}
        <nav className="flex gap-x-5 max-sm:row-start-2 max-sm:gap-x-4" aria-label="Main">
          <Link href="/" className={link}>
            Investigations
          </Link>
          <Link href="/settings" className={link}>
            Settings
          </Link>
        </nav>
        {/* Kept to the left, clear of the fishing line that hangs down the start screen. */}
        <div className="flex min-w-0 items-center gap-x-5 max-sm:contents">
          <OrgSwitcher orgs={orgs} current={me.orgId} />
          <form action={signOutAction} className="shrink-0 max-sm:col-start-2 max-sm:row-start-1 max-sm:justify-self-end">
            <button title={session?.user?.email ?? undefined} className={link}>
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main>{children}</main>
    </>
  );
}
