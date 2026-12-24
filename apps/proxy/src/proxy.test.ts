import { expect, test } from "vitest";
import { isPublic } from "./proxy.ts";

test.each([
  "127.0.0.1",
  "10.1.2.3",
  "172.31.0.1",
  "192.168.1.1",
  "169.254.169.254",
  "168.63.129.16",
  "100.64.0.1",
  "0.0.0.0",
  "255.255.255.255",
  "::1",
  "::",
  "::ffff:127.0.0.1",
  "64:ff9b::7f00:1",
  "fe80::1",
  "fd00::1",
  "2002:7f00:1::",
])("refuses %s", (ip) => expect(isPublic(ip)).toBe(false));

test.each(["8.8.8.8", "172.32.0.1", "2606:4700::1111"])("allows %s", (ip) =>
  expect(isPublic(ip)).toBe(true),
);
