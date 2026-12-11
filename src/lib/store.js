// One payout plan per Jira issue, stored in Forge hosted storage.
//
// Storage access is injected (`storage`) so the logic can be tested without
// a Forge runtime: production passes `@forge/api`'s storage, tests pass a
// Map-backed fake with the same async interface.

export const PLAN_KEY_PREFIX = "plan:";
export const CONFIG_KEY = "config:corridors";
export const HISTORY_KEY_PREFIX = "history:";
export const REMINDER_KEY_PREFIX = "reminder:";

// Payout amounts are BigInts so no cent is ever lost, and JSON.stringify
// refuses BigInt. Encode them with an explicit marker instead of turning
// every amount into a lossy number.
const BIGINT_MARKER = "__bigint__";

export function serialize(value) {
  return JSON.stringify(value, (key, item) =>
    typeof item === "bigint" ? { [BIGINT_MARKER]: item.toString() } : item,
  );
}

export function deserialize(text) {
  return JSON.parse(text, (key, item) =>
    item && typeof item === "object" && typeof item[BIGINT_MARKER] === "string"
      ? BigInt(item[BIGINT_MARKER])
      : item,
  );
}

export function planKey(issueKey) {
  if (!issueKey) throw new Error("issueKey is required");
  return `${PLAN_KEY_PREFIX}${issueKey}`;
}

function planPrefix(cloudId) {
  // Storage is per installation, but keeping the cloudId in the key makes
  // exports self-describing and avoids collisions when data is migrated.
  return cloudId ? `${cloudId}:` : "";
}

export async function savePlan(storage, cloudId, issueKey, plan) {
  const key = planPrefix(cloudId) + planKey(issueKey);
  const record = { ...plan, issueKey, savedAt: new Date().toISOString() };
  await storage.set(key, serialize(record));
  return record;
}

export async function loadPlan(storage, cloudId, issueKey) {
  const value = await storage.get(planPrefix(cloudId) + planKey(issueKey));
  if (!value) return null;
  return deserialize(value);
}

export async function deletePlan(storage, cloudId, issueKey) {
  await storage.delete(planPrefix(cloudId) + planKey(issueKey));
}

export async function appendHistory(storage, cloudId, issueKey, entry) {
  const key = planPrefix(cloudId) + HISTORY_KEY_PREFIX + issueKey;
  const raw = await storage.get(key);
  const history = raw ? deserialize(raw) : [];
  history.push({ ...entry, at: new Date().toISOString() });
  // Keep the last 50 actions per issue; storage has a per-value limit.
  const trimmed = history.slice(-50);
  await storage.set(key, serialize(trimmed));
  return trimmed;
}

export async function readHistory(storage, cloudId, issueKey) {
  const raw = await storage.get(planPrefix(cloudId) + HISTORY_KEY_PREFIX + issueKey);
  return raw ? deserialize(raw) : [];
}

// Corridor configuration is shared by every issue in the installation.
export async function saveCorridors(storage, cloudId, corridors) {
  await storage.set(planPrefix(cloudId) + CONFIG_KEY, serialize(corridors));
}

export async function loadCorridors(storage, cloudId) {
  const raw = await storage.get(planPrefix(cloudId) + CONFIG_KEY);
  return raw ? deserialize(raw) : [];
}
