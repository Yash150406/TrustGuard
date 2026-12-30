"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { assess, scanUrl, type RiskLevel } from "@trustguard/core";
import { ScanAgain } from "@/app/(app)/scan-form";
import type { Report } from "@/lib/investigations";
import { LEVEL_LABELS, LEVEL_TEXT, SOURCE_LABELS } from "@/lib/labels";
import { Address } from "./address";

const ADVICE = {
  SAFE: "Nothing it checked points to a scam. That isn’t proof, so if you weren’t expecting this link, leave it.",
  // Low risk, but with warnings listed below the score.
  SAFE_WITH_SIGNS:
    "A few things are worth a look, but nothing strongly points to a scam. If you weren’t expecting this link, leave it.",
  SUSPICIOUS:
    "Something about this link doesn’t add up. Don’t enter a password or open a file from it.",
  HIGH_RISK: "This link has the marks of a scam. Don’t open it.",
};

// Use the same local rules as the worker. This reads the URL text only, never the site.
function AddressCheck({ target }: { target: string }) {
  const findings = scanUrl(target);
  const { level } = assess(findings, [{ source: "local", status: "ok" }]);
  return (
    <section className="mt-6 border-t border-hair pt-5" aria-labelledby="address-check">
      <h2 id="address-check" className="text-lg">URL check</h2>
      {findings.length > 0 ? (
        <>
          <p className="mt-2 font-bold text-warn">
            {level === "SUSPICIOUS" ? "Suspicious address" : "Warning signs in this address"}
          </p>
          <ul className="mt-3 grid gap-3">
            {findings.map((finding) => (
              <li key={finding.id} className="grid grid-cols-[22px_minmax(0,1fr)] gap-3.5">
                <Mark className="bg-high text-bg">!</Mark>
                <span className="[overflow-wrap:anywhere]">{finding.summary}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2">No warning signs found in the address itself.</p>
      )}
      <p className="mt-3 text-sm text-muted">
        This check only reads the URL. It cannot confirm the page is safe or tell where a redirect leads.
      </p>
    </section>
  );
}

function verdict(r: Report, seconds: number): { title: string; text: string } {
  if (r.status === "queued") {
    return seconds > 20
      ? {
          title: "Full scan delayed",
          text: "The address check is ready. The page checker hasn’t started yet. This report updates automatically.",
        }
      : { title: "Full scan queued", text: "The address check is ready. We’ll update this report when the page check finishes." };
  }
  if (r.status === "running") {
    return seconds > 120
      ? {
          title: "The check is taking longer than expected",
          text: "The worker may be retrying or unavailable. No verdict is available yet.",
        }
      : { title: "Opening the link", text: "Most checks finish within 30 seconds." };
  }
  if (r.status === "failed")
    return {
      title: "The check didn’t finish",
      text: "The full scan failed. You can still review the address below or try again.",
    };
  if (!r.level) {
    return {
      title: "Not enough evidence",
      text: "The page couldn’t be checked, so there’s no verdict. Treat the link as unknown, not as safe.",
    };
  }
  const advice = r.level === "SAFE" && r.signals.length > 0 ? "SAFE_WITH_SIGNS" : r.level;
  return { title: LEVEL_LABELS[r.level], text: ADVICE[advice] };
}

// `example` replaces the screenshot on the example page, which has no scan behind it.
export function LiveReport({
  initial,
  canScan,
  example,
}: {
  initial: Report;
  canScan: boolean;
  example?: React.ReactNode;
}) {
  const [report, setReport] = useState(initial);
  const [seconds, setSeconds] = useState(0);
  const { id, status } = report;
  const live = status === "queued" || status === "running";

  useEffect(() => {
    if (!live) return;
    let stopped = false;
    const elapsed = () =>
      Math.max(0, Math.floor((Date.now() - Date.parse(initial.createdAt)) / 1000));
    const poll = async () => {
      try {
        const res = await fetch(`/api/investigations/${id}`);
        if (res.ok && !stopped) setReport(await res.json());
      } catch {
        // A dropped connection: the next round tries again.
      }
      if (!stopped) timer = setTimeout(poll, elapsed() > 120 ? 10_000 : 1000);
    };
    let timer = setTimeout(poll, 1000);
    const clock = setInterval(() => setSeconds(elapsed()), 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [id, live, initial.createdAt]);

  const { title, text } = verdict(report, seconds);
  const { page, route, level, risk, sources } = report;
  const final = route?.final ?? report.target;
  const ran = sources.filter((s) => s.status !== "unavailable");
  const missing = sources.filter((s) => s.status === "unavailable");
  const points = report.signals.reduce((sum, s) => sum + s.points, 0);
  const answered = sources.filter((s) => s.status === "ok").length;
  const pageReason = sources.find((s) => s.source === "page")?.reason;
  const column = "px-5 md:pr-[var(--gutter)] md:pl-[clamp(24px,3.5vw,48px)]";

  // Verdict, picture, details: the reading order, and the order on phones.
  return (
    <div className="grid grid-cols-1 md:min-h-[calc(100dvh-82px)] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:grid-rows-[auto_1fr]">
      <section className={`${column} pt-7 pb-8 md:col-start-2 md:pt-[clamp(28px,3.5vw,48px)]`}>
        <div role="status">
          <h1 className={`heading ${level ? LEVEL_TEXT[level] : ""}`}>{title}</h1>
          <p className="mt-3 text-muted">{text}</p>
        </div>
        {(live || status === "failed") && <AddressCheck target={report.target} />}
        {level && risk !== null && <Score risk={risk} level={level} />}
        {report.confidence !== null && (
          <p className="mt-4">
            <strong>{report.confidence}% confidence.</strong>{" "}
            <span className="text-muted">
              {answered} of the {Object.keys(SOURCE_LABELS).length} planned checks answered.
            </span>
          </p>
        )}
        {report.signals.length > 0 && (
          <>
            <ul className="mt-6 border-b border-hair">
              {report.signals.map((s) => (
                <li
                  key={s.id}
                  className="grid grid-cols-[22px_minmax(0,1fr)_auto] gap-3.5 border-t border-hair py-3.5"
                >
                  <Mark className="bg-high text-bg">!</Mark>
                  <span className="[overflow-wrap:anywhere]">{s.summary}</span>
                  <span className="text-muted tabular-nums">
                    +{s.points}
                    <span className="sr-only"> points</span>
                  </span>
                </li>
              ))}
            </ul>
            {risk !== null && points > risk && (
              <p className="mt-3 text-sm text-muted">
                These add up to more than {risk}, because related signs share a limit and the score
                stops at 100.
              </p>
            )}
          </>
        )}
      </section>

      <div className="bg-steel px-5 py-[clamp(20px,3.5vw,48px)] text-on-steel-muted md:col-start-1 md:row-span-2 md:row-start-1 md:pr-[clamp(24px,3.5vw,48px)] md:pl-[var(--gutter)]">
        <figure className="mx-auto max-w-[860px] md:sticky md:top-8 md:max-w-none">
          <div className="bg-bg text-fg shadow-[0_28px_60px_-24px_#000a]">
            <p className="min-h-12 border-b border-hair px-4 py-3">
              <span className="sr-only">{live ? "Address: " : "Final address: "}</span>
              <Address url={final} />
            </p>
            <div className="relative grid aspect-[16/10] place-items-center overflow-hidden">
              {example ??
                (report.hasScreenshot ? (
                  <Image
                    unoptimized
                    src={`/api/investigations/${id}/screenshot`}
                    width={1280}
                    height={800}
                    alt={`Screenshot of the page at ${new URL(final).host}`}
                    className="h-full w-full object-cover object-top"
                  />
                ) : live && seconds > 120 ? (
                  <p className="max-w-[34ch] p-5 text-center text-muted">
                    Page preview delayed. You can return to this report later.
                  </p>
                ) : live ? (
                  <>
                    <p className="text-[clamp(2.5rem,7vw,4.5rem)] leading-none font-bold tabular-nums [font-stretch:112%]">
                      {seconds >= 3600
                        ? `${Math.floor(seconds / 3600)}h`
                        : seconds >= 60
                          ? `${Math.floor(seconds / 60)}m`
                          : `${seconds}s`}
                    </p>
                    <span className="beam" aria-hidden="true" />
                  </>
                ) : (
                  <p className="max-w-[34ch] p-5 text-center text-muted">
                    {pageReason ??
                      (page?.download
                        ? "No picture, because the link offers a file instead of a page."
                        : page?.opened
                          ? "Pictures are deleted after 30 days."
                          : "No picture, because the page was not shown.")}
                  </p>
                ))}
            </div>
          </div>
          <figcaption className="mt-3.5 text-sm">
            {example
              ? "Example only. This page is made up."
              : report.hasScreenshot
                ? "This is a picture of the page, so nothing in it can be clicked."
                : live && "The full scan runs in an isolated browser on the server."}
          </figcaption>
        </figure>
      </div>

      <div className={`${column} grid content-start gap-8 pt-8 pb-12 md:col-start-2 md:pt-0`}>
        {route ? (
          <Section title="Path it took">
            {route.steps.length > 1 ? (
              <Path steps={route.steps} />
            ) : (
              <p>Straight there, with no redirects.</p>
            )}
          </Section>
        ) : (
          <Section title="Link you gave">
            <Address url={report.target} />
          </Section>
        )}
        {page && (page.title || page.download || page.status) && (
          <Section title="About the page">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 [overflow-wrap:anywhere] [&_dt]:text-muted">
              {page.title && (
                <>
                  <dt>Title</dt>
                  <dd>{page.title}</dd>
                </>
              )}
              {page.download && (
                <>
                  <dt>File offered</dt>
                  <dd>{page.download}</dd>
                </>
              )}
              {page.status && (
                <>
                  <dt>Response</dt>
                  <dd>{page.status}</dd>
                </>
              )}
            </dl>
          </Section>
        )}
        {sources.length > 0 && (
          <Section title={live ? "What it’s checking" : "What was checked"}>
            <ul className="grid gap-2.5">
              {ran.map((s) => (
                <li key={s.source} className="grid grid-cols-[22px_minmax(0,1fr)] gap-3.5">
                  <Mark
                    className={s.status === "ok" ? "bg-button text-on-button" : "bg-hair text-fg"}
                  >
                    {{ ok: "✓", error: "?" }[s.status as string] ?? "…"}
                  </Mark>
                  <span>
                    {SOURCE_LABELS[s.source]}
                    {s.status !== "ok" && (
                      <span className="text-muted">: {s.reason ?? "checking now"}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <div>
          {missing.length > 0 && (
            <More title={`Not checked (${missing.length})`}>
              {missing.map((s) => (
                <li key={s.source}>
                  {SOURCE_LABELS[s.source]}: <span className="text-muted">{s.reason}</span>
                </li>
              ))}
            </More>
          )}
          {page && page.hosts.length > 0 && (
            <More title={`Sites it contacted (${page.hosts.length})`}>
              {page.hosts.map((host) => (
                <li key={host} className="address text-[0.875rem]">
                  {host}
                </li>
              ))}
            </More>
          )}
        </div>
        {!live && canScan && <ScanAgain target={report.target} />}
      </div>
    </div>
  );
}

const Mark = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <span
    aria-hidden="true"
    className={`mt-[0.1em] h-[22px] text-center text-base leading-[22px] font-extrabold ${className}`}
  >
    {children}
  </span>
);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section>
    <h2 className="mb-3 text-lg">{title}</h2>
    {children}
  </section>
);

const More = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <details>
    <summary className="min-h-11 py-2.5 font-bold">{title}</summary>
    <ul className="grid gap-1.5 pb-3">{children}</ul>
  </details>
);

// 0 to 100 with the two limits marked, so the number has something to be read against.
function Score({ risk, level }: { risk: number; level: RiskLevel }) {
  const at = (n: number) => ({ left: `${n}%` });
  return (
    <div className="mt-6">
      <p className="flex items-baseline gap-2.5">
        <span
          className={`text-6xl leading-none font-bold tabular-nums [font-stretch:112%] ${LEVEL_TEXT[level]}`}
        >
          {risk}
        </span>
        <span className="text-muted">risk out of 100</span>
      </p>
      <div aria-hidden="true" className="mt-4 text-sm text-muted">
        <div className={`relative h-3 bg-hair ${LEVEL_TEXT[level] || "text-fg"}`}>
          <div className="h-full bg-current" style={{ width: `${risk}%` }} />
          {[40, 70].map((n) => (
            <span key={n} className="absolute -inset-y-1 w-0.5 bg-fg" style={at(n)} />
          ))}
        </div>
        <div className="relative mt-1.5 h-6">
          <span className="absolute">Low</span>
          <span className="absolute" style={at(40)}>
            Suspicious
          </span>
          <span className="absolute" style={at(70)}>
            High
          </span>
        </div>
      </div>
    </div>
  );
}

function Path({ steps }: { steps: string[] }) {
  return (
    <ol>
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <li key={i} className={`relative pl-7 ${last ? "" : "pb-4"}`}>
            {!last && (
              <span
                aria-hidden="true"
                className="absolute top-3 -bottom-2 left-[5.5px] w-0.5 bg-fg"
              />
            )}
            <span
              aria-hidden="true"
              className={`absolute top-[5px] left-0 z-1 size-[13px] rounded-full border-3 border-fg ${last ? "bg-fg" : "bg-bg"}`}
            />
            <Address url={step} />
          </li>
        );
      })}
    </ol>
  );
}
