import test from "node:test";
import assert from "node:assert/strict";
import "../src/store.js";
function memory() {
  const m = new Map();
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i],
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}
test("account stores never load another owner state", () => {
  const disk = new StrideStore(memory(), "tab-a");
  disk.write("A", { state: { notes: "A" }, dirty: false });
  assert.equal(disk.read("B"), null);
  assert.equal(disk.read("A").state.notes, "A");
});
test("independent dirty tab replicas survive other tab writes and reload", () => {
  const mem = memory(),
    a = new StrideStore(mem, "a"),
    b = new StrideStore(mem, "b");
  a.write("user", { state: { n: 0 }, dirty: false });
  b.write("user", { state: { n: 2 }, dirty: true });
  a.write("user", { state: { n: 1 }, dirty: true });
  assert.equal(a.read("user").state.n, 1);
  assert.equal(b.read("user").state.n, 2);
  assert.equal(new StrideStore(mem, "b").read("user").state.n, 2);
  assert.equal(a.copies("user")[0].value.state.n, 2);
  assert.equal(new StrideStore(mem, "new").read("user").state.n, 0);
});
test("clearing one account removes its replicas but preserves other owners", () => {
  const mem = memory(),
    a = new StrideStore(mem, "a"),
    b = new StrideStore(mem, "b");
  a.write("A", { state: {}, dirty: false });
  b.write("A", { state: {}, dirty: true });
  a.write("B", { state: { n: 2 }, dirty: false });
  a.clear("A");
  assert.equal(a.read("A"), null);
  assert.equal(b.read("A"), null);
  assert.equal(a.read("B").state.n, 2);
});
