import { z } from "zod";

const MAX_URL = 2048;

// Shortens a URL without ever cutting into the host. A plain slice would let a link with a
// huge fake name before the @ look as if it pointed somewhere else.
export function clipUrl(href: string): string {
  const u = new URL(href);
  const name = u.username.length > 24 ? `${u.username.slice(0, 24)}…` : u.username;
  return `${u.protocol}//${name && `${name}@`}${u.host}${u.pathname}${u.search}`.slice(0, MAX_URL);
}

const webUrl = z.url({ protocol: /^https?$/ }).transform(clipUrl);
const clipped = (max: number) => z.string().transform((s) => s.slice(0, max));
// Long lists are cut, not refused: otherwise a page could dodge a check by making too many requests.
const firstOf = <T extends z.ZodType>(item: T, max: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v.slice(0, max) : v), z.array(item));

// What the checker saw when it opened a link. The checker runs untrusted pages, so the worker
// validates its reports with this before using them.
export const pageReportSchema = z.object({
  opened: z.boolean(),
  final: webUrl,
  steps: firstOf(webUrl, 20),
  status: z.int().nullable(),
  title: clipped(300).nullable(),
  hosts: firstOf(clipped(253), 100),
  blockedHosts: firstOf(clipped(253), 20),
  hasPassword: z.boolean(),
  certError: z.boolean(),
  download: clipped(255).nullable(),
  screenshot: z.base64().max(4_000_000).nullable(), // JPEG
});
export type PageReport = z.infer<typeof pageReportSchema>;
