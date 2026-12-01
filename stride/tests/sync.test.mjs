import test from "node:test";
import assert from "node:assert/strict";
import "../src/core.js";
import "../src/sync.js";
const C = globalThis.StrideCore;
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
function setup(request, initial = {}) {
  let doc = {
    state: C.defaults(),
    revision: 0,
    generation: 0,
    dirty: false,
    ...initial,
  };
  const queued = [];
  const q = new StrideSync({
    request,
    read: () => doc,
    write: (patch) => {
      doc = { ...doc, ...patch };
    },
    schedule: (fn, ms) => queued.push({ fn, ms }),
  });
  return {
    q,
    queued,
    read: () => doc,
    edit: () => {
      doc = {
        ...doc,
        state: { ...doc.state, portions: 2 },
        dirty: true,
        generation: doc.generation + 1,
      };
      q.changed();
    },
  };
}
test("late GET never replaces edits made while request was pending", async () => {
  const wait = deferred(),
    x = setup(() => wait.promise);
  const p = x.q.refresh();
  x.edit();
  wait.resolve({ state: { ...C.defaults(), portions: 8 }, revision: 0 });
  await p;
  assert.equal(x.read().state.portions, 2);
  assert.equal(x.read().dirty, true);
  assert.equal(x.q.status, "pending");
});
test("edit during PUT remains dirty with acknowledged server revision", async () => {
  const wait = deferred(),
    x = setup(() => wait.promise, { dirty: true });
  x.q.ready = true;
  const p = x.q.flush();
  x.edit();
  wait.resolve({ revision: 1 });
  await p;
  assert.equal(x.read().state.portions, 2);
  assert.equal(x.read().revision, 1);
  assert.equal(x.read().dirty, true);
  assert.equal(x.q.status, "pending");
});
test("GET and PUT are serialized", async () => {
  const wait = deferred();
  let requests = 0;
  const x = setup(
    () => {
      requests++;
      return wait.promise;
    },
    { dirty: true },
  );
  x.q.ready = true;
  const p = x.q.flush();
  await x.q.refresh();
  assert.equal(requests, 1);
  wait.resolve({ revision: 1 });
  await p;
  assert.equal(x.q.status, "synced");
});
test("local changes conflict with newer cloud, cloud resolution actually loads it", async () => {
  const remote = { state: { ...C.defaults(), portions: 4 }, revision: 3 };
  const x = setup(async () => remote, { dirty: true, revision: 1 });
  await x.q.refresh();
  assert.equal(x.q.status, "conflict");
  await x.q.resolve("cloud");
  assert.equal(x.read().state.portions, 4);
  assert.equal(x.read().dirty, false);
  assert.equal(x.q.conflict, null);
});
test("local resolution uses current remote revision and CAS", async () => {
  const methods = [];
  const x = setup(
    async (method, data) => {
      methods.push({ method, data });
      return method === "GET"
        ? { state: C.defaults(), revision: 9 }
        : { revision: 10 };
    },
    { dirty: true },
  );
  x.q.conflict = {};
  await x.q.resolve("local");
  assert.equal(methods[1].data.revision, 9);
  assert.equal(x.read().revision, 10);
  assert.equal(x.read().dirty, false);
});
test("401 stops retries; offline uses bounded exponential backoff", async () => {
  const x = setup(async () => {
    throw { status: 401 };
  });
  await x.q.refresh();
  assert.equal(x.q.status, "auth");
  assert.equal(x.queued.length, 0);
  const y = setup(async () => {
    throw Error("offline");
  });
  await y.q.refresh();
  assert.equal(y.q.status, "offline");
  assert.equal(y.queued[0].ms, 2000);
});
test("old account queue cannot apply responses after stop", async () => {
  const d = deferred(),
    x = setup(() => d.promise);
  const p = x.q.refresh();
  x.q.stopped = true;
  d.resolve({ state: { ...C.defaults(), portions: 10 }, revision: 1 });
  await p;
  assert.equal(x.read().state.portions, 1);
});
