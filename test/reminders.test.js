import test from "node:test";
import assert from "node:assert/strict";

import { findStalePlans, markReminded, needsReminder } from "../src/lib/reminders.js";
import { appendHistory, savePlan, serialize } from "../src/lib/store.js";

const DAY = 24 * 60 * 60 * 1000;

function daysAgo(days) {
  return new Date(Date.now() - days * DAY).toISOString();
}

// KVS fake with the one query shape reminders use: beginsWith on key.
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
    query() {
      const conditions = [];
      let cursor;
      const builder = {
        where(property, clause) {
          conditions.push({ property, clause });
          return builder;
        },
        cursor(value) {
          cursor = value;
          return builder;
        },
        limit() {
          return builder;
        },
        async getMany() {
          const prefixes = conditions
            .filter((entry) => entry.property === "key" && entry.clause.condition === "BEGINS_WITH")
            .map((entry) => entry.clause.values[0]);
          const keys = [...map.keys()]
            .filter((key) => prefixes.every((prefix) => key.startsWith(prefix)))
            .sort();
          const start = cursor ? Number(cursor) : 0;
          const page = keys.slice(start, start + 2).map((key) => ({ key, value: map.get(key) }));
          const nextCursor = start + 2 < keys.length ? String(start + 2) : undefined;
          return { results: page, nextCursor };
        },
      };
      return builder;
    },
  };
}

test("reminds only for old plans without a recorded payout", () => {
  const now = new Date("2026-12-12T00:00:00Z");
  const old = { savedAt: "2026-12-01T00:00:00Z" };
  const fresh = { savedAt: "2026-12-11T12:00:00Z" };
  assert.equal(needsReminder(old, [], { now }), true);
  assert.equal(needsReminder(old, [{ action: "payout-sent" }], { now }), false);
  assert.equal(needsReminder(fresh, [], { now }), false);
  assert.equal(needsReminder({}, [], { now }), false);
  assert.equal(needsReminder({ savedAt: "not-a-date" }, [], { now }), false);
});

test("finds stale plans across pages and skips reminded ones", async () => {
  const storage = fakeStorage();
  const old = daysAgo(10);
  // Three plans, all old: one has a payout, one was already reminded.
  for (const issue of ["ABC-1", "ABC-2", "ABC-3"]) {
    await savePlan(storage, "cloud-1", issue, { settlement: "IDRX", lines: [] });
    storage.map.set(`cloud-1:plan:${issue}`, serialize({
      ...JSON.parse(storage.map.get(`cloud-1:plan:${issue}`)),
      savedAt: old,
    }));
  }
  await appendHistory(storage, "cloud-1", "ABC-2", { action: "payout-sent" });
  storage.map.set(`cloud-1:reminder:ABC-3:${old}`, new Date().toISOString());

  const stale = await findStalePlans(storage, "cloud-1");
  assert.deepEqual(stale.map((entry) => entry.issueKey), ["ABC-1"]);

  await markReminded(storage, stale[0].reminderKey);
  assert.deepEqual(await findStalePlans(storage, "cloud-1"), []);
});

test("ignores plans from another installation", async () => {
  const storage = fakeStorage();
  await savePlan(storage, "cloud-2", "ABC-9", { settlement: "IDRX", lines: [] });
  storage.map.set("cloud-2:plan:ABC-9", serialize({
    ...JSON.parse(storage.map.get("cloud-2:plan:ABC-9")),
    savedAt: daysAgo(10),
  }));
  assert.deepEqual(await findStalePlans(storage, "cloud-1"), []);
  assert.equal((await findStalePlans(storage, "cloud-2")).length, 1);
});
