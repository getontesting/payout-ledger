// Validation shared by the resolver and the UI.
//
// The UI validates for a good user experience; the resolver validates again
// because anyone can call a resolver with any payload. Never rely on the
// frontend for correctness or safety.

import { normalizeAddress, looksMangled } from "./csv.js";
import { PlanError } from "./payouts.js";

export function validateCorridors(corridors) {
  if (!Array.isArray(corridors) || corridors.length === 0) {
    throw new PlanError("Add at least one corridor");
  }
  if (corridors.length > 20) {
    throw new PlanError("At most 20 corridors per installation");
  }
  const seen = new Set();
  return corridors.map((corridor) => {
    const id = String(corridor.id ?? "").trim();
    if (!/^[a-z0-9-]{2,32}$/.test(id)) {
      throw new PlanError(`Corridor id must be 2-32 chars of a-z, 0-9 or -: ${id}`);
    }
    if (seen.has(id)) throw new PlanError(`Duplicate corridor id: ${id}`);
    seen.add(id);
    const source = String(corridor.source ?? "").trim().toUpperCase();
    const settlement = String(corridor.settlement ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(source) || !/^[A-Z0-9]{2,10}$/.test(settlement)) {
      throw new PlanError(`Corridor ${id} needs source and settlement tickers`);
    }
    const rate = String(corridor.rate ?? "").trim();
    if (!/^\d+(\.\d+)?$/.test(rate) || Number(rate) <= 0) {
      throw new PlanError(`Corridor ${id} needs a positive decimal rate`);
    }
    const feePercent = String(corridor.feePercent ?? "0").trim();
    if (!/^\d+(\.\d+)?$/.test(feePercent) || Number(feePercent) > 100) {
      throw new PlanError(`Corridor ${id} fee must be between 0 and 100`);
    }
    return { id, source, settlement, rate, feePercent };
  });
}

export function validatePayouts(payouts) {
  if (!Array.isArray(payouts) || payouts.length === 0) {
    throw new PlanError("Add at least one payout");
  }
  if (payouts.length > 500) {
    throw new PlanError("At most 500 payouts per batch");
  }
  return payouts.map((payout, index) => {
    if (looksMangled(payout.recipient)) {
      throw new PlanError(
        `Payout ${index + 1}: address looks mangled by a spreadsheet (${payout.recipient})`,
      );
    }
    let recipient;
    try {
      recipient = normalizeAddress(payout.recipient);
    } catch (error) {
      throw new PlanError(`Payout ${index + 1}: ${error.message}`);
    }
    const amount = String(payout.amount ?? "").trim();
    if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) {
      throw new PlanError(`Payout ${index + 1}: amount must be a positive number`);
    }
    const corridor = String(payout.corridor ?? "").trim();
    if (!corridor) throw new PlanError(`Payout ${index + 1}: corridor is required`);
    return {
      recipient,
      amount,
      corridor,
      label: String(payout.label ?? "").slice(0, 120),
    };
  });
}
