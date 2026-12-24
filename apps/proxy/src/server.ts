import { createProxy } from "./proxy.ts";

createProxy().listen(Number(process.env.PORT) || 3002, process.env.HOST || "127.0.0.1", () =>
  console.log("proxy ready"),
);
