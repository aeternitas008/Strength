import { JSDOM, VirtualConsole } from "jsdom";
import fs from "node:fs";
import { TextEncoder, TextDecoder } from "node:util";
export const settle = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};
export async function boot({
  storage = {},
  user = "test-a",
  cloud = null,
  revision = 0,
} = {}) {
  const errors = [],
    timers = [],
    intervals = [];
  let remote = cloud,
    rev = revision,
    currentUser = user;
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(e));
  const dom = new JSDOM(fs.readFileSync("src/index.html", "utf8"), {
    url: "https://stride.test/#today",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole: vc,
  });
  const w = dom.window;
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    scrollTo: () => {},
    fetch: async (path, options = {}) => {
      if (path === "/api/me")
        return {
          ok: true,
          json: async () => ({
            userId: currentUser,
            email: currentUser + "@example.test",
          }),
        };
      if (options.headers?.["X-Stride-User"] !== currentUser)
        return { ok: false, status: 401 };
      if (options.method === "PUT") {
        const b = JSON.parse(options.body);
        if (b.revision !== rev) return { ok: false, status: 409 };
        remote = b.state;
        return { ok: true, json: async () => ({ revision: ++rev }) };
      }
      if (options.method === "DELETE") {
        remote = w.StrideCore.defaults();
        return { ok: true, json: async () => ({ revision: ++rev }) };
      }
      return { ok: true, json: async () => ({ state: remote, revision: rev }) };
    },
  });
  w.setTimeout = (fn, ms) => {
    timers.push({ fn, ms });
    return timers.length;
  };
  w.clearTimeout = () => {};
  w.setInterval = (fn) => {
    intervals.push(fn);
    return intervals.length;
  };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  for (const file of [
    "exercises.js",
    "training.js",
    "illustrations.js",
    "core.js",
    "store.js",
    "sync.js",
    "recipes.js",
    "vault.js",
    "app.js",
  ])
    w.eval(fs.readFileSync("src/" + file, "utf8"));
  await settle();
  if (w.document.querySelector("#modal").open) {
    w.document.querySelector('[data-action="close-modal"]').click();
    await settle();
  }
  return {
    dom,
    w,
    errors,
    timers,
    intervals,
    cloud: () => remote,
    revision: () => rev,
    setUser: (id) => {
      currentUser = id;
    },
    async click(selector) {
      const el = w.document.querySelector(selector);
      if (!el) throw Error("Missing " + selector);
      el.click();
      await settle();
    },
    async route(page) {
      w.location.hash = page;
      w.dispatchEvent(new w.HashChangeEvent("hashchange"));
      await settle();
    },
    async submit(values) {
      const form = w.document.querySelector("#modalform");
      for (const [key, value] of Object.entries(values)) {
        const el = form.elements.namedItem(key);
        if (!el) throw Error("Missing field " + key);
        el.value = String(value);
      }
      form.dispatchEvent(
        new w.Event("submit", { bubbles: true, cancelable: true }),
      );
      await settle();
    },
    state() {
      return new w.StrideStore(
        w.localStorage,
        w.sessionStorage.getItem("stride-tab"),
      ).read(currentUser).state;
    },
    async drain() {
      let calls = 0;
      while (timers.some((t) => t.ms < 1000) && calls++ < 30) {
        const i = timers.findIndex((t) => t.ms < 1000);
        const t = timers.splice(i, 1)[0];
        await t.fn();
        await settle();
      }
    },
  };
}
