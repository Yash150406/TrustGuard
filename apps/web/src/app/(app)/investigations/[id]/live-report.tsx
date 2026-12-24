"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { SourceStatus } from "@trustguard/core";
import { Address } from "@/components/address";
import type { Report } from "@/lib/investigations";
import { LEVEL_LABELS, LEVEL_TEXT, SOURCE_LABELS } from "@/lib/labels";
import { ScanAgain } from "../../scan-form";

const ADVICE = {
  SAFE: "Nothing it checked points to a scam. That isn’t proof, so if you weren’t expecting this link, leave it.",
  SUSPICIOUS:
    "Something about this link doesn’t add up. Don’t enter a password or open a file from it.",
  HIGH_RISK: "This link has the marks of a scam. Don’t open it.",
};

function verdict(r: Report, slow: boolean): { title: string; text: string } {
  if (r.status === "queued") {
    return slow
      ? {
          title: "Still waiting",
          text: "The scanner hasn’t picked this up yet. It may be offline. This page updates by itself.",
        }
      : { title: "Waiting for the scanner", text: "Your link is next in line." };
  }
  if (r.status === "running") {
    return {
      title: "Opening the link",
      text: "A sealed browser is loading it now. This can take up to 45 seconds.",
    };
  }
  if (r.status === "failed")
    return {
      title: "The scan didn’t finish",
      text: "There’s no result for this link. Try scanning it again.",
    };
  if (!r.level) {
    return {
      title: "Not enough evidence",
      text: "The page couldn’t be checked, so there’s no verdict. Treat the link as unknown, not as safe.",
    };
  }
  return { title: LEVEL_LABELS[r.level], text: ADVICE[r.level] };
}

export function LiveReport({ initial, canScan }: { initial: Report; canScan: boolean }) {
  const [report, setReport] = useState(initial);
  const [slow, setSlow] = useState(false);
  const { id, status } = report;
  const live = status === "queued" || status === "running";

  useEffect(() => {
    if (!live) return;
    let stopped = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/investigations/${id}`);
        if (res.ok && !stopped) setReport(await res.json());
      } catch {
        // A dropped connection: the next round tries again.
      }
      if (!stopped) timer = setTimeout(poll, 1000);
    };
    let timer = setTimeout(poll, 1000);
    const slowTimer = setTimeout(() => setSlow(true), 20_000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(slowTimer);
    };
  }, [id, live]);

  const { title, text } = verdict(report, slow);
  const answered = report.sources.filter((s) => s.status === "ok").length;
  const { page, route } = report;
  const pageSource = report.sources.find((s) => s.source === "page");
  const host = new URL(route?.final ?? report.target).host;

  return (
    <div data-risk={report.level ?? "NONE"} className="grid grid-cols-1 gap-3.5 lg:grid-cols-12">
      <section className="panel-shell lg:col-span-7" aria-labelledby="verdict-h">
        <div className="panel-core grid content-between gap-8 sm:p-7">
          <div className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-8">
            <Gauge report={report} live={live} />
            <div className="grid gap-2" role="status">
              <h1
                id="verdict-h"
                className={`font-display text-3xl leading-tight font-light ${report.level ? LEVEL_TEXT[report.level] : ""}`}
              >
                {title}
              </h1>
              <p className="max-w-prose text-pretty text-muted">{text}</p>
            </div>
          </div>
          <div className="grid gap-5">
            {report.confidence !== null && (
              <Confidence value={report.confidence} answered={answered} />
            )}
            <div className="flex flex-wrap items-end justify-between gap-4 border-t border-hair pt-5">
              <div className="min-w-0 flex-1 basis-64">
                <p className="mb-1 text-sm text-muted">Link you gave</p>
                <Address url={report.target} />
              </div>
              {!live && canScan && <ScanAgain target={report.target} />}
            </div>
          </div>
        </div>
      </section>

      <section className="panel-shell lg:col-span-5" aria-labelledby="shot-h">
        <div className="panel-core grid content-start gap-3">
          <h2 id="shot-h" className="font-display text-[15px] font-medium text-muted">
            What it looks like
          </h2>
          <div className="relative grid aspect-[16/10] place-items-center overflow-hidden rounded-chip border border-hair">
            {report.hasScreenshot ? (
              <Image
                unoptimized
                src={`/api/investigations/${id}/screenshot`}
                width={1280}
                height={800}
                alt={`Screenshot of the page at ${host}`}
                className="h-full w-full object-cover object-top"
              />
            ) : live ? (
              <span className="sweep" aria-hidden="true" />
            ) : (
              <p className="max-w-xs p-6 text-center text-sm text-muted">
                {pageSource?.reason ??
                  (page?.download
                    ? "It’s a file, not a page."
                    : "There’s no picture of this page.")}
              </p>
            )}
          </div>
          <p className="text-sm text-muted empty:hidden">
            {report.hasScreenshot && "A picture, so nothing in it can run on your device."}
            {live && "The picture appears here when the page has loaded."}
            {!report.hasScreenshot && page?.opened && "Pictures are deleted after 30 days."}
          </p>
        </div>
      </section>

      {!live && status === "complete" && (
        <>
          <section className="panel-shell lg:col-span-7" aria-labelledby="why-h">
            <div className="panel-core">
              <h2 id="why-h" className="mb-2 font-display text-[15px] font-medium text-muted">
                Why this score
              </h2>
              {report.signals.length ? (
                <>
                  <ul className="divide-y divide-hair">
                    {report.signals.map((s) => (
                      <li key={s.id} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-4 py-3.5">
                        <span className="text-right font-display text-lg font-light tabular-nums">
                          +{s.points}
                          <span className="sr-only"> points</span>
                        </span>
                        <span className="self-center [overflow-wrap:anywhere]">{s.summary}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="border-t border-hair pt-4 text-sm text-muted">
                    Related findings share a limit and the score stops at 100, so the points can add
                    up to more.
                  </p>
                </>
              ) : (
                <p className="py-3 text-muted">No warning signs in the checks that ran.</p>
              )}
            </div>
          </section>

          <section className="panel-shell lg:col-span-5 lg:self-start" aria-labelledby="route-h">
            <div className="panel-core grid content-start gap-4">
              <h2 id="route-h" className="font-display text-[15px] font-medium text-muted">
                Where it leads
              </h2>
              {route ? (
                <ol className="grid">
                  {route.steps.map((step, i) => {
                    const last = i === route.steps.length - 1;
                    return (
                      <li key={i} className="relative grid gap-0.5 pb-5 pl-6 last:pb-0">
                        {!last && (
                          <span
                            className="absolute top-3 bottom-[-0.35rem] left-[4px] w-px bg-hair"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className={`absolute top-[0.4rem] left-0 size-[9px] rounded-full border border-muted ${last ? "bg-fg" : "bg-core"}`}
                          aria-hidden="true"
                        />
                        {last && (
                          <span className="text-sm text-muted">
                            {i ? "Ends here" : "No redirects"}
                          </span>
                        )}
                        <Address url={step} />
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="text-muted">The link wasn’t opened, so its route is unknown.</p>
              )}
              {page && (
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 border-t border-hair pt-4 text-sm">
                  {page.title && <Fact name="Page title">{page.title}</Fact>}
                  {page.download && <Fact name="File">{page.download}</Fact>}
                  {page.status && <Fact name="Response">{page.status}</Fact>}
                  <Fact name="Sites it contacts">{page.hosts.length}</Fact>
                </dl>
              )}
            </div>
          </section>
        </>
      )}

      {report.sources.length > 0 && <Checks sources={report.sources} />}
    </div>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{name}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}

function Gauge({ report, live }: { report: Report; live: boolean }) {
  const { risk, level } = report;
  const scored = level !== null && risk !== null;
  return (
    <div className="relative grid size-36 place-items-center">
      <svg
        viewBox="0 0 120 120"
        className={`absolute inset-0 -rotate-90 ${live ? "animate-spin [animation-duration:2.4s]" : ""}`}
        aria-hidden="true"
      >
        <circle cx="60" cy="60" r="54" fill="none" stroke="var(--hair)" strokeWidth="6" />
        {(live || (scored && risk > 0)) && (
          <circle
            cx="60"
            cy="60"
            r="54"
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            pathLength="100"
            stroke={live ? "var(--muted)" : "var(--glow)"}
            strokeDasharray={live ? "18 100" : `${risk} 100`}
            className={live ? undefined : "gauge-fill"}
          />
        )}
      </svg>
      <p className="grid justify-items-center">
        <span className="font-display text-5xl font-light tabular-nums">{scored ? risk : "–"}</span>
        <span className="text-sm text-muted">
          {live ? "scanning" : scored ? "risk of 100" : "no score"}
        </span>
      </p>
    </div>
  );
}

function Confidence({ value, answered }: { value: number; answered: number }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span id="confidence-l">
          Confidence <span className="tabular-nums">{value}%</span>
        </span>
        <span className="text-muted">
          {answered} of {Object.keys(SOURCE_LABELS).length} checks answered
        </span>
      </div>
      <div
        role="meter"
        aria-labelledby="confidence-l"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        className="h-1 overflow-hidden rounded-full bg-hair"
      >
        <div className="h-full rounded-full bg-fg" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

const STATUS: Record<SourceStatus, { mark: string; label: string }> = {
  ok: { mark: "✓", label: "Checked" },
  running: { mark: "…", label: "Checking now" },
  queued: { mark: "…", label: "Waiting" },
  unavailable: { mark: "–", label: "Not checked" },
  error: { mark: "!", label: "Didn’t answer" },
};

function Checks({ sources }: { sources: Report["sources"] }) {
  // The checks that did something come first; the ones that couldn't are still listed.
  const ran = sources.filter((s) => s.status !== "unavailable");
  const missing = sources.filter((s) => s.status === "unavailable");
  return (
    <section className="panel-shell lg:col-span-12" aria-labelledby="checks-h">
      <div className="panel-core">
        <h2 id="checks-h" className="mb-4 font-display text-[15px] font-medium text-muted">
          What was checked
        </h2>
        <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {[...ran, ...missing].map((s) => {
            const { mark, label } = STATUS[s.status];
            const quiet = s.status === "unavailable";
            return (
              <li key={s.source} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3">
                <span
                  aria-hidden="true"
                  className={`grid size-7 place-items-center rounded-full border border-hair text-sm ${quiet ? "text-muted" : "bg-shell"}`}
                >
                  {mark}
                </span>
                <span className="min-w-0">
                  <span className={`block ${quiet ? "text-muted" : "font-semibold"}`}>
                    {SOURCE_LABELS[s.source]}
                  </span>
                  <span className="block text-sm text-muted">{s.reason ?? label}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
