import Link from "next/link";
import { can, type RiskLevel } from "@trustguard/core";
import { forOrg } from "@trustguard/db";
import { StartScreen } from "@/components/start-screen";
import { db } from "@/db";
import { LEVEL_LABELS, LEVEL_TEXT, timeAgo } from "@/lib/labels";
import { requireMember } from "@/lib/session";
import { ScanForm } from "./scan-form";

export default async function Home({ searchParams }: PageProps<"/">) {
  const { joined } = await searchParams;
  const me = await requireMember("investigation:read");
  const recent = await forOrg(db, me.orgId).investigations.list(20);
  const now = new Date();
  return (
    <StartScreen
      after={
        recent.length > 0 && (
          <section className="gutter pt-8 pb-[clamp(56px,8vw,104px)] md:pt-0" aria-labelledby="recent-h">
            <h2 id="recent-h" className="heading">
              Investigations
            </h2>
            <ul className="mt-6 border-b border-hair">
              {recent.map((inv) => {
                const level = inv.level as RiskLevel | null;
                const label = level
                  ? LEVEL_LABELS[level]
                  : ({ complete: "Not enough evidence", failed: "Didn’t finish" }[inv.status] ??
                    "Checking");
                const color = level ? LEVEL_TEXT[level] : "text-muted";
                return (
                  <li key={inv.id} className="border-t border-hair">
                    <Link
                      href={`/investigations/${inv.id}`}
                      className="group grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 py-4 md:gap-x-4 md:grid-cols-[4.5rem_minmax(0,1fr)_14rem_8rem]"
                    >
                      <span
                        className={`text-2xl font-bold tabular-nums md:text-3xl [font-stretch:112%] max-md:row-span-2 ${color}`}
                      >
                        <span className="sr-only">Risk </span>
                        {level ? inv.risk : "–"}
                      </span>
                      <span className="address font-bold group-hover:underline max-md:col-span-2">
                        {inv.targetHost}
                      </span>
                      <span className={`font-semibold ${color}`}>{label}</span>
                      <span className="text-right text-sm text-muted">
                        {timeAgo(inv.createdAt, now)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )
      }
    >
      {joined && (
        <p role="status" className="mb-4 font-semibold">
          You joined the org. Switch between orgs from the menu at the top.
        </p>
      )}
      {can(me.role, "investigation:create") ? (
        <ScanForm />
      ) : (
        <p className="font-semibold">
          You have view-only access here. Ask an admin to make you an analyst to check links.
        </p>
      )}
    </StartScreen>
  );
}
