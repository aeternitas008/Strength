import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import worker from "../dist/server/index.js";
const C = globalThis.StrideCore;
function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(fs.readFileSync("drizzle/0000_journal.sql", "utf8"));
  return {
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
    close: () => db.close(),
  };
}
function req(method = "GET", body, user = "a", origin = "https://stride.test") {
  return new Request("https://stride.test/api/journal", {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      "oai-authenticated-user-id": user,
      "X-Stride-User": user,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
test("anonymous and mismatched account API access rejected", async () => {
  assert.equal(
    (await worker.fetch(new Request("https://stride.test/api/journal"), {}))
      .status,
    401,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request("https://stride.test/api/journal", {
          headers: { "oai-authenticated-user-id": "a", "X-Stride-User": "b" },
        }),
        {},
      )
    ).status,
    401,
  );
});
test("real SQLite isolates users, validates writes and rejects stale revisions", async () => {
  const env = database();
  let r = await worker.fetch(
    req("PUT", { revision: 0, state: C.defaults() }),
    env,
  );
  assert.equal(r.status, 200);
  assert.equal((await r.json()).revision, 1);
  r = await worker.fetch(req(), env);
  assert.equal((await r.json()).state.version, 3);
  r = await worker.fetch(req("GET", null, "b"), env);
  assert.equal((await r.json()).state, null);
  assert.equal(
    (await worker.fetch(req("PUT", { revision: 0, state: C.defaults() }), env))
      .status,
    409,
  );
  assert.equal(
    (
      await worker.fetch(
        req("PUT", {
          revision: 1,
          state: { ...C.defaults(), sessions: "bad" },
        }),
        env,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await worker.fetch(
        req(
          "PUT",
          { revision: 1, state: C.defaults() },
          "a",
          "https://evil.test",
        ),
        env,
      )
    ).status,
    403,
  );
  env.close();
});
test("deletion leaves monotonic revision and stale devices cannot recreate journal", async () => {
  const env = database();
  await worker.fetch(
    req("PUT", {
      revision: 0,
      state: {
        ...C.defaults(),
        logs: [{ date: "2026-11-18", energy: 3, sleep: 7, mood: "Good" }],
      },
    }),
    env,
  );
  const r = await worker.fetch(req("DELETE", { revision: 1 }), env);
  assert.equal((await r.json()).revision, 2);
  assert.equal(
    (await (await worker.fetch(req(), env)).json()).state.logs.length,
    0,
  );
  assert.equal(
    (await worker.fetch(req("PUT", { revision: 1, state: C.defaults() }), env))
      .status,
    409,
  );
  env.close();
});
test("API rejects byte-overflow body before persistence", async () => {
  const env = database();
  const big = new Request("https://stride.test/api/journal", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://stride.test",
      "oai-authenticated-user-id": "a",
      "X-Stride-User": "a",
    },
    body: "x".repeat(C.MAX_BYTES + 10001),
  });
  assert.equal((await worker.fetch(big, env)).status, 413);
  env.close();
});
test("artifact has one core script and protective headers", async () => {
  const r = await worker.fetch(new Request("https://stride.test/"), {});
  assert.ok(
    r.headers.get("Content-Security-Policy").includes("script-src 'self'"),
  );
  assert.equal([...(await r.text()).matchAll(/src="core.js"/g)].length, 1);
});
