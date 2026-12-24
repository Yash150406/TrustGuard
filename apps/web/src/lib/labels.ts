import type { RiskLevel, SourceId } from "@trustguard/core";

// "Low risk", not "Safe": a scan can find warning signs, but it can't prove there are none.
export const LEVEL_LABELS: Record<RiskLevel, string> = {
  SAFE: "Low risk",
  SUSPICIOUS: "Suspicious",
  HIGH_RISK: "High risk",
};
// Colour marks what was flagged. Low risk stays plain, because nothing here proves a link safe.
export const LEVEL_TEXT: Record<RiskLevel, string> = {
  SAFE: "",
  SUSPICIOUS: "text-warn",
  HIGH_RISK: "text-high",
};
export const SOURCE_LABELS: Record<SourceId, string> = {
  local: "The link itself",
  page: "The page, opened in a sandbox",
  redirects: "Where it leads",
  virustotal: "VirusTotal",
  safebrowsing: "Google Safe Browsing",
  urlhaus: "URLhaus",
  rdap: "Domain age and owner",
  dns: "DNS records",
  tls: "Security certificate",
  crtsh: "Certificate history",
  phishing: "Phishing language",
  visual: "Brand lookalikes",
};

const relative = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
export function timeAgo(then: Date, now: Date): string {
  const minutes = Math.round((then.getTime() - now.getTime()) / 60_000);
  if (minutes > -1) return "just now";
  if (minutes > -60) return relative.format(minutes, "minute");
  if (minutes > -1440) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}
