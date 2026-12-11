// Exact decimal money helpers.
//
// FX rates are fractions (e.g. 1 USD = 16,325.50 IDR is 16325.5 / 1), and
// floats quietly lose cents once you multiply big amounts by long rates.
// Everything here works on scaled BigInts instead: a value is an integer
// scaled by 10^scale, and only the final formatting step turns it into text.

function pow10(n) {
  return 10n ** BigInt(n);
}

export function parseDecimal(text, { maxScale = 12 } = {}) {
  const raw = String(text ?? "").trim().replace(/,/g, "");
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    throw new Error(`Not a decimal number: ${JSON.stringify(text)}`);
  }
  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > maxScale) {
    throw new Error(`Too many decimal places (max ${maxScale}): ${raw}`);
  }
  const scale = fraction.length;
  const digits = BigInt(whole + fraction);
  return { units: sign ? -digits : digits, scale };
}

export function toScaled(value, scale) {
  if (value.scale === scale) return value.units;
  if (value.scale > scale) {
    // Integer division toward zero; callers that care about the remainder
    // should ask for enough scale.
    return value.units / pow10(value.scale - scale);
  }
  return value.units * pow10(scale - value.scale);
}

export function multiply(a, b) {
  return { units: a.units * b.units, scale: a.scale + b.scale };
}

export function divide(a, b, { scale = 6 } = {}) {
  if (b.units === 0n) throw new Error("Division by zero");
  // BigInt division truncates toward zero, which is deterministic across
  // platforms (unlike float division).
  const numerator = a.units * pow10(scale + b.scale);
  const denominator = b.units * pow10(a.scale);
  return { units: numerator / denominator, scale };
}

export function add(a, b) {
  const scale = Math.max(a.scale, b.scale);
  return { units: toScaled(a, scale) + toScaled(b, scale), scale };
}

export function compare(a, b) {
  const scale = Math.max(a.scale, b.scale);
  const left = toScaled(a, scale);
  const right = toScaled(b, scale);
  return left === right ? 0 : left < right ? -1 : 1;
}

export function formatDecimal(value, { minScale = 0, grouping = false } = {}) {
  const negative = value.units < 0n;
  let digits = (negative ? -value.units : value.units).toString();
  const scale = value.scale;
  if (scale > 0) {
    digits = digits.padStart(scale + 1, "0");
    let fraction = digits.slice(-scale);
    let whole = digits.slice(0, -scale);
    // Trim trailing zeros but keep at least minScale places.
    while (fraction.length > minScale && fraction.endsWith("0")) {
      fraction = fraction.slice(0, -1);
    }
    fraction = fraction.padEnd(minScale, "0");
    digits = fraction ? `${whole}.${fraction}` : whole;
  }
  if (grouping) {
    const [whole, fraction] = digits.split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    digits = fraction ? `${grouped}.${fraction}` : grouped;
  }
  return `${negative ? "-" : ""}${digits}`;
}

// Money amounts are kept as strings of atomic units at a fixed token scale,
// the same way an ERC-20 balance is an integer plus `decimals`.
export function parseAtomic(text, decimals) {
  const value = parseDecimal(text, { maxScale: decimals });
  return toScaled(value, decimals);
}

export function formatAtomic(atomic, decimals, { grouping = false } = {}) {
  return formatDecimal({ units: BigInt(atomic), scale: decimals }, { grouping });
}
