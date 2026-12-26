/** Puts the report handler behind Express or node:http. Mount it before any body parser: it reads the request itself. */
import { Readable } from "node:stream";

export function toNodeHandler(handler) {
  return async function handle(req, res, next) {
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const request = new Request(new URL(req.originalUrl ?? req.url, `http://${req.headers.host ?? "localhost"}`), { method: req.method, headers, ...(hasBody ? { body: Readable.toWeb(req), duplex: "half" } : {}) });
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      if (!req.readableEnded) req.resume();
    } catch (error) {
      if (next) next(error);
      else { res.writeHead(500); res.end(); }
    }
  };
}
