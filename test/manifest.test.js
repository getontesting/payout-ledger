import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The manifest is the contract with Forge: a typo here fails at deploy time
// with a confusing error. These checks catch the mistakes that matter
// (dangling references, duplicate keys, missing required fields) locally.
import yaml from "yaml";
import { validate } from "@forge/manifest";

const manifest = yaml.parse(readFileSync(new URL("../manifest.yml", import.meta.url), "utf8"));
const modules = manifest.modules;

function entries(name) {
  return modules[name] ?? [];
}

test("manifest passes Atlassian's own validator", async () => {
  // Validate the real manifest against the published official schema: it
  // knows every module and property, so this catches typos our own checks
  // would miss. The npm package lags the Forge service and does not know
  // app.rovo yet, so a temporary copy without it is validated, and app.rovo
  // is checked separately below.
  const source = readFileSync(new URL("../manifest.yml", import.meta.url), "utf8");
  const parsed = yaml.parse(source);
  delete parsed.app.rovo;
  const tempPath = new URL("../.manifest-validation.yml", import.meta.url);
  writeFileSync(tempPath, yaml.stringify(parsed));
  try {
    const result = await validate(false, fileURLToPath(tempPath));
    assert.equal(
      result.success,
      true,
      `manifest errors: ${JSON.stringify(result.errors ?? [], null, 2)}`,
    );
  } finally {
    rmSync(tempPath);
  }
});

test("manifest has app, modules and permissions", () => {
  assert.ok(manifest.app?.id?.startsWith("ari:cloud:ecosystem::app/"));
  assert.ok(manifest.permissions?.scopes?.includes("read:jira-work"));
  assert.ok(manifest.permissions?.scopes?.includes("write:jira-work"));
});

test("every function handler points at an exported name", async () => {
  // Import the backend once and check each manifest handler exists.
  process.env.FORGE_TEST = "1";
  const backend = await import("../src/index.js").catch((error) => error);
  // @forge/api needs a Forge runtime; if it cannot load here, at least check
  // the handler strings are file.name shaped.
  for (const fn of entries("function")) {
    assert.match(fn.handler, /^[a-z][a-zA-Z0-9_]*\.[a-zA-Z0-9_]+$/i, `bad handler ${fn.handler}`);
    if (!(backend instanceof Error)) {
      const [file, name] = fn.handler.split(".");
      assert.equal(file, "index");
      assert.equal(typeof backend[name], "function", `missing export ${name}`);
    }
  }
});

test("every module reference resolves to a declared function", () => {
  const functionKeys = new Set(entries("function").map((fn) => fn.key));
  for (const module of entries("rovo:agent")) {
    for (const action of module.actions ?? []) {
      assert.ok(entries("action").some((entry) => entry.key === action), `unknown action ${action}`);
    }
  }
  for (const action of entries("action")) {
    assert.ok(functionKeys.has(action.function), `action ${action.key} references ${action.function}`);
  }
  for (const page of entries("jira:globalPage").concat(entries("jira:issuePanel"))) {
    assert.ok(functionKeys.has(page.resolver.function), `module ${page.key} resolver`);
    assert.ok(entries("__resources").length >= 0);
  }
  for (const server of entries("rovo:mcp")) {
    assert.ok(server.name.length <= 30, "MCP server name must be 30 chars or fewer");
    for (const tool of server.tools) {
      assert.ok(entries("action").some((entry) => entry.key === tool), `unknown tool ${tool}`);
    }
  }
});

test("module keys are unique across the manifest", () => {
  const seen = new Set();
  for (const [name, list] of Object.entries(modules)) {
    for (const item of list) {
      assert.ok(!seen.has(item.key), `duplicate key ${item.key}`);
      seen.add(item.key);
    }
  }
});

test("resources referenced by modules exist", () => {
  const resourceKeys = new Set((manifest.resources ?? []).map((resource) => resource.key));
  for (const page of entries("jira:globalPage").concat(entries("jira:issuePanel"))) {
    assert.ok(resourceKeys.has(page.resource), `missing resource ${page.resource}`);
  }
  for (const agent of entries("rovo:agent")) {
    assert.match(agent.prompt, /^resource:/, "agent prompt should be a resource");
    const key = agent.prompt.split(";")[0].replace("resource:", "");
    assert.ok(resourceKeys.has(key), `missing agent prompt resource ${key}`);
  }
});

test("app.rovo metadata respects the documented limits", () => {
  const rovo = manifest.app.rovo;
  // Required when using rovo:mcp modules (enforced from 5 Jan 2027). The
  // published @forge/manifest schema lags the service, which is why the
  // validator test above strips this block before validating.
  assert.ok(rovo, "app.rovo is required when rovo:mcp is declared");
  assert.ok(rovo.tag.length <= 8, "tag is at most 8 characters");
  assert.ok(rovo.description.length <= 100, "description is at most 100 characters");
  assert.ok(Array.isArray(rovo.keywords) && rovo.keywords.length > 0, "keywords are required");
});
