// Every request the browser makes goes through this proxy, which refuses private networks.
// It connects to the exact address it checked, so DNS rebinding can't swap it afterwards.
import http from "node:http";
import net from "node:net";
import { lookup } from "node:dns/promises";

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
  ["168.63.129.16", 32], // Azure's internal host service sits on a public address
] as const) {
  blocked.addSubnet(ip, bits, "ipv4");
}
// Teredo/special-use, documentation and 6to4 ranges, which can embed private IPv4 addresses.
for (const [ip, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const) {
  blocked.addSubnet(ip, bits, "ipv6");
}
const publicV6 = new net.BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export const isPublic = (ip: string) =>
  net.isIPv4(ip)
    ? !blocked.check(ip, "ipv4")
    : publicV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");

class PrivateAddressError extends Error {}

async function resolvePublic(host: string, allow: typeof isPublic) {
  const { address } = await lookup(host.replace(/^\[|\]$/g, ""), { order: "ipv4first" });
  if (!allow(address)) throw new PrivateAddressError(address);
  return address;
}

// `allow` exists only so tests can use a local page.
export function createProxy(allow = isPublic) {
  const server = http.createServer(async (req, res) => {
    const target = req.url ?? "/";
    // A direct request, not a proxied one: the checker asking whether a host may be opened.
    if (target.startsWith("/")) {
      const host = new URL(target, "http://proxy").searchParams.get("host") ?? "";
      const status = await resolvePublic(host, allow).then(
        () => 204,
        (e) => (e instanceof PrivateAddressError ? 403 : 404),
      );
      res.writeHead(status).end();
      return;
    }
    try {
      const url = new URL(target);
      if (url.protocol !== "http:") throw new Error("Unsupported protocol");
      const upstream = http.request({
        host: await resolvePublic(url.hostname, allow),
        port: url.port || 80,
        method: req.method,
        path: url.pathname + url.search,
        headers: req.headers,
      });
      upstream.on("response", (r) => {
        r.on("error", () => res.destroy());
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      upstream.on("error", () => res.destroy());
      res.on("close", () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      res.destroy();
    }
  });

  server.on("connect", async (req, client, head) => {
    client.on("error", () => {});
    try {
      const url = new URL(`http://${req.url}`);
      const upstream = net.connect(
        Number(url.port) || 80,
        await resolvePublic(url.hostname, allow),
      );
      upstream.on("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        upstream.write(head);
        upstream.pipe(client).pipe(upstream);
      });
      upstream.on("error", () => client.destroy());
      upstream.on("close", () => client.destroy());
      client.on("close", () => upstream.destroy());
    } catch {
      client.destroy();
    }
  });

  return server;
}
