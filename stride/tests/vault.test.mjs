import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import { webcrypto } from "node:crypto";
test("offline snapshot encrypts, requires correct passphrase and preserves owner and journal", async () => {
  const data = new Map();
  const context = vm.createContext({
    TextEncoder,
    TextDecoder,
    Uint8Array,
    crypto: webcrypto,
    btoa,
    atob,
    localStorage: {
      getItem: (k) => data.get(k) || null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
    },
  });
  vm.runInContext(fs.readFileSync("src/vault.js", "utf8"), context);
  const v = context.StrideVault;
  await v.enable(
    "A",
    { state: { note: "PRIVATE" }, revision: 5 },
    "long test passphrase",
  );
  assert.ok(!data.get("stride-offline").includes("PRIVATE"));
  await assert.rejects(v.unlock("wrong passphrase"));
  const result = await v.unlock("long test passphrase");
  assert.equal(result.owner, "A");
  assert.equal(result.envelope.state.note, "PRIVATE");
  await v.save("B", { state: { note: "OTHER" } });
  assert.equal((await v.unlock("long test passphrase")).owner, "A");
  v.clear();
  await assert.rejects(v.unlock("long test passphrase"));
});
