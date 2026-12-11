import test from "node:test";
import assert from "node:assert/strict";

import {
  looksMangled,
  normalizeAddress,
  parseCsvLine,
  parsePayoutCsv,
  stripBom,
} from "../src/lib/csv.js";

const HEADER = "recipient,amount,corridor,label";

test("parses quoted fields with embedded commas and escaped quotes", () => {
  assert.deepEqual(parseCsvLine('a,"b,c",d'), ["a", "b,c", "d"]);
  assert.deepEqual(parseCsvLine('"he said ""hi""",x'), ['he said "hi"', "x"]);
  assert.deepEqual(parseCsvLine("  spaced , value  "), ["spaced", "value"]);
});

test("handles BOM and CRLF from spreadsheet exports", () => {
  const csv = `\uFEFF${HEADER}\r\n0xAAA0000000000000000000000000000000000001,10,idrx,Alice\r\n`;
  const rows = parsePayoutCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].recipient, "0xAAA0000000000000000000000000000000000001");
  assert.equal(rows[0].amount, "10");
  assert.equal(rows[0].corridor, "idrx");
  assert.equal(rows[0].label, "Alice");
  assert.equal(stripBom("x"), "x");
});

test("accepts header aliases in any order", () => {
  const csv = "wallet,jumlah,koridor,nama\n0xAAA0000000000000000000000000000000000001,5,ngn,Bob";
  const [row] = parsePayoutCsv(csv);
  assert.equal(row.recipient, "0xAAA0000000000000000000000000000000000001");
  assert.equal(row.amount, "5");
  assert.equal(row.corridor, "ngn");
  assert.equal(row.label, "Bob");
});

test("rejects a CSV without recipient or amount columns", () => {
  assert.throws(() => parsePayoutCsv("foo,bar\n1,2"), /recipient column and an amount column/);
  assert.throws(() => parsePayoutCsv(HEADER), /header row and at least one payout/);
});

test("normalizes addresses to lowercase 0x form", () => {
  assert.equal(
    normalizeAddress("0xAAA0000000000000000000000000000000000001"),
    "0xaaa0000000000000000000000000000000000001",
  );
  assert.throws(() => normalizeAddress("0x123"), /Not a 20-byte hex address/);
  assert.throws(() => normalizeAddress("0xZZZ0000000000000000000000000000000000001"), /Not a 20-byte/);
});

test("detects spreadsheet-mangled values", () => {
  assert.equal(looksMangled("1.23457E+17"), true);
  assert.equal(looksMangled("12E+5"), true);
  assert.equal(looksMangled(" 0xabc"), true);
  assert.equal(looksMangled("0xaaa0000000000000000000000000000000000001"), false);
});
