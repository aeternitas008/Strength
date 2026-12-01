// Local-only preview. Never bundled into the Worker. Synthetic identity and in-memory DB.
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import worker from "../dist/server/index.js";
const db = new DatabaseSync(":memory:");
db.exec(
  fs.readFileSync(
    new URL("../drizzle/0000_journal.sql", import.meta.url),
    "utf8",
  ),
);
const env = {
  DB: {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              return db.prepare(sql).get(...args);
            },
            async run() {
              return { meta: db.prepare(sql).run(...args) };
            },
          };
        },
      };
    },
  },
};
const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = new Headers(req.headers);
    headers.set("oai-authenticated-user-id", "local-preview");
    headers.set("oai-authenticated-user-email", "preview@example.test");
    const r = new Request("http://localhost:4173" + req.url, {
      method: req.method,
      headers,
      ...(!["GET", "HEAD"].includes(req.method)
        ? { body: Buffer.concat(chunks) }
        : {}),
    });
    const out = await worker.fetch(r, env);
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(Buffer.from(await out.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end("Preview error");
  }
});
server.listen(4173, "127.0.0.1", () =>
  console.log("Local: http://localhost:4173 (synthetic preview data only)"),
);
