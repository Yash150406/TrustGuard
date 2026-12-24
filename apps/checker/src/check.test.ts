import dgram from "node:dgram";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createProxy } from "proxy";
import { checkLink } from "./check.ts";

const listen = (server: http.Server, host = "127.0.0.1") =>
  new Promise<string>((ok) =>
    server.listen(0, host, () => ok(`http://${host}:${(server.address() as AddressInfo).port}`)),
  );

// The public site is 127.0.0.1; 127.0.0.2 and a UDP port stand in for the private network.
const secretHits: string[] = [];
let udpHits = 0;
const secret = http.createServer((req, res) => {
  secretHits.push(req.url!);
  res.end("secret");
});
const udp = dgram.createSocket("udp4").on("message", () => udpHits++);
const strict = createProxy();
const local = createProxy((ip) => ip === "127.0.0.1");
let secretUrl: string, base: string, strictUrl: string, localUrl: string;

const html = (body: string) => (res: http.ServerResponse) =>
  res.writeHead(200, { "content-type": "text/html" }).end(body);
const pages: Record<string, (res: http.ServerResponse) => void> = {
  "/start": (res) => res.writeHead(302, { location: "/js" }).end(),
  "/js": html(`<script>location = "/login"</script>`),
  "/login": (res) =>
    html(`<title>Login</title><input type=password>
      <img src="${secretUrl}/img"><iframe src="${secretUrl}/frame"></iframe>
      <script>
        fetch('${secretUrl}/fetch', { mode: 'no-cors' }).catch(() => {});
        new WebSocket('${secretUrl.replace("http", "ws")}/ws');
        const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp.address().port}' }] });
        pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o));
      </script>`)(res),
  "/hop": (res) => res.writeHead(302, { location: `${secretUrl}/redirect` }).end(),
  "/file": (res) =>
    res
      .writeHead(200, {
        "content-type": "application/octet-stream",
        "content-disposition": 'attachment; filename="bad.exe"',
      })
      .end("MZ"),
};
const site = http.createServer((req, res) =>
  (pages[req.url!] ?? ((r: http.ServerResponse) => r.writeHead(404).end("gone")))(res),
);

beforeAll(async () => {
  secretUrl = await listen(secret, "127.0.0.2");
  await new Promise<void>((ok) => udp.bind(0, "127.0.0.1", ok));
  [base, strictUrl, localUrl] = await Promise.all([listen(site), listen(strict), listen(local)]);
});
afterAll(() => {
  for (const s of [site, secret, strict, local, udp]) s.close();
});

const open = (path: string) =>
  checkLink(base + path, {
    proxyUrl: localUrl,
    sandbox: !process.env.CI && process.getuid?.() !== 0,
  });

test.each([
  "http://localhost",
  "http://2130706433",
  "http://0x7f.1",
  "http://[::ffff:127.0.0.1]",
  "http://169.254.169.254",
])("private addresses are refused in every notation: %s", async (url) => {
  await expect(checkLink(url, { proxyUrl: strictUrl })).rejects.toThrow(/private network/);
});

test("only web links are opened", async () => {
  await expect(checkLink("file:///etc/passwd", { proxyUrl: strictUrl })).rejects.toThrow(/http/);
});

test("follows redirects, takes a screenshot, and never reaches the private network", async () => {
  const login = await open("/start");
  expect(login).toMatchObject({
    opened: true,
    title: "Login",
    hasPassword: true,
    blockedHosts: ["127.0.0.2"],
  });
  expect(login.steps).toEqual(["/start", "/js", "/login"].map((p) => base + p));
  expect(login.screenshot).toMatch(/^\/9j\//); // JPEG

  const hop = await open("/hop");
  expect(hop).toMatchObject({ opened: false, screenshot: null, blockedHosts: ["127.0.0.2"] });

  expect(secretHits).toEqual([]);
  expect(udpHits).toBe(0);
});

test("downloads are noticed, not saved; missing pages keep their status", async () => {
  expect((await open("/file")).download).toBe("bad.exe");
  expect((await open("/nothing")).status).toBe(404);
});
