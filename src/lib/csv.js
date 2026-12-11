// CSV parsing for payout batches.
//
// Payout files come from other people: accounting exports, Google Sheets
// downloads, a colleague's email. Quoted commas, CRLF line endings, a BOM,
// and Excel's habit of mangling addresses all have to be handled explicitly
// instead of hoping a split(",") works.

const HEADER_ALIASES = {
  recipient: ["recipient", "address", "wallet", "payout_address", "penerima"],
  amount: ["amount", "value", "total", "jumlah"],
  corridor: ["corridor", "currency", "market", "koridor"],
  label: ["label", "name", "note", "memo", "nama"],
};

export function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// Split one CSV record into fields, honouring double quotes and escaped
// quotes ("" inside a quoted field).
export function parseCsvLine(line) {
  const fields = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields.map((value) => value.trim());
}

export function parsePayoutCsv(text) {
  const clean = stripBom(String(text ?? "")).replace(/\r\n?/g, "\n");
  const rows = clean.split("\n").filter((line) => line.trim() !== "");
  if (rows.length < 2) {
    throw new Error("CSV needs a header row and at least one payout");
  }

  const header = parseCsvLine(rows[0]).map((name) => name.toLowerCase());
  const columns = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const index = header.findIndex((name) => aliases.includes(name));
    if (index >= 0) columns[field] = index;
  }
  if (columns.recipient === undefined || columns.amount === undefined) {
    throw new Error("CSV needs a recipient column and an amount column");
  }

  return rows.slice(1).map((row, index) => {
    const fields = parseCsvLine(row);
    const get = (name) => (columns[name] === undefined ? undefined : fields[columns[name]]);
    return {
      row: index + 2,
      recipient: get("recipient") ?? "",
      amount: get("amount") ?? "",
      corridor: get("corridor") ?? "",
      label: get("label") ?? "",
    };
  });
}

// Spreadsheet and wallet exports love invisible characters. Normalize an
// address to its canonical form or reject it loudly.
export function normalizeAddress(input) {
  const raw = String(input ?? "").trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    throw new Error(`Not a 20-byte hex address: ${JSON.stringify(input)}`);
  }
  return `0x${raw.slice(2).toLowerCase()}`;
}

// Excel turns long numbers into scientific notation and strips leading
// zeros. Catch the shapes that would silently become a wrong address.
export function looksMangled(input) {
  const raw = String(input ?? "");
  return /e\+?\d+$/i.test(raw) || /^\d+(\.\d+)?E\d+$/i.test(raw) || raw !== raw.trim();
}
