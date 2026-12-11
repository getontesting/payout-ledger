// Payout planning: convert a batch of amounts into one settlement asset,
// group them by recipient, and flag anything that does not look right
// before anyone signs a transaction.

import {
  add,
  compare,
  divide,
  formatDecimal,
  multiply,
  parseDecimal,
} from "./money.js";

export class PlanError extends Error {}

// A corridor is one source currency plus the FX path used to settle it.
// `rate` is quoted as "settlement units per 1 source unit" as a decimal
// string, exactly like an RFQ response would carry it.
export function normalizeCorridor(input) {
  const { id, source, settlement, rate } = input ?? {};
  if (!id || !source || !settlement || !rate) {
    throw new PlanError("Corridor needs id, source, settlement and rate");
  }
  const parsedRate = parseDecimal(rate);
  if (parsedRate.units <= 0n) {
    throw new PlanError(`Corridor ${id} has a non-positive rate`);
  }
  return {
    id,
    source,
    settlement,
    rate: parsedRate,
    rateText: String(rate),
    feePercent: parseDecimal(input.feePercent ?? "0"),
  };
}

// Convert one amount through its corridor, subtracting the corridor fee.
// Returns exact decimals; rounding to the settlement token's decimals is a
// separate, explicit step so a rounding decision is never implicit.
export function convertAmount(corridor, amountText) {
  const amount = parseDecimal(amountText);
  const gross = multiply(amount, corridor.rate);
  const fee = multiply(gross, divide(corridor.feePercent, parseDecimal("100"), { scale: 8 }));
  const net = add(gross, { units: -fee.units, scale: fee.scale });
  return { gross, fee, net };
}

// Round a decimal down to `decimals` places. Payouts round down on purpose:
// never promise more than the conversion actually produced.
export function roundDown(value, decimals) {
  if (value.scale <= decimals) return value;
  const factor = 10n ** BigInt(value.scale - decimals);
  // BigInt division truncates toward zero; amounts here are non-negative.
  return { units: value.units / factor, scale: decimals };
}

export function planPayouts({ corridors, payouts, settlementDecimals = 6 }) {
  if (!Array.isArray(corridors) || corridors.length === 0) {
    throw new PlanError("At least one corridor is required");
  }
  if (!Array.isArray(payouts) || payouts.length === 0) {
    throw new PlanError("At least one payout is required");
  }
  const normalized = corridors.map(normalizeCorridor);
  const byId = new Map(normalized.map((c) => [c.id, c]));

  const lines = payouts.map((payout, index) => {
    const corridor = byId.get(payout.corridor);
    if (!corridor) {
      throw new PlanError(`Payout ${index + 1} references unknown corridor ${payout.corridor}`);
    }
    if (!payout.recipient) {
      throw new PlanError(`Payout ${index + 1} has no recipient`);
    }
    const converted = convertAmount(corridor, payout.amount);
    const settled = roundDown(converted.net, settlementDecimals);
    if (settled.units <= 0n) {
      throw new PlanError(`Payout ${index + 1} settles to zero`);
    }
    return {
      index,
      recipient: payout.recipient,
      label: payout.label ?? `Payout ${index + 1}`,
      corridor: corridor.id,
      source: corridor.source,
      amountText: String(payout.amount),
      gross: converted.gross,
      fee: converted.fee,
      settled,
    };
  });

  const totals = new Map();
  for (const line of lines) {
    totals.set(line.recipient, add(totals.get(line.recipient) ?? { units: 0n, scale: settlementDecimals }, line.settled));
  }

  const grandTotal = lines.reduce(
    (sum, line) => add(sum, line.settled),
    { units: 0n, scale: settlementDecimals },
  );

  return {
    settlement: normalized[0].settlement,
    settlementDecimals,
    lines,
    byRecipient: [...totals.entries()].map(([recipient, total]) => ({ recipient, total })),
    grandTotal,
  };
}

// Guardrail against a mistyped FX rate or a wrong token scale: compare the
// implied rate against a reference rate and reject anything outside the
// allowed relative deviation. A 1000x mistake (e.g. 6 vs 18 decimals) never
// slips through silently.
export function checkRatePlausibility(quotedRate, referenceRate, maxDeviation = 0.05) {
  const quoted = parseDecimal(quotedRate);
  const reference = parseDecimal(referenceRate);
  if (reference.units <= 0n) throw new PlanError("Reference rate must be positive");
  // Align scales before subtracting: 16325.5 and 16300 do not share a scale.
  const difference = add(quoted, { units: -reference.units, scale: reference.scale });
  const deviation = divide(difference, reference, { scale: 6 });
  const absolute = deviation.units < 0n ? { units: -deviation.units, scale: deviation.scale } : deviation;
  const limit = parseDecimal(String(maxDeviation));
  const ok = compare(absolute, limit) <= 0;
  return {
    ok,
    quoted: String(quotedRate),
    reference: String(referenceRate),
    deviationPercent: formatDecimal(multiply(absolute, parseDecimal("100")), { minScale: 2 }),
  };
}

export function summarizePlan(plan) {
  const recipients = new Set(plan.lines.map((line) => line.recipient)).size;
  return (
    `${plan.lines.length} payouts to ${recipients} recipients, ` +
    `total ${formatDecimal(plan.grandTotal, { minScale: 2 })} ${plan.settlement}`
  );
}
