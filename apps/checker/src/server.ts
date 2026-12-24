import http from "node:http";
import { CheckError, checkLink } from "./check.ts";

// Internal only: the worker posts { url } to /check and gets a PageReport back.
http
  .createServer(async (req, res) => {
    const json = (status: number, body: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.method !== "POST" || req.url !== "/check") return json(404, { error: "Not found" });
    try {
      const { url } = JSON.parse(Buffer.concat(await req.toArray()).toString());
      json(200, await checkLink(url));
    } catch (e) {
      if (e instanceof CheckError) return json(422, { error: e.message });
      console.error(e);
      json(500, { error: "The check failed." });
    }
  })
  .listen(Number(process.env.PORT) || 3001, process.env.HOST || "127.0.0.1", () =>
    console.log("checker ready"),
  );
