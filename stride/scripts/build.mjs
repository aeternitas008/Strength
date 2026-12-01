import fs from "node:fs";
const read = (p) => fs.readFileSync(p, "utf8");
fs.mkdirSync("dist/server", { recursive: true });
const html = read("src/index.html");
const assets = {
  "/vault.js": { body: read("src/vault.js"), type: "text/javascript" },
  "/sw.js": { body: read("src/sw.js"), type: "text/javascript" },
  "/manifest.webmanifest": {
    body: read("src/manifest.webmanifest"),
    type: "application/manifest+json",
  },
  "/icon.svg": { body: read("src/icon.svg"), type: "image/svg+xml" },
  "/training.js": { body: read("src/training.js"), type: "text/javascript" },
  "/illustrations.js": {
    body: read("src/illustrations.js"),
    type: "text/javascript",
  },
  "/recipes.js": { body: read("src/recipes.js"), type: "text/javascript" },
  "/exercises.js": { body: read("src/exercises.js"), type: "text/javascript" },
  "/": { body: html, type: "text/html; charset=utf-8" },
  "/index.html": { body: html, type: "text/html; charset=utf-8" },
  "/style.css": { body: read("src/style.css"), type: "text/css" },
  "/core.js": { body: read("src/core.js"), type: "text/javascript" },
  "/store.js": { body: read("src/store.js"), type: "text/javascript" },
  "/sync.js": { body: read("src/sync.js"), type: "text/javascript" },
  "/app.js": { body: read("src/app.js"), type: "text/javascript" },
};
for (const [p, a] of Object.entries(assets))
  if (p !== "/") fs.writeFileSync("dist" + p, a.body);
fs.writeFileSync(
  "dist/server/index.js",
  read("src/exercises.js") +
    "\n" +
    read("src/training.js") +
    "\n" +
    read("src/core.js") +
    "\nconst assets=" +
    JSON.stringify(assets) +
    ";\n" +
    read("src/server.js"),
);
fs.mkdirSync("dist/.openai/drizzle/meta", { recursive: true });
fs.copyFileSync(".openai/hosting.json", "dist/.openai/hosting.json");
for (const f of ["0000_journal.sql", "meta/_journal.json"])
  fs.copyFileSync("drizzle/" + f, "dist/.openai/drizzle/" + f);
