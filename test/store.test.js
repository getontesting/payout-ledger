import test from "node:test";
import assert from "node:assert/strict";

import {
  appendHistory,
  deletePlan,
  loadCorridors,
  loadPlan,
  readHistory,
  saveCorridors,
  savePlan,
} from "../src/lib/store.js";
import { validateCorridors, validatePayouts } from "../src/lib/validate.js";

// Same async shape as @forge/api's storage, without a Forge runtime.
function fakeStorage() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.has(key) ? map.get(key) : undefined;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

const PLAN = { settlement: "IDRX", grandTotal: { units: 100n, scale: 0 }, lines: [] };

test("round-trips a plan per issue", async () => {
  const storage = fakeStorage();
  const saved = await savePlan(storage, "cloud-1", "ABC-1", PLAN);
  assert.equal(saved.issueKey, "ABC-1");
  const loaded = await loadPlan(storage, "cloud-1", "ABC-1");
  assert.equal(loaded.settlement, "IDRX");
  assert.equal(await loadPlan(storage, "cloud-1", "ABC-2"), null);
  await deletePlan(storage, "cloud-1", "ABC-1");
  assert.equal(await loadPlan(storage, "cloud-1", "ABC-1"), null);
});

test("history is capped at 50 entries", async () => {
  const storage = fakeStorage();
  for (let i = 0; i < 55; i += 1) {
    await appendHistory(storage, "cloud-1", "ABC-1", { action: `a${i}` });
  }
  const history = await readHistory(storage, "cloud-1", "ABC-1");
  assert.equal(history.length, 50);
  assert.equal(history[0].action, "a5");
  assert.equal(history.at(-1).action, "a54");
});

test("corridor config is shared per installation", async () => {
  const storage = fakeStorage();
  await saveCorridors(storage, "cloud-1", [{ id: "idrx" }]);
  assert.deepEqual(await loadCorridors(storage, "cloud-1"), [{ id: "idrx" }]);
});

test("validates corridors", () => {
  const [ok] = validateCorridors([{ id: "idrx", source: "usdt", settlement: "IDRX", rate: "16325.5", feePercent: "0.25" }]);
  assert.deepEqual(ok, { id: "idrx", source: "USDT", settlement: "IDRX", rate: "16325.5", feePercent: "0.25" });
  assert.throws(() => validateCorridors([]), /at least one corridor/i);
  assert.throws(() => validateCorridors([{ id: "x", source: "USDT", settlement: "IDRX", rate: "1" }]), /2-32 chars/);
  assert.throws(
    () => validateCorridors([
      { id: "a1", source: "USDT", settlement: "IDRX", rate: "1" },
      { id: "a1", source: "USDT", settlement: "IDRX", rate: "1" },
    ]),
    /Duplicate/,
  );
  assert.throws(() => validateCorridors([{ id: "a1", source: "USDT", settlement: "IDRX", rate: "-1" }]), /positive decimal/);
  assert.throws(
    () => validateCorridors([{ id: "a1", source: "USDT", settlement: "IDRX", rate: "1", feePercent: "101" }]),
    /between 0 and 100/,
  );
});

test("validates payouts and normalizes addresses", () => {
  const [ok] = validatePayouts([
    { recipient: "0xAAA0000000000000000000000000000000000001", amount: "10", corridor: "idrx" },
  ]);
  assert.equal(ok.recipient, "0xaaa0000000000000000000000000000000000001");
  assert.throws(() => validatePayouts([]), /at least one payout/i);
  assert.throws(
    () => validatePayouts([{ recipient: "1.23457E+17", amount: "1", corridor: "idrx" }]),
    /mangled/,
  );
  assert.throws(
    () => validatePayouts([{ recipient: "0x123", amount: "1", corridor: "idrx" }]),
    /20-byte hex/,
  );
  assert.throws(
    () => validatePayouts([{ recipient: "0xAAA0000000000000000000000000000000000001", amount: "-5", corridor: "idrx" }]),
    /positive number/,
  );
});
