import test from "node:test";
import assert from "node:assert/strict";

import {
  add,
  compare,
  divide,
  formatAtomic,
  formatDecimal,
  multiply,
  parseAtomic,
  parseDecimal,
  toScaled,
} from "../src/lib/money.js";

test("parses integers and decimals with exact scale", () => {
  assert.deepEqual(parseDecimal("42"), { units: 42n, scale: 0 });
  assert.deepEqual(parseDecimal("0.05"), { units: 5n, scale: 2 });
  assert.deepEqual(parseDecimal("1,234.50"), { units: 123450n, scale: 2 });
  assert.deepEqual(parseDecimal("-3.5"), { units: -35n, scale: 1 });
});

test("rejects garbage instead of silently returning NaN", () => {
  assert.throws(() => parseDecimal("12abc"), /Not a decimal/);
  assert.throws(() => parseDecimal(""), /Not a decimal/);
  assert.throws(() => parseDecimal("1.1234567890123"), /Too many decimal places/);
});

test("multiplies large amounts without float drift", () => {
  // 1,234,567.89 * 16,325.5 = 20,154,938,088.195 exactly
  const amount = parseDecimal("1234567.89");
  const rate = parseDecimal("16325.5");
  assert.equal(formatDecimal(multiply(amount, rate)), "20154938088.195");
});

test("float math would lose this cent, exact math does not", () => {
  const a = parseDecimal("0.1");
  const b = parseDecimal("0.2");
  assert.equal(formatDecimal(add(a, b)), "0.3");
  // 0.1 + 0.2 !== 0.3 in IEEE754 doubles:
  assert.notEqual(0.1 + 0.2, 0.3);
});

test("division rounds deterministically toward zero", () => {
  assert.equal(formatDecimal(divide(parseDecimal("1"), parseDecimal("3"), { scale: 4 })), "0.3333");
  assert.equal(formatDecimal(divide(parseDecimal("2"), parseDecimal("3"), { scale: 4 })), "0.6666");
  assert.throws(() => divide(parseDecimal("1"), parseDecimal("0")), /Division by zero/);
});

test("compares across different scales", () => {
  assert.equal(compare(parseDecimal("1.0"), parseDecimal("1")), 0);
  assert.equal(compare(parseDecimal("0.99"), parseDecimal("1")), -1);
  assert.equal(compare(parseDecimal("1.01"), parseDecimal("1")), 1);
});

test("formats with grouping and minimum scale", () => {
  assert.equal(formatDecimal(parseDecimal("1234567.5"), { grouping: true, minScale: 2 }), "1,234,567.50");
  assert.equal(formatDecimal(parseDecimal("1000"), { grouping: true }), "1,000");
});

test("atomic units mirror ERC-20 decimals", () => {
  const atomic = parseAtomic("1.5", 6);
  assert.equal(atomic, 1500000n);
  assert.equal(formatAtomic(atomic, 6), "1.5");
  assert.equal(parseAtomic("0.000001", 6), 1n);
  assert.throws(() => parseAtomic("0.0000001", 6), /Too many decimal places/);
});

test("toScaled pads and truncates explicitly", () => {
  assert.equal(toScaled(parseDecimal("1.5"), 6), 1500000n);
  assert.equal(toScaled(parseDecimal("1.5000001"), 6), 1500000n);
});
