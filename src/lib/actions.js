// Logic behind the Rovo actions / MCP tools.
//
// These are plain functions on purpose: the Forge runtime only wires them to
// the manifest, so the behaviour a judge exercises through Rovo or an MCP
// client is the same code covered by the test suite.

import { parsePayoutCsv } from "./csv.js";
import { formatDecimal } from "./money.js";
import { checkRatePlausibility, planPayouts, PlanError, summarizePlan } from "./payouts.js";
import { validateCorridors, validatePayouts } from "./validate.js";

function errorResult(error) {
  if (error instanceof PlanError || error instanceof Error) return { error: error.message };
  return { error: "Unexpected error" };
}

export function planFromCsv({ corridors, csv, settlementDecimals = 6 }) {
  try {
    const validCorridors = validateCorridors(corridors);
    const rows = parsePayoutCsv(csv);
    const payouts = validatePayouts(
      rows.map((row) => ({
        recipient: row.recipient,
        amount: row.amount,
        corridor: row.corridor || validCorridors[0].id,
        label: row.label,
      })),
    );
    const plan = planPayouts({ corridors: validCorridors, payouts, settlementDecimals });
    return {
      summary: summarizePlan(plan),
      settlement: plan.settlement,
      total: formatDecimal(plan.grandTotal),
      byRecipient: plan.byRecipient.map((entry) => ({
        recipient: entry.recipient,
        total: formatDecimal(entry.total),
      })),
      payouts: plan.lines.map((line) => ({
        label: line.label,
        recipient: line.recipient,
        corridor: line.corridor,
        settled: formatDecimal(line.settled),
      })),
    };
  } catch (error) {
    return errorResult(error);
  }
}

export function rateCheck({ quotedRate, referenceRate, maxDeviationPercent = "5" }) {
  try {
    const quoted = String(quotedRate ?? "").trim();
    const reference = String(referenceRate ?? "").trim();
    if (!quoted || !reference) return { error: "quotedRate and referenceRate are required" };
    const percent = Number(String(maxDeviationPercent).trim());
    if (!Number.isFinite(percent) || percent <= 0) {
      return { error: "maxDeviationPercent must be a positive number" };
    }
    return checkRatePlausibility(quoted, reference, percent / 100);
  } catch (error) {
    return errorResult(error);
  }
}

export function corridorsListing(corridors) {
  try {
    return { corridors: validateCorridors(corridors) };
  } catch (error) {
    return errorResult(error);
  }
}
