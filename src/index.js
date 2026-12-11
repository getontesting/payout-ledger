// Backend resolvers for the Payout Ledger Forge app.
//
// Every entry point validates its payload: the UI is a convenience, not a
// security boundary, and resolvers can be invoked with arbitrary data.

import ResolverModule from "@forge/resolver";
import { requestJira, route } from "@forge/api";
import { kvs as storage } from "@forge/kvs";

// Interop guard: Forge's bundler hands over the class itself, while plain
// Node ESM wraps the CommonJS module in { default }. Support both so the
// backend can be imported by tests without a Forge runtime.
const Resolver = ResolverModule?.default ?? ResolverModule;
import { parsePayoutCsv } from "./lib/csv.js";
import { formatDecimal } from "./lib/money.js";
import { corridorsListing, planFromCsv, rateCheck } from "./lib/actions.js";
import { planPayouts, PlanError, summarizePlan } from "./lib/payouts.js";
import {
  appendHistory,
  loadCorridors,
  loadPlan,
  readHistory,
  saveCorridors,
  savePlan,
} from "./lib/store.js";
import { findStalePlans, markReminded } from "./lib/reminders.js";
import { validateCorridors, validatePayouts } from "./lib/validate.js";

const resolver = new Resolver();

export const DEFAULT_CORRIDORS = [
  { id: "idrx", source: "USDT", settlement: "IDRX", rate: "16325.5", feePercent: "0.25" },
  { id: "cngn", source: "USDT", settlement: "cNGN", rate: "1480", feePercent: "0.25" },
  { id: "wbrl", source: "USDT", settlement: "wBRL", rate: "5.42", feePercent: "0.25" },
  { id: "wcop", source: "USDT", settlement: "wCOP", rate: "4120", feePercent: "0.25" },
];

function contextInfo(context) {
  const issueKey = context?.issueKey ?? context?.extension?.issue?.key ?? null;
  const cloudId = context?.cloudId ?? null;
  return { issueKey, cloudId };
}

async function corridorsFor(cloudId) {
  const saved = await loadCorridors(storage, cloudId);
  return saved.length > 0 ? saved : DEFAULT_CORRIDORS;
}

function fail(error) {
  // Resolver errors are shown to the user, so keep the message readable and
  // never leak stack traces or environment details.
  if (error instanceof PlanError) return { ok: false, error: error.message };
  console.error(error);
  return { ok: false, error: "Unexpected error. Check the app logs for details." };
}

// Posts an ADF comment as the user. Shared by the payout record and the
// scheduled reminder so both write the same shape of comment.
async function commentOnIssue(issueKey, text) {
  const response = await requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      body: {
        type: "doc",
        version: 1,
        content: [{ type: "paragraph", content: [{ type: "text", text }] }],
      },
    }),
  });
  return response.ok;
}

resolver.define("getContext", async ({ context }) => {
  const { issueKey, cloudId } = contextInfo(context);
  try {
    const [corridors, plan, history] = await Promise.all([
      corridorsFor(cloudId),
      issueKey ? loadPlan(storage, cloudId, issueKey) : null,
      issueKey ? readHistory(storage, cloudId, issueKey) : [],
    ]);
    return { ok: true, issueKey, corridors, plan, history };
  } catch (error) {
    return fail(error);
  }
});

resolver.define("saveCorridors", async ({ payload, context }) => {
  const { cloudId } = contextInfo(context);
  try {
    const corridors = validateCorridors(payload?.corridors);
    await saveCorridors(storage, cloudId, corridors);
    return { ok: true, corridors };
  } catch (error) {
    return fail(error);
  }
});

resolver.define("parseCsv", async ({ payload }) => {
  try {
    const rows = parsePayoutCsv(payload?.text);
    return { ok: true, rows };
  } catch (error) {
    return fail(error);
  }
});

resolver.define("previewPlan", async ({ payload, context }) => {
  const { cloudId } = contextInfo(context);
  try {
    const corridors = validateCorridors(payload?.corridors ?? (await corridorsFor(cloudId)));
    const payouts = validatePayouts(payload?.payouts);
    const plan = planPayouts({
      corridors,
      payouts,
      settlementDecimals: Number(payload?.settlementDecimals ?? 6),
    });
    const summary = summarizePlan(plan);
    return {
      ok: true,
      summary,
      plan: {
        settlement: plan.settlement,
        settlementDecimals: plan.settlementDecimals,
        grandTotal: formatDecimal(plan.grandTotal),
        byRecipient: plan.byRecipient.map((entry) => ({
          recipient: entry.recipient,
          total: formatDecimal(entry.total),
        })),
        lines: plan.lines.map((line) => ({
          label: line.label,
          recipient: line.recipient,
          corridor: line.corridor,
          source: line.source,
          amountText: line.amountText,
          gross: formatDecimal(line.gross),
          fee: formatDecimal(line.fee),
          settled: formatDecimal(line.settled),
        })),
      },
    };
  } catch (error) {
    return fail(error);
  }
});

resolver.define("savePlan", async ({ payload, context }) => {
  const { issueKey, cloudId } = contextInfo(context);
  try {
    if (!issueKey) throw new PlanError("Open the app from a Jira issue to save a plan");
    const plan = payload?.plan;
    if (!plan || !Array.isArray(plan.lines) || plan.lines.length === 0) {
      throw new PlanError("Nothing to save: build a plan first");
    }
    const record = await savePlan(storage, cloudId, issueKey, plan);
    await appendHistory(storage, cloudId, issueKey, {
      action: "plan-saved",
      summary: plan.summary ?? `${plan.lines.length} payouts`,
    });
    return { ok: true, savedAt: record.savedAt };
  } catch (error) {
    return fail(error);
  }
});

resolver.define("recordPayout", async ({ payload, context }) => {
  const { issueKey, cloudId } = contextInfo(context);
  try {
    if (!issueKey) throw new PlanError("Open the app from a Jira issue to record a payout");
    const txHash = String(payload?.txHash ?? "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      throw new PlanError("Transaction hash must be 0x followed by 64 hex characters");
    }
    const recipient = String(payload?.recipient ?? "");
    const amount = String(payload?.amount ?? "");
    if (!recipient || !amount) throw new PlanError("Recipient and amount are required");

    const history = await appendHistory(storage, cloudId, issueKey, {
      action: "payout-sent",
      recipient,
      amount,
      txHash: txHash.toLowerCase(),
    });

    // Comment on the Jira issue as the user so the audit trail lives where
    // the work happens, not hidden inside an app.
    const comment = [
      "Payout sent",
      "",
      `- Recipient: ${recipient}`,
      `- Amount: ${amount}`,
      `- Transaction: https://celoscan.io/tx/${txHash.toLowerCase()}`,
    ].join("\n");
    const commented = await commentOnIssue(issueKey, comment);
    if (!commented) {
      // The payout is recorded even if commenting fails (e.g. read-only
      // permission); tell the user instead of pretending it worked.
      return { ok: true, commented: false, history };
    }
    return { ok: true, commented: true, history };
  } catch (error) {
    return fail(error);
  }
});

resolver.define("exportCsv", async ({ payload }) => {
  try {
    const lines = payload?.lines;
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new PlanError("Nothing to export");
    }
    const escape = (value) => {
      const text = String(value ?? "");
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const header = "label,recipient,corridor,source_amount,gross,fee,settled";
    const rows = lines.map((line) =>
      [line.label, line.recipient, line.corridor, line.amountText, line.gross, line.fee, line.settled]
        .map(escape)
        .join(","),
    );
    return { ok: true, csv: [header, ...rows].join("\n") };
  } catch (error) {
    return fail(error);
  }
});

export const handler = resolver.getDefinitions();

// ---------------------------------------------------------------------------
// Rovo actions / MCP tools. These share the same pure logic as the resolvers,
// so the agent, external MCP clients and the UI can never disagree.
// ---------------------------------------------------------------------------

function actionContext(context) {
  return context?.cloudId ?? context?.extension?.cloudId ?? null;
}

export async function previewPlanAction(payload, context) {
  try {
    const corridors = validateCorridors(await corridorsFor(actionContext(context)));
    return planFromCsv({ corridors, csv: payload?.csv });
  } catch (error) {
    return fail(error);
  }
}

export function checkRateAction(payload) {
  return rateCheck({
    quotedRate: payload?.quotedRate,
    referenceRate: payload?.referenceRate,
    maxDeviationPercent: payload?.maxDeviationPercent ?? "5",
  });
}

export async function listCorridorsAction(payload, context) {
  try {
    return corridorsListing(await corridorsFor(actionContext(context)));
  } catch (error) {
    return fail(error);
  }
}

// ---------------------------------------------------------------------------
// Scheduled trigger: daily reminder for saved plans that were never paid.
// ---------------------------------------------------------------------------

export async function payoutReminder(request) {
  const cloudId = request?.context?.cloudId ?? null;
  if (!cloudId) return { ok: false, error: "No cloudId in the trigger context" };
  try {
    const stale = await findStalePlans(storage, cloudId);
    let reminded = 0;
    for (const entry of stale) {
      const total = entry.plan?.grandTotal;
      const totalText = typeof total === "string" ? `Total: ${total} ${entry.plan.settlement ?? ""}`.trim() : null;
      const text = [
        "Payout reminder",
        "",
        `A payout plan was saved ${entry.plan.savedAt?.slice(0, 10)} but no payout has been recorded.`,
        totalText,
        "Open Payout Ledger on this issue to review it, or record the sent transaction hash.",
      ]
        .filter(Boolean)
        .join("\n");
      // Only mark it reminded when the comment really landed, otherwise the
      // next run retries instead of silently dropping the reminder.
      if (await commentOnIssue(entry.issueKey, text)) {
        await markReminded(storage, entry.reminderKey);
        reminded += 1;
      }
    }
    return { ok: true, checked: stale.length, reminded };
  } catch (error) {
    console.error(error);
    return { ok: false, error: "Unexpected error while checking payout reminders" };
  }
}
