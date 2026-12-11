// Daily payout reminders.
//
// A plan saved on an issue with no recorded payout after a while is usually
// forgotten work. The scheduled trigger scans saved plans and comments on the
// Jira issue once per stale plan, so the reminder lives where the payout
// does instead of in someone's inbox.

import { deserialize, PLAN_KEY_PREFIX, REMINDER_KEY_PREFIX } from "./store.js";

export const STALE_AFTER_DAYS = 3;

export function needsReminder(plan, history, { now = new Date(), staleAfterDays = STALE_AFTER_DAYS } = {}) {
  if (!plan?.savedAt) return false;
  const savedAt = new Date(plan.savedAt);
  if (Number.isNaN(savedAt.getTime())) return false;
  const ageMs = now.getTime() - savedAt.getTime();
  if (ageMs < staleAfterDays * 24 * 60 * 60 * 1000) return false;
  // Any recorded payout means the plan is being worked on, not forgotten.
  const paid = (history ?? []).some((entry) => entry.action === "payout-sent");
  return !paid;
}

// Reads every saved plan for this installation. Keys are
// `<cloudId>:plan:<ISSUE>`; the reminder marker keeps one comment per plan.
export async function findStalePlans(storage, cloudId, options = {}) {
  const prefix = cloudId ? `${cloudId}:` : "";
  const stale = [];
  let cursor;
  do {
    let query = storage.query().where("key", { condition: "BEGINS_WITH", values: [`${prefix}${PLAN_KEY_PREFIX}`] });
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    for (const item of page.results ?? []) {
      const plan = deserialize(item.value);
      const issueKey = plan.issueKey;
      if (!issueKey) continue;
      const historyKey = `${prefix}history:${issueKey}`;
      const rawHistory = await storage.get(historyKey);
      const history = rawHistory ? deserialize(rawHistory) : [];
      const reminderKey = `${prefix}${REMINDER_KEY_PREFIX}${issueKey}:${plan.savedAt}`;
      const alreadySent = await storage.get(reminderKey);
      if (!alreadySent && needsReminder(plan, history, options)) {
        stale.push({ issueKey, plan, reminderKey });
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  return stale;
}

export async function markReminded(storage, reminderKey) {
  await storage.set(reminderKey, new Date().toISOString());
}
