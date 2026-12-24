import type { Metadata } from "next";
import Link from "next/link";
import { assess, scanPage, scanUrl, type PageReport, type SourceResult } from "@trustguard/core";
import { PlainHeader } from "@/components/brand";
import { LiveReport } from "@/components/live-report";
import type { Report } from "@/lib/investigations";

export const metadata: Metadata = { title: "Example report · TrustGuard" };

const target = "https://short.example/x7";
const page: PageReport = {
  opened: true,
  final: "https://parcel-help.example/login",
  steps: [target, "https://parcel-help.example/login"],
  status: 200,
  title: "Your parcel is on hold",
  hosts: ["short.example", "parcel-help.example"],
  blockedHosts: [],
  hasPassword: true,
  certError: false,
  download: null,
  screenshot: null,
};
// Made-up page, real rules: the example is scored by the same code as every other report.
const signals = [...scanUrl(target), ...scanPage(target, page)];
const sources = (["local", "redirects", "page"] as const).map((source): SourceResult => ({
  source,
  status: "ok",
}));
const report: Report = {
  id: "example",
  target,
  status: "complete",
  ...assess(signals, sources),
  createdAt: "",
  sources: sources.map((s) => ({ ...s, reason: null })),
  signals: signals.sort((a, b) => b.points - a.points),
  page,
  route: page,
  hasScreenshot: false,
};

// Public, so people can see what they get before signing in.
export default function Example() {
  return (
    <>
      <PlainHeader>
        <Link href="/" className="btn btn-solid">
          Check a link
        </Link>
      </PlainHeader>
      <main>
        <LiveReport initial={report} canScan={false} example={<FakePage />} />
      </main>
    </>
  );
}

const FakePage = () => (
  <svg
    viewBox="0 0 640 400"
    role="img"
    aria-label="Drawing of a fake parcel sign-in page"
    className="h-full w-full"
  >
    <path fill="#e9eef1" d="M0 0h640v400H0z" />
    <path fill="#5b3fa0" d="M0 0h640v52H0z" />
    <path fill="#fff" d="m32 17 9-5 9 5v18H32zM190 84h260v276H190z" />
    <path stroke="#5b3fa0" strokeWidth="2" d="M32 19h18M41 19v7" />
    <g fill="#22252e" fontSize="12">
      <text x="216" y="126" fontSize="19" fontWeight="700">
        Your parcel is on hold
      </text>
      <text x="216" y="150" fontSize="12.5" fill="#5d6272">
        Sign in to arrange delivery.
      </text>
      <text x="216" y="184">
        Email
      </text>
      <text x="216" y="246">
        Password
      </text>
    </g>
    <path fill="#fff" stroke="#b9bfcc" d="M216.5 191.5h207v33h-207zM216.5 253.5h207v33h-207z" />
    <path fill="#5b3fa0" d="M216 304h208v36H216z" />
    <text x="320" y="327" fontSize="13" fontWeight="700" fill="#fff" textAnchor="middle">
      Continue
    </text>
  </svg>
);
