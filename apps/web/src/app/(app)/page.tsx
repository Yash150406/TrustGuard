import Link from "next/link";
import { can, type RiskLevel } from "@trustguard/core";
import { forOrg } from "@trustguard/db";
import { db } from "@/db";
import { LEVEL_LABELS, LEVEL_TEXT, timeAgo } from "@/lib/labels";
import { requireMember } from "@/lib/session";
import { ScanForm } from "./scan-form";

const TRICKS = [
  {
    specimen: <><s>bank.example@</s><b>203.0.113.9</b></>,
    title: "A name in front of the real one",
    text: "Browsers ignore everything before the @. This link goes to a bare number.",
  },
  {
    specimen: <>ex<b>а</b>mple.com</>,
    title: "Lookalike letters",
    text: "That “а” is Cyrillic. The real address is xn--exmple-4nf.com.",
  },
  {
    specimen: <>short.example/x7 → <b>parcel-help.example</b></>,
    title: "A different destination",
    text: "The link ends up on a different site from the one it shows.",
  },
  {
    specimen: <b>invoice.pdf.exe</b>,
    title: "A file instead of a page",
    text: "You get the file’s name. The file itself is thrown away.",
  },
];

export default async function Home({ searchParams }: PageProps<"/">) {
  const { joined } = await searchParams;
  const me = await requireMember("investigation:read");
  const recent = await forOrg(db, me.orgId).investigations.list(20);
  const now = new Date();
  return (
    <div className="grid grid-cols-1 gap-8">
      {joined && (
        <p role="status" className="rounded-full border border-hair px-4 py-2 text-sm text-muted">
          You joined the org. Switch between orgs from the menu at the top.
        </p>
      )}

      <section className="mx-auto grid w-full max-w-3xl gap-6 py-8 sm:py-14">
        <div className="grid gap-3 sm:text-center">
          <h1 className="font-display text-4xl leading-tight font-light text-balance sm:text-5xl">
            See inside a link without opening it
          </h1>
          <p className="mx-auto max-w-xl text-pretty text-muted">
            TrustGuard opens it in a sealed browser far from your device, then shows you the page, where
            it really leads and what looks wrong.
          </p>
        </div>
        {can(me.role, "investigation:create") ? (
          <ScanForm />
        ) : (
          <p className="text-muted sm:text-center">
            You have view-only access here. Ask an admin to make you an analyst to scan links.
          </p>
        )}
      </section>

      {recent.length > 0 ? (
        <section className="panel-shell" aria-labelledby="recent-h">
          <div className="panel-core">
            <h2 id="recent-h" className="mb-2 font-display text-[15px] font-medium text-muted">
              Investigations
            </h2>
            <ul className="divide-y divide-hair">
              {recent.map((inv) => {
                const level = inv.level as RiskLevel | null;
                const label = level
                  ? LEVEL_LABELS[level]
                  : { complete: "Not enough evidence", failed: "Didn’t finish" }[inv.status] ?? "Scanning";
                return (
                  <li key={inv.id}>
                    <Link
                      href={`/investigations/${inv.id}`}
                      className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-x-4 rounded-chip py-3.5"
                    >
                      <span className={`text-right font-display text-2xl font-light tabular-nums ${level ? LEVEL_TEXT[level] : "text-muted"}`}>
                        <span className="sr-only">Risk </span>
                        {level ? inv.risk : "–"}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-[13.5px]">{inv.targetHost}</span>
                        <span className="text-sm text-muted">{label}</span>
                      </span>
                      <span className="text-sm text-muted">{timeAgo(inv.createdAt, now)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      ) : (
        <section aria-labelledby="tricks-h" className="grid gap-4">
          <h2 id="tricks-h" className="font-display text-xl font-light">
            Tricks it looks for
          </h2>
          <ul className="grid gap-3.5 sm:grid-cols-2">
            {TRICKS.map((t) => (
              <li key={t.title} className="panel-shell">
                <div className="panel-core grid content-start gap-3">
                  <p className="font-mono text-[15px] text-muted [overflow-wrap:anywhere] [&_b]:font-medium [&_b]:text-fg">
                    {t.specimen}
                  </p>
                  <div>
                    <h3 className="font-semibold">{t.title}</h3>
                    <p className="text-sm text-muted">{t.text}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
