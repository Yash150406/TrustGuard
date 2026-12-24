import { chromium, type Browser } from "playwright";
import type { PageReport } from "@trustguard/core";

const PROXY_URL = process.env.PROXY_URL || "http://127.0.0.1:3002";
const DEADLINE_MS = 30_000;
// A page can request thousands of things; nobody reads past the first hundred.
const MAX_LISTED = 100;

// The message is shown to the user as the reason the page wasn't checked.
export class CheckError extends Error {}

const isWeb = (url: URL) => url.protocol === "http:" || url.protocol === "https:";

// 204: public, 403: private network, 404: does not resolve
const askProxy = async (proxyUrl: string, host: string) =>
  (
    await fetch(`${proxyUrl}/?host=${encodeURIComponent(host)}`, {
      signal: AbortSignal.timeout(10_000),
    })
  ).status;

// The options exist only so tests can use a local proxy and run as root.
export async function checkLink(
  href: string,
  { proxyUrl = PROXY_URL, sandbox = true } = {},
): Promise<PageReport> {
  const start = new URL(href);
  if (!isWeb(start)) throw new CheckError("Only http and https links can be opened.");
  const answer = await askProxy(proxyUrl, start.hostname);
  if (answer === 403) {
    throw new CheckError("The link points to a private network address, so it was not opened.");
  }
  if (answer !== 204)
    throw new CheckError("That site could not be found. Check the link for typos.");

  const failedHosts = new Set<string>();
  const hosts = new Set<string>();
  const steps: string[] = [];
  let download: string | null = null;
  let browser: Browser | undefined;
  let timer: NodeJS.Timeout | undefined;
  let timedOut = false;
  const note = (set: Set<string>, url: URL) =>
    isWeb(url) && set.size < MAX_LISTED && set.add(url.hostname);
  try {
    // A new browser per check: nothing survives from one link to the next.
    browser = await chromium.launch({
      chromiumSandbox: sandbox,
      proxy: { server: proxyUrl, bypass: "<-loopback>" },
      // WebRTC uses UDP, which would go around the proxy.
      args: [
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp",
      ],
    });
    timer = setTimeout(() => {
      timedOut = true;
      browser?.close().catch(() => {});
    }, DEADLINE_MS);
    const page = await browser.newPage({
      acceptDownloads: false,
      serviceWorkers: "block",
      viewport: { width: 1280, height: 800 },
    });
    page.on("download", (d) => (download = d.suggestedFilename()));
    page.on("requestfailed", (r) => note(failedHosts, new URL(r.url())));
    page.on("request", (r) => {
      const url = new URL(r.url());
      note(hosts, url);
      if (isWeb(url) && r.isNavigationRequest() && r.frame() === page.mainFrame()) {
        // The last step is where it ends up, so a full list drops the middle, not the end.
        if (steps.length >= 20) steps.pop();
        steps.push(url.href);
      }
    });

    let status: number | null = null;
    let error: string | null = null;
    try {
      const response = await page.goto(start.href, {
        waitUntil: "domcontentloaded",
        timeout: 20_000,
      });
      status = response?.status() ?? null;
      // Gives script redirects and late content a moment; busy pages never go idle.
      await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      // The browser can report the aborted page before the download itself.
      if (!download && /Download is starting|ERR_ABORTED/.test(error)) {
        await page.waitForEvent("download", { timeout: 2_000 }).catch(() => {});
      }
    }
    const opened = error === null;
    const passwordFields = opened
      ? await Promise.all(
          page.frames().map((f) =>
            f
              .locator("input[type=password]")
              .count()
              .catch(() => 0),
          ),
        )
      : [];
    const blockedHosts: string[] = [];
    for (const host of failedHosts) {
      if ((await askProxy(proxyUrl, host)) === 403) blockedHosts.push(host);
    }
    return {
      opened,
      final: steps.at(-1) ?? start.href,
      steps,
      status,
      title: opened ? (await page.title()).slice(0, 300) : null,
      hosts: [...hosts],
      blockedHosts,
      hasPassword: passwordFields.some(Boolean),
      certError: /ERR_CERT|ERR_SSL/.test(error ?? ""),
      download,
      screenshot: opened
        ? (await page.screenshot({ type: "jpeg", quality: 70 })).toString("base64")
        : null,
    };
  } catch (e) {
    throw timedOut
      ? new CheckError("The page took longer than 30 seconds, so the check was stopped.")
      : e;
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => {});
  }
}
