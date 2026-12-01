const C = globalThis.StrideCore;
async function readBody(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > C.MAX_BYTES + 10000)
    throw Object.assign(Error("large"), { status: 413 });
  const reader = request.body?.getReader();
  if (!reader) throw Object.assign(Error("body"), { status: 400 });
  let size = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > C.MAX_BYTES + 10000) {
      await reader.cancel();
      throw Object.assign(Error("large"), { status: 413 });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return new TextDecoder().decode(bytes);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": "application/json; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
      });
    if (url.pathname.startsWith("/api/")) {
      const user = request.headers.get("oai-authenticated-user-id");
      if (!user) return json({ error: "Sign in required" }, 401);
      if (url.pathname === "/api/me" && request.method === "GET")
        return json({
          userId: user,
          email: request.headers.get("oai-authenticated-user-email") || "",
        });
      if (!["/api/journal", "/api/journal/raw"].includes(url.pathname))
        return json({ error: "Not found" }, 404);
      if (request.headers.get("X-Stride-User") !== user)
        return json({ error: "Account changed" }, 401);
      if (!env.DB) return json({ error: "Storage unavailable" }, 503);
      if (url.pathname === "/api/journal/raw") {
        if (request.method !== "GET")
          return json({ error: "Method not allowed" }, 405);
        try {
          const row = await env.DB.prepare(
            "SELECT data, revision FROM journals WHERE user_id = ?",
          )
            .bind(user)
            .first();
          return new Response(row?.data || "null", {
            headers: {
              "Content-Type": "application/json",
              "Content-Disposition":
                'attachment; filename="stride-cloud-recovery.json"',
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            },
          });
        } catch {
          return json({ error: "Storage unavailable" }, 503);
        }
      }
      try {
        if (request.method === "GET") {
          const row = await env.DB.prepare(
            "SELECT data, revision FROM journals WHERE user_id = ?",
          )
            .bind(user)
            .first();
          let state = null;
          if (row) {
            try {
              state = C.validate(JSON.parse(row.data));
            } catch {
              return json(
                {
                  error:
                    "Stored journal needs recovery. Export your device copy.",
                },
                422,
              );
            }
          }
          return json({ state, revision: row?.revision || 0 });
        }
        if (!["PUT", "DELETE"].includes(request.method))
          return json({ error: "Method not allowed" }, 405);
        if (request.headers.get("Origin") !== url.origin)
          return json({ error: "Invalid origin" }, 403);
        if (
          !request.headers.get("Content-Type")?.startsWith("application/json")
        )
          return json({ error: "JSON required" }, 415);
        let body;
        try {
          body = JSON.parse(await readBody(request));
        } catch (e) {
          return json(
            { error: e.status === 413 ? "Journal too large" : "Invalid JSON" },
            e.status || 400,
          );
        }
        if (!Number.isSafeInteger(body?.revision) || body.revision < 0)
          return json({ error: "Invalid revision" }, 400);
        let state;
        try {
          state = C.validate(
            request.method === "DELETE" ? C.defaults() : body.state,
          );
        } catch (e) {
          return json({ error: e.message }, 400);
        }
        // DELETE writes an empty versioned journal; stale devices cannot recreate it silently.
        const data = JSON.stringify(state);
        let result;
        if (body.revision === 0)
          result = await env.DB.prepare(
            "INSERT INTO journals (user_id, data, revision) VALUES (?, ?, 1) ON CONFLICT(user_id) DO NOTHING",
          )
            .bind(user, data)
            .run();
        else
          result = await env.DB.prepare(
            "UPDATE journals SET data = ?, revision = revision + 1 WHERE user_id = ? AND revision = ?",
          )
            .bind(data, user, body.revision)
            .run();
        if (!result.meta.changes) return json({ error: "Conflict" }, 409);
        return json({ revision: body.revision + 1 });
      } catch {
        return json({ error: "Storage temporarily unavailable" }, 503);
      }
    }
    if (!["GET", "HEAD"].includes(request.method))
      return new Response("Method not allowed", { status: 405 });
    const a = assets[url.pathname];
    if (!a) return new Response("Not found", { status: 404 });
    return new Response(request.method === "HEAD" ? null : a.body, {
      headers: {
        "Content-Type": a.type,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Cache-Control": "no-cache",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
      },
    });
  },
};
