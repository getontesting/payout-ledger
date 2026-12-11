import test from "node:test";
import assert from "node:assert/strict";

// These are the functions behind the Rovo agent actions and the MCP tools,
// so this file is what a judge exercises through Rovo Studio or an MCP client.
import { corridorsListing, planFromCsv, rateCheck } from "../src/lib/actions.js";

const CORRIDORS = [
  { id: "idrx", source: "USDT", settlement: "IDRX", rate: "16325.5", feePercent: "0.25" },
  { id: "cngn", source: "USDT", settlement: "cNGN", rate: "1480", feePercent: "0" },
];

const CSV = [
  "recipient,amount,corridor,label",
  "0xAAA0000000000000000000000000000000000001,10,idrx,Alice",
  '0xbbb0000000000000000000000000000000000002,2,,Bob',
].join("\n");

test("plans a CSV batch with the default corridor for blank rows", () => {
  const result = planFromCsv({ corridors: CORRIDORS, csv: CSV });
  assert.equal(result.settlement, "IDRX");
  assert.equal(result.payouts.length, 2);
  assert.equal(result.payouts[0].corridor, "idrx");
  // Second row has no corridor, so it uses the first configured one.
  assert.equal(result.payouts[1].corridor, "idrx");
  assert.equal(result.byRecipient.length, 2);
  assert.match(result.summary, /2 payouts to 2 recipients/);
});

test("returns a readable error for a bad CSV instead of throwing", () => {
  const result = planFromCsv({ corridors: CORRIDORS, csv: "recipient\n0x123" });
  assert.ok(result.error);
  assert.doesNotMatch(result.error, /\bat\s+\w+\s+\(/); // no stack trace
});

test("returns a readable error for no corridors", () => {
  const result = planFromCsv({ corridors: [], csv: CSV });
  assert.match(result.error, /corridor/i);
});

test("rate check accepts a plausible quote and rejects a 1000x one", () => {
  const good = rateCheck({ quotedRate: "16325.5", referenceRate: "16300" });
  assert.equal(good.ok, true);
  const bad = rateCheck({ quotedRate: "16.3255", referenceRate: "16300" });
  assert.equal(bad.ok, false);
  assert.match(bad.deviationPercent, /^99\./);
});

test("rate check honours a custom deviation limit", () => {
  const strict = rateCheck({ quotedRate: "110", referenceRate: "100", maxDeviationPercent: "5" });
  assert.equal(strict.ok, false);
  const loose = rateCheck({ quotedRate: "110", referenceRate: "100", maxDeviationPercent: "20" });
  assert.equal(loose.ok, true);
});

test("rate check validates its inputs", () => {
  assert.match(rateCheck({ quotedRate: "", referenceRate: "1" }).error, /required/);
  assert.match(rateCheck({ quotedRate: "1", referenceRate: "1", maxDeviationPercent: "0" }).error, /positive/);
  assert.match(rateCheck({ quotedRate: "abc", referenceRate: "1" }).error, /decimal/);
});

test("corridor listing validates and normalizes tickers", () => {
  const result = corridorsListing([{ id: "idrx", source: "usdt", settlement: "idrx", rate: "1" }]);
  assert.equal(result.corridors[0].source, "USDT");
  assert.equal(result.corridors[0].settlement, "IDRX");
  const bad = corridorsListing([{ id: "x" }]);
  assert.ok(bad.error);
});
