import test from "node:test";
import assert from "node:assert/strict";

import {
  checkRatePlausibility,
  convertAmount,
  normalizeCorridor,
  planPayouts,
  PlanError,
  roundDown,
  summarizePlan,
} from "../src/lib/payouts.js";
import { formatDecimal, parseDecimal } from "../src/lib/money.js";

const idrx = normalizeCorridor({
  id: "idrx",
  source: "USDT",
  settlement: "IDRX",
  rate: "16325.5",
  feePercent: "0.25",
});

test("converts through a corridor and subtracts the fee exactly", () => {
  const { gross, fee, net } = convertAmount(idrx, "100");
  assert.equal(formatDecimal(gross), "1632550");
  assert.equal(formatDecimal(fee), "4081.375");
  assert.equal(formatDecimal(net), "1628468.625");
});

test("rounds down, never up, to settlement decimals", () => {
  assert.equal(formatDecimal(roundDown(parseDecimal("1.999999"), 6)), "1.999999");
  assert.equal(formatDecimal(roundDown(parseDecimal("1.9999999"), 6)), "1.999999");
  assert.equal(formatDecimal(roundDown(parseDecimal("2"), 0)), "2");
});

test("groups payouts by recipient and totals the batch", () => {
  const plan = planPayouts({
    corridors: [
      { id: "idrx", source: "USDT", settlement: "IDRX", rate: "16000" },
      { id: "ngn", source: "USDT", settlement: "cNGN", rate: "1500" },
    ],
    payouts: [
      { recipient: "0xaaa0000000000000000000000000000000000001", amount: "10", corridor: "idrx" },
      { recipient: "0xaaa0000000000000000000000000000000000001", amount: "5", corridor: "idrx" },
      { recipient: "0xbbb0000000000000000000000000000000000002", amount: "2", corridor: "ngn" },
    ],
    settlementDecimals: 6,
  });
  assert.equal(plan.lines.length, 3);
  assert.equal(plan.settlement, "IDRX");
  assert.equal(formatDecimal(plan.grandTotal), "243000");
  assert.equal(plan.byRecipient.length, 2);
  assert.equal(formatDecimal(plan.byRecipient[0].total), "240000");
  assert.equal(summarizePlan(plan), "3 payouts to 2 recipients, total 243000.00 IDRX");
});

test("rejects unknown corridors and empty batches", () => {
  assert.throws(
    () =>
      planPayouts({
        corridors: [{ id: "idrx", source: "USDT", settlement: "IDRX", rate: "1" }],
        payouts: [{ recipient: "0xaaa", amount: "1", corridor: "nope" }],
      }),
    PlanError,
  );
  assert.throws(() => planPayouts({ corridors: [], payouts: [] }), /At least one corridor/);
});

test("rejects zero or negative rates", () => {
  assert.throws(() => normalizeCorridor({ id: "x", source: "USDT", settlement: "IDRX", rate: "0" }), /non-positive/);
});

test("flags a rate that is off by a token-scale mistake", () => {
  const ok = checkRatePlausibility("16325.5", "16300", 0.05);
  assert.equal(ok.ok, true);
  const bad = checkRatePlausibility("16.3255", "16300", 0.05);
  assert.equal(bad.ok, false);
  const huge = checkRatePlausibility("16325500000", "16300", 0.05);
  assert.equal(huge.ok, false);
});

test("plausibility reports the deviation in percent", () => {
  const result = checkRatePlausibility("110", "100", 0.05);
  assert.equal(result.ok, false);
  assert.equal(result.deviationPercent, "10.00");
});
